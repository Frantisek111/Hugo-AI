/**
 * Zkušební HUGO Centrum jen pro rodičovské API (viz README, „Spojení s HUGO Centrem“).
 * Kód DEMO42 připojí k návštěvě Emy, události běží podle scenar.json pořád dokola.
 *   node mock-server/server.js            port 8790
 *   PORT=9000 node mock-server/server.js
 */
const http = require('node:http');
const crypto = require('node:crypto');
const os = require('node:os');
const { WebSocketServer } = require('ws');
const scenar = require('./scenar.json');

const PORT = Number(process.env.PORT || 8790);
const tokeny = new Set();
let odehrane = []; // události, které už v tomhle kole proběhly
let index = 0;
let pripraveno = { plan: null, pripraveno: [] };

const ted = () => Math.floor(Date.now() / 1000);

function snimek() {
  let stav = 'ceka';
  let krok = null;
  let strach_pred = null;
  let strach_po = null;
  let plan = pripraveno.plan;
  const pruvodce = new Set();
  for (const u of odehrane) {
    if (u.typ === 'krok') {
      krok = u.krok;
      stav = 'probiha';
    }
    if (u.typ === 'hotovo') stav = 'hotovo';
    if (u.typ === 'strach') {
      if (u.kdy === 'po') strach_po = u.hodnota;
      else strach_pred = u.hodnota;
    }
    if (u.typ === 'plan') plan = u.text;
    if (u.typ === 'pruvodce') pruvodce.add(u.krok);
  }
  return {
    stav,
    krok,
    strach_pred,
    strach_po,
    plan,
    pripraveno: [...new Set([...(pripraveno.pripraveno || []), ...pruvodce])],
    udalosti: odehrane,
  };
}

function poslatVsem(zprava) {
  const text = JSON.stringify(zprava);
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(text);
}

function dalsi() {
  if (index >= scenar.udalosti.length) {
    // nové kolo: klienti dostanou čistý snímek
    index = 0;
    odehrane = [];
    poslatVsem({ typ: 'snapshot', ...snimek() });
    setTimeout(dalsi, scenar.krokSekund * 1000);
    return;
  }
  const u = { ...scenar.udalosti[index++], ts: ted() };
  odehrane.push(u);
  poslatVsem(u);
  console.log('→', JSON.stringify(u));
  const posledni = index >= scenar.udalosti.length;
  setTimeout(dalsi, (posledni ? scenar.pauzaNaKonciSekund : scenar.krokSekund) * 1000);
}

function json(res, kod, data) {
  res.writeHead(kod, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(data));
}

function telo(req) {
  return new Promise((ok) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => {
      try {
        ok(JSON.parse(d || '{}'));
      } catch {
        ok({});
      }
    });
  });
}

const overeno = (req) => {
  const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return tokeny.has(t);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST' });
    return res.end();
  }
  if (req.method === 'POST' && url.pathname === '/api/rodic/pripojit') {
    const { kod } = await telo(req);
    if (String(kod || '').toUpperCase() !== scenar.kod) return json(res, 404, { chyba: 'neplatny_kod' });
    const token = crypto.randomBytes(24).toString('hex');
    tokeny.add(token);
    console.log('rodič připojen');
    return json(res, 200, { token, navsteva: scenar.navsteva });
  }
  if (req.method === 'GET' && url.pathname === '/api/rodic/navsteva') {
    if (!overeno(req)) return json(res, 401, { chyba: 'neplatny_token' });
    return json(res, 200, snimek());
  }
  if (req.method === 'POST' && url.pathname === '/api/rodic/priprava') {
    if (!overeno(req)) return json(res, 401, { chyba: 'neplatny_token' });
    const b = await telo(req);
    if (typeof b.plan === 'string') pripraveno.plan = b.plan.slice(0, 200);
    if (Array.isArray(b.pripraveno)) pripraveno.pripraveno = b.pripraveno.map(String);
    console.log('příprava od rodiče:', JSON.stringify(pripraveno));
    return json(res, 200, { ok: true });
  }
  json(res, 404, { chyba: 'nenalezeno' });
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws/rodic' || !tokeny.has(url.searchParams.get('token') || '')) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.send(JSON.stringify({ typ: 'snapshot', ...snimek() }));
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ip = Object.values(os.networkInterfaces())
    .flat()
    .find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  console.log(`HUGO mock centrum: http://${ip || 'localhost'}:${PORT}  kód ${scenar.kod}`);
  console.log(`QR obsah: {"url":"http://${ip || 'localhost'}:${PORT}","kod":"${scenar.kod}"}`);
  setTimeout(dalsi, 1500);
});
