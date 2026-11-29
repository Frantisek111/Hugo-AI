import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, STATUS_CODES } from 'node:http';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';
import WebSocket, { WebSocketServer } from 'ws';

/** všechno pod /api/rodic/ (návštěvy i Hugo domů); přihlášení a oprávnění řeší HUGO Centrum */
const CESTA_RODICE = /^\/api\/rodic\/[a-z0-9][a-z0-9/_-]{0,79}$/;
const METODY = ['GET', 'POST', 'PUT'];
const sTelem = (metoda) => metoda === 'POST' || metoda === 'PUT';
const NEDOSTUPNE = 'HUGO Centrum není připojené';
const MAX_TELO = 16 * 1024;
const MAX_TUNEL = 1024 * 1024;
const MAX_CEKAJICICH = 256;
const MAX_RODICU = 512;
const OTUKANI_MS = 20_000;

const otisk = (hodnota) => createHash('sha256').update(hodnota).digest();

function ipKlienta(req) {
  const prima = req.socket.remoteAddress ?? '';
  const predana = req.headers['x-forwarded-for'];
  // Caddy přepisuje hlavičku jedinou IP adresou svého klienta.
  return prima === '127.0.0.1' && typeof predana === 'string' && isIP(predana) ? predana : prima;
}

function odpovez(res, status, telo) {
  if (res.destroyed) return;
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(telo));
}

