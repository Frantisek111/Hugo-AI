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
    ...scenar.navsteva,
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
    console.log('příprava od rodiče přijata');
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/qr')) {
    // stránka „Pozvat rodiče“ jako v aplikaci sester: QR s adresou tohoto centra a kódem
    // otevřeno na tomto počítači (localhost) → do QR patří IP v síti, ať ji telefon najde
    const host = /^(localhost|127\.|\[::1\])/.test(req.headers.host || '') ? `${ipSite() || 'localhost'}:${PORT}` : req.headers.host;
    const adresa = `http://${host}`;
    const obsah = JSON.stringify({ url: adresa, kod: scenar.kod });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(stranaQr(obsah, scenar.kod, adresa));
  }
  json(res, 404, { chyba: 'nenalezeno' });
});

function stranaQr(obsah, kod, adresa) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pozvat rodiče</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fbf4e6;color:#2b1f3b;font:17px/1.45 system-ui,sans-serif}
  main{max-width:420px;padding:32px 20px;text-align:center}
  h1{font-size:30px;letter-spacing:-.03em;margin:0 0 8px}
  #qr{background:#fff;border:2px solid rgba(43,31,59,.1);border-radius:20px;padding:20px;display:inline-block;margin:20px 0}
  #qr img{display:block;width:260px;height:260px;image-rendering:pixelated}
  .kod{font:700 40px/1 ui-monospace,monospace;letter-spacing:.12em;color:#8a72d8}
  p{color:#66597a}
</style></head><body><main>
<h1>Pozvat rodiče</h1>
<p>V aplikaci HUGO – Nebojím se zvolte Pro rodiče → Návštěva → Naskenovat QR kód.</p>
<div id="qr"></div>
<div class="kod">${esc(kod)}</div>
<p>Nebo zadejte kód ručně. Adresa centra: ${esc(adresa)}</p>
</main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script>
<script>
  var q = qrcode(0, 'M'); q.addData(${JSON.stringify(obsah)}); q.make();
  document.getElementById('qr').innerHTML = q.createImgTag(8, 0);
</script></body></html>`;
}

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

const ipSite = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .find((i) => i && i.family === 'IPv4' && !i.internal && !/^172\.(1[6-9]|2\d|3[01])\./.test(i.address))?.address;

server.listen(PORT, '0.0.0.0', () => {
  const ip = ipSite();
  console.log(`HUGO mock centrum: http://${ip || 'localhost'}:${PORT}  kód ${scenar.kod}`);
  console.log(`QR kód pro rodiče: otevřete v prohlížeči http://${ip || 'localhost'}:${PORT}/qr`);
  setTimeout(dalsi, 1500);
});
