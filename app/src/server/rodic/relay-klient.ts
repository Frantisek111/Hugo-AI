import WebSocket from 'ws';
import type { TunelZprava } from '../../shared/rodic.js';

type HttpPozadavek = Extract<TunelZprava, { t: 'http' }>;

interface RodicSpojeni {
  zprava(data: unknown): void;
  zavrit(): void;
}

export interface RelayHandler {
  http(req: HttpPozadavek): Promise<{ status: number; telo: unknown }>;
  wsOtevrit(id: string, token: string, ip: string, posli: (data: unknown) => void, zavri: (duvod?: string) => void): RodicSpojeni;
}

const MAX_TUNEL = 1024 * 1024;
const START_MS = 1_000;
const MAX_PRODLEVA_MS = 30_000;
const MLCENI_MS = 45_000;
/** stejné pravidlo jako relay: všechno pod /api/rodic/, metody GET/POST/PUT (handler zná jen svoje cesty, jinak 404) */
const CESTA_RODICE = /^\/api\/rodic\/[a-z0-9][a-z0-9/_-]{0,79}$/;
const METODY: readonly string[] = ['GET', 'POST', 'PUT'];
export const povolenaCestaRodice = (cesta: unknown, metoda: unknown) =>
  typeof cesta === 'string' && CESTA_RODICE.test(cesta) && !cesta.includes('//') && typeof metoda === 'string' && METODY.includes(metoda);

function adresaTunelu(hodnota: string): URL {
  const url = new URL(hodnota);
  const lokalni = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'wss:' && !(url.protocol === 'ws:' && lokalni)) || url.username || url.password || url.search || url.hash) {
    throw new Error('Neplatná adresa tunelu');
  }
  if (url.pathname === '/') url.pathname = '/tunel';
  if (url.pathname !== '/tunel') throw new Error('Neplatná cesta tunelu');
  return url;
}

export function spustitRelayKlient(handler: RelayHandler): () => void {
  const adresa = process.env.RELAY_URL;
  const token = process.env.RELAY_TOKEN;
  if (!adresa || !token) return () => {};

  let url: URL;
  try {
    url = adresaTunelu(adresa);
    if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('Neplatný token');
  } catch {
    console.warn('HUGO Centrum relay má neplatnou konfiguraci.');
    return () => {};
  }
  const headers = { 'Relay-Token': token };

  let zastaveno = false;
  let aktivni: WebSocket | undefined;
  let znovu: NodeJS.Timeout | undefined;
  let prodleva = START_MS;

  function pripoj() {
    const kanal = new WebSocket(url, {
      headers,
      handshakeTimeout: 10_000,
      maxPayload: MAX_TUNEL,
      perMessageDeflate: false,
    });
    aktivni = kanal;
    const rodice = new Map<string, RodicSpojeni>();
    let ticho: NodeJS.Timeout | undefined;

    function obnovCasovac() {
      clearTimeout(ticho);
      ticho = setTimeout(() => kanal.terminate(), MLCENI_MS);
    }

    function posli(msg: TunelZprava) {
      if (zastaveno || kanal.readyState !== WebSocket.OPEN) return;
      if (kanal.bufferedAmount > MAX_TUNEL) return kanal.terminate();
      kanal.send(JSON.stringify(msg));
    }

    function zavriRodice(id: string) {
      const rodic = rodice.get(id);
      rodice.delete(id);
      try { rodic?.zavrit(); } catch { /* chyba jednoho rodiče nesmí ukončit klienta */ }
    }

    async function vyridHttp(msg: HttpPozadavek) {
      if (!povolenaCestaRodice(msg.cesta, msg.metoda) || typeof msg.ip !== 'string' ||
          (msg.autorizace !== undefined && typeof msg.autorizace !== 'string')) {
        posli({ t: 'odpoved', id: msg.id, status: 400, telo: { chyba: 'Neplatný požadavek tunelu' } });
        return;
      }
      try {
        const { status, telo } = await handler.http(msg);
        posli({ t: 'odpoved', id: msg.id, status, telo });
      } catch {
        posli({ t: 'odpoved', id: msg.id, status: 500, telo: { chyba: 'HUGO Centrum nedokázalo požadavek zpracovat' } });
      }
    }

    kanal.on('open', obnovCasovac);
    kanal.on('ping', () => {
      prodleva = START_MS;
      obnovCasovac();
    });
    kanal.on('error', () => kanal.terminate());
    kanal.on('message', (raw, binary) => {
      if (zastaveno || binary) return;
      let msg: TunelZprava;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'ping') {
        obnovCasovac();
        return posli({ t: 'pong' });
      }
      if (!('id' in msg) || typeof msg.id !== 'string') return;
      if (msg.t === 'http') {
        void vyridHttp(msg);
      } else if (msg.t === 'ws-otevrit' && !rodice.has(msg.id)) {
        const { id, token: rodicToken, ip } = msg;
        if (typeof rodicToken !== 'string' || !rodicToken || typeof ip !== 'string') return posli({ t: 'ws-zavrit', id });
        let zavreno = false;
        function zavri(duvod?: string) {
          if (zavreno) return;
          zavreno = true;
          zavriRodice(id);
          posli({ t: 'ws-zavrit', id, duvod });
        }
        try {
          const rodic = handler.wsOtevrit(id, rodicToken, ip, (data) => {
            if (!zavreno) posli({ t: 'ws-zprava', id, data });
          }, zavri);
          if (zavreno) {
            rodic.zavrit();
            return;
          }
          rodice.set(id, {
            zprava: (data) => rodic.zprava(data),
            zavrit() {
              zavreno = true;
              rodic.zavrit();
            },
          });
        } catch {
          zavri();
        }
      } else if (msg.t === 'ws-zprava') {
        try {
          rodice.get(msg.id)?.zprava(msg.data);
        } catch {
          zavriRodice(msg.id);
          posli({ t: 'ws-zavrit', id: msg.id });
        }
      } else if (msg.t === 'ws-zavrit') {
        zavriRodice(msg.id);
      }
    });
    kanal.once('close', () => {
      clearTimeout(ticho);
      aktivni = undefined;
      for (const id of rodice.keys()) zavriRodice(id);
      if (zastaveno) return;
      znovu = setTimeout(pripoj, prodleva);
      prodleva = Math.min(prodleva * 2, MAX_PRODLEVA_MS);
    });
  }

  pripoj();
  return () => {
    zastaveno = true;
    clearTimeout(znovu);
    aktivni?.terminate();
  };
}