function odmitni(socket, status, chyba) {
  const telo = JSON.stringify({ chyba });
  socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(telo)}\r\n\r\n${telo}`);
}

async function prectiTelo(req, res) {
  const casti = [];
  let delka = 0;
  // Při odmítnutí velkého těla necháme nejdříve odejít odpověď 413.
  for await (const cast of req.iterator({ destroyOnReturn: false })) {
    delka += cast.length;
    if (delka > MAX_TELO) {
      res.setHeader('Connection', 'close');
      odpovez(res, 413, { chyba: 'Tělo požadavku je příliš velké' });
      return;
    }
    casti.push(cast);
  }
  return delka ? JSON.parse(Buffer.concat(casti).toString('utf8')) : null;
}

function posli(socket, zprava) {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  if (socket.bufferedAmount > MAX_TUNEL) {
    socket.terminate();
    return false;
  }
  socket.send(JSON.stringify(zprava));
  return true;
}

export function vytvorRelay({ token, timeoutMs = 15_000 }) {
  if (!token) throw new Error('Chybí RELAY_TOKEN');
  const ocekavanyOtisk = otisk(token);
  const tunely = new WebSocketServer({ noServer: true, maxPayload: MAX_TUNEL });
  const rodice = new WebSocketServer({ noServer: true, maxPayload: MAX_TELO });
  const pozadavky = new Map();
  const spojeni = new Map();
  let tunel;

  function odpojTunel(socket) {
    if (tunel !== socket) return;
    tunel = undefined;
    for (const dokonci of pozadavky.values()) dokonci(503, { chyba: NEDOSTUPNE });
    for (const rodic of spojeni.values()) rodic.close(1012, NEDOSTUPNE);
    spojeni.clear();
  }

  const server = createServer({ requestTimeout: 20_000 }, async (req, res) => {
    const cesta = req.url?.split('?')[0];
    if (!cesta || !CESTA_RODICE.test(cesta) || cesta.includes('//')) return odpovez(res, 404, { chyba: 'Cesta neexistuje' });
    const metoda = req.method ?? '';
    if (!METODY.includes(metoda)) {
      res.setHeader('Allow', METODY.join(', '));
      return odpovez(res, 405, { chyba: 'Metoda není povolená' });
    }
    const socket = tunel;
    if (socket?.readyState !== WebSocket.OPEN) return odpovez(res, 503, { chyba: NEDOSTUPNE });
    let telo;
    if (sTelem(metoda)) {
      try {
        telo = await prectiTelo(req, res);
      } catch {
        return odpovez(res, 400, { chyba: 'Neplatné tělo požadavku' });
      }
      if (res.writableEnded || res.destroyed) return;
    }
    if (pozadavky.size >= MAX_CEKAJICICH) return odpovez(res, 503, { chyba: 'Relay je zaneprázdněný' });
    const id = randomUUID();
    const casovac = setTimeout(() => dokonci(504, { chyba: 'HUGO Centrum neodpovědělo včas' }), timeoutMs);
    function uklid() {
      clearTimeout(casovac);
      pozadavky.delete(id);
    }
    function dokonci(status, vysledek) {
      uklid();
      odpovez(res, status, vysledek);
    }
    pozadavky.set(id, dokonci);
    res.once('close', uklid);
    if (socket !== tunel || !posli(socket, {
      t: 'http', id, metoda, cesta, autorizace: req.headers.authorization, ip: ipKlienta(req), telo,
    })) dokonci(503, { chyba: NEDOSTUPNE });
  });

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const [cesta, dotaz] = (req.url ?? '').split('?');
    if (cesta === '/tunel') {
      const zadany = req.headers['relay-token'];
      if (typeof zadany !== 'string' || !timingSafeEqual(ocekavanyOtisk, otisk(zadany))) {
        return odmitni(socket, 401, 'Neplatné přihlášení tunelu');
      }
      tunely.handleUpgrade(req, socket, head, (novy) => {
        if (tunel) {
          const stary = tunel;
          odpojTunel(stary);
          stary.terminate();
        }
        tunel = novy;
        sleduj(novy, () => odpojTunel(novy));
        novy.on('message', (raw, binary) => {
          if (binary || novy !== tunel) return;
          let msg;
          try { msg = JSON.parse(raw.toString()); } catch { return; }
          if (msg?.t === 'ping') return posli(novy, { t: 'pong' });
          if (typeof msg?.id !== 'string') return;
          if (msg.t === 'odpoved' && Number.isInteger(msg.status) && msg.status >= 200 && msg.status <= 599) {
            pozadavky.get(msg.id)?.(msg.status, msg.telo ?? null);
          } else if (msg.t === 'ws-zprava' && msg.data !== undefined) {
            posli(spojeni.get(msg.id), msg.data);
          } else if (msg.t === 'ws-zavrit') {
            const rodic = spojeni.get(msg.id);
            spojeni.delete(msg.id);
            rodic?.close(1008);
          }
        });
      });
      return;
    }
    if (cesta !== '/ws/rodic') return odmitni(socket, 404, 'Cesta neexistuje');
    const rodicToken = new URLSearchParams(dotaz).get('token');
    if (!rodicToken) return odmitni(socket, 401, 'Chybí token rodiče');
    const kanal = tunel;
    if (kanal?.readyState !== WebSocket.OPEN) return odmitni(socket, 503, NEDOSTUPNE);
    if (spojeni.size >= MAX_RODICU) return odmitni(socket, 503, 'Relay je zaneprázdněný');
    rodice.handleUpgrade(req, socket, head, (rodic) => {
      const id = randomUUID();
      spojeni.set(id, rodic);
      sleduj(rodic, () => {
        if (spojeni.delete(id)) posli(kanal, { t: 'ws-zavrit', id });
      });
      rodic.on('message', (raw, binary) => {
        if (binary || !spojeni.has(id)) return;
        let data;
        try { data = JSON.parse(raw.toString()); } catch { return rodic.close(1007); }
        posli(kanal, { t: 'ws-zprava', id, data });
      });
      if (!posli(kanal, { t: 'ws-otevrit', id, token: rodicToken, ip: ipKlienta(req) })) rodic.close(1012, NEDOSTUPNE);
    });
  });

  return server;
}

function sleduj(socket, poOdpojeni) {
  let odpovedel = true;
  socket.on('error', () => socket.terminate());
  socket.on('pong', () => { odpovedel = true; });
  const casovac = setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (!odpovedel) return socket.terminate();
    odpovedel = false;
    socket.ping();
  }, OTUKANI_MS);
  socket.once('close', () => {
    clearInterval(casovac);
    poOdpojeni();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.RELAY_PORT ?? 3010);
  if (!process.env.RELAY_TOKEN || !Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Nastavte RELAY_TOKEN a platný RELAY_PORT.');
    process.exitCode = 1;
  } else {
    const server = vytvorRelay({ token: process.env.RELAY_TOKEN });
    server.on('error', () => {
      console.error('Relay se nepodařilo spustit.');
      process.exitCode = 1;
    });
    server.listen(port, '127.0.0.1', () => console.log(`HUGO Centrum relay běží na portu ${port}.`));
  }
}
