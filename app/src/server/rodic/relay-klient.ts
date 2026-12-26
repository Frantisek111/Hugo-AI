import WebSocket from 'ws';
import cesty from '../../../relay/cesty.json' with { type: 'json' };
import type { TunelZprava } from '../../shared/rodic.js';

type HttpPozadavek = Extract<TunelZprava, { t: 'http' }>;

interface RodicSpojeni {
  zprava(data: unknown): void;
  zavrit(): void;
}

export interface RelayHandler {
  spojeni?: (pripojen: boolean) => void;
  http(req: HttpPozadavek): Promise<{ status: number; telo: unknown }>;
  wsOtevrit(id: string, token: string, ip: string, posli: (data: unknown) => void, zavri: (duvod?: string) => void): RodicSpojeni;
}

const MAX_TUNEL = 1024 * 1024;
const START_MS = 1_000;
const MAX_PRODLEVA_MS = 30_000;
const MLCENI_MS = 45_000;
const CESTY = new Map(Object.entries(cesty));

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
  if (!adresa && !token) return () => {};
  if (!adresa || !token) {
    console.warn('Rodičovský tunel není zapnutý. Nastavte RELAY_URL i RELAY_TOKEN.');
    return () => {};
  }

  let url: URL;
  try {
    url = adresaTunelu(adresa);
    if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('Neplatný token');
  } catch {
    console.warn('Nastavení rodičovského tunelu není platné. Zkontrolujte RELAY_URL a RELAY_TOKEN.');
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
      if (zastaveno || aktivni !== kanal || kanal.readyState !== WebSocket.OPEN) return;
      if (kanal.bufferedAmount > MAX_TUNEL) return kanal.terminate();
      kanal.send(JSON.stringify(msg));
    }

    function zavriRodice(id: string) {
      const rodic = rodice.get(id);
      rodice.delete(id);
      try { rodic?.zavrit(); } catch { /* chyba jednoho rodiče nesmí ukončit klienta */ }
    }

    async function vyridHttp(msg: HttpPozadavek) {
      if (!CESTY.get(msg.cesta)?.includes(msg.metoda) || typeof msg.ip !== 'string' ||
          (msg.metoda === 'PUT' && msg.telo == null) ||
          (msg.telo != null && (msg.metoda === 'GET' || typeof msg.telo !== 'object' || Array.isArray(msg.telo))) ||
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

    kanal.on('open', () => {
      if (zastaveno || aktivni !== kanal) return;
      obnovCasovac();
      handler.spojeni?.(true);
    });
    kanal.on('ping', () => {
      prodleva = START_MS;
      obnovCasovac();
    });
    kanal.on('error', () => kanal.terminate());
    kanal.on('message', (raw, binary) => {
      if (zastaveno || binary || aktivni !== kanal || kanal.readyState !== WebSocket.OPEN) return;
      let msg: TunelZprava;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'ping') {
        obnovCasovac();
        return posli({ t: 'pong' });
      }
      if (!('id' in msg) || typeof msg.id !== 'string' || !msg.id) return;
      if (msg.t === 'http') {
        void vyridHttp(msg);
      } else if (msg.t === 'ws-otevrit' && !rodice.has(msg.id)) {
        const { id, token: rodicToken, ip } = msg;
        if (typeof rodicToken !== 'string' || !rodicToken || typeof ip !== 'string') return posli({ t: 'ws-zavrit', id });
        let zavreno = false;
        function zavri(duvod?: string, kod?: 1011) {
          if (zavreno) return;
          zavreno = true;
          zavriRodice(id);
          posli({ t: 'ws-zavrit', id, duvod, kod });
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
          zavri(undefined, 1011);
        }
      } else if (msg.t === 'ws-zprava' && msg.data !== undefined) {
        try {
          rodice.get(msg.id)?.zprava(msg.data);
        } catch {
          zavriRodice(msg.id);
          posli({ t: 'ws-zavrit', id: msg.id, kod: 1011 });
        }
      } else if (msg.t === 'ws-zavrit') {
        zavriRodice(msg.id);
      }
    });
    kanal.once('close', () => {
      clearTimeout(ticho);
      for (const id of rodice.keys()) zavriRodice(id);
      if (aktivni !== kanal) return;
      aktivni = undefined;
      handler.spojeni?.(false);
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
