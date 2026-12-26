/** Vývojová ukázka pro Nebojím se. Veškerý stav žije jen v paměti tohoto procesu. */
const http = require('node:http');
const { Buffer } = require('node:buffer');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { isIPv4 } = require('node:net');
const { networkInterfaces } = require('node:os');
const { join } = require('node:path');
const { WebSocket, WebSocketServer } = require('ws');
const { toQR } = require('toqr'); // místní kodér z uzamčených závislostí Expo CLI
const { require: nactiTs } = require('tsx/cjs/api');
const { postupy } = nactiTs('../src/content/procedures.ts', module.filename);
const { precistSnimek } = nactiTs('../src/net/snapshot.ts', module.filename);
const { barvy } = nactiTs('../src/theme.ts', module.filename);
const scenar = require('./scenar.json');

const MISTNI = '127.0.0.1';
const MAX_TEL = 16;
const PLATNOST = 15 * 60_000;
const MAX_BAJTU = 2048;
const kroky = new Set(postupy[scenar.navsteva.vysetreni].kroky.map(k => k.id));

/** --lan vyžaduje konkrétní adresu rozhraní počítače. Žádné automatické hledání adresy. */
function adresaPro(args, rozhrani = networkInterfaces) {
  if (!args.length) return MISTNI;
  const [volba, ip] = args;
  if (args.length !== 2 || volba !== '--lan' || !isIPv4(ip)
    || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
    || !Object.values(rozhrani()).flat().some(i => i && !i.internal && i.family === 'IPv4' && i.address === ip)) {
    throw new Error('Zadejte vlastní soukromou adresu IPv4 počítače za --lan, nebo volbu vynechte.');
  }
  return ip;
}

function povoleno(req, cil) {
  const { host, origin } = req.headers;
  return req.headersDistinct.host?.length === 1 && host === cil.host
    && (origin === undefined || origin === cil.origin)
    && req.headers['sec-fetch-site'] !== 'cross-site';
}

function json(res, kod, data) {
  res.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function chyba(res, kod, text) {
  res.setHeader('Connection', 'close');
  json(res, kod, { chyba: text });
}

async function telo(req, res) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')
    || req.headers['content-encoding']) {
    return chyba(res, 415, 'Očekáváme JSON v UTF-8.');
  }
  if (Number(req.headers['content-length']) > MAX_BAJTU) return chyba(res, 413, 'Zpráva je příliš dlouhá.');
  const casti = [];
  let delka = 0;
  for await (const cast of req.iterator({ destroyOnReturn: false })) {
    delka += cast.length;
    if (delka > MAX_BAJTU) return chyba(res, 413, 'Zpráva je příliš dlouhá.');
    casti.push(cast);
  }
  try {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(casti)));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Poškozenou zprávu ani její obsah nevypisujeme.
  }
  chyba(res, 400, 'Neplatná zpráva.');
}

function platnaPriprava(data) {
  const { plan, pripraveno } = data;
  return Object.keys(data).every(k => k === 'plan' || k === 'pripraveno')
    && (plan !== undefined || pripraveno !== undefined)
    && (plan === undefined || (typeof plan === 'string' && plan.trim().length > 0
      && plan.length <= 200 && !/\p{Cc}/u.test(plan)))
    && (pripraveno === undefined || (Array.isArray(pripraveno) && pripraveno.length <= kroky.size
      && new Set(pripraveno).size === pripraveno.length && pripraveno.every(k => kroky.has(k))));
}

function stranaQr(cil) {
  const obsah = JSON.stringify({ url: cil.origin, kod: scenar.kod });
  const pixely = toQR(obsah);
  const n = Math.sqrt(pixely.length);
  const cesta = [];
  pixely.forEach((bod, i) => {
    if (bod) cesta.push(`M${i % n} ${Math.floor(i / n)}h1v1h-1z`);
  });
  const soubor = cesta => readFileSync(join(module.path, '../assets', cesta)).toString('base64');
  const pokyn = cil.hostname === MISTNI
    ? `Pro telefon připojený přes USB spusťte na počítači <code>adb reverse tcp:${cil.port} tcp:${cil.port}</code>`
    : 'Telefon i počítač musí být ve stejné soukromé zkušební síti.';
  return `<!doctype html>
<html lang="cs"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Zkušební návštěva · Nebojím se</title>
<style>
  @font-face{font-family:Geist;src:url(data:font/ttf;base64,${soubor('fonts/Geist_500Medium.ttf')});font-weight:500}
  @font-face{font-family:Geist;src:url(data:font/ttf;base64,${soubor('fonts/Geist_800ExtraBold.ttf')});font-weight:800}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 16px;
    background:${barvy.cream};color:${barvy.ink};font:500 1rem/1.5 Geist,system-ui,sans-serif}
  main{width:min(100%,46rem);min-width:0}
  header{display:flex;gap:12px;align-items:center;font-weight:800;font-size:1.125rem;margin-bottom:24px}
  img{width:44px;border-radius:12px}
  h1{font-size:clamp(1.75rem,5vw,2.25rem);letter-spacing:-.03em;line-height:1.15;margin:0}
  b{font-weight:800}
  p{margin:16px 0 0;color:${barvy.fg2}}
  code{display:block;color:${barvy.ink};overflow-wrap:anywhere;margin-top:4px}
  section{display:grid;grid-template-columns:1fr 17rem;align-items:center;gap:28px}
  svg{display:block;width:min(100%,17rem);height:auto;margin:auto;background:${barvy.white};border-radius:16px}
  dl{margin:24px 0 0;display:flex;flex-wrap:wrap;gap:16px 36px;padding:20px;
    background:${barvy.white};border-radius:20px;border:2px solid ${barvy.line}}
  dt{font-size:.875rem;color:${barvy.fg2}}
  dd{margin:4px 0 0;font-weight:800;overflow-wrap:anywhere}
  .kod{color:${barvy.lavText};letter-spacing:.1em}
  @media(max-width:42rem){section{grid-template-columns:1fr;gap:20px}dl{margin-top:20px}header{margin-bottom:16px}}
</style></head>
<body><main>
<header><img alt="" src="data:image/png;base64,${soubor('icon.png')}">Nebojím se</header>
<section>
  <div>
    <h1>Zkušební návštěva</h1>
    <p>Ve vývojové verzi otevřete záložku <b>Návštěva</b> a zvolte <b>Naskenovat QR kód</b>. Zkontrolujte adresu a klepněte na <b>Připojit</b>.</p>
    <p>${pokyn}</p>
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="QR kód zkušební návštěvy" viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges">
    <path d="${cesta.join('')}"/>
  </svg>
</section>
<dl>
  <div><dt>Kód pro ruční zadání</dt><dd class="kod">${scenar.kod}</dd></div>
  <div><dt>Adresa zkušebního centra</dt><dd>${cil.origin}</dd></div>
</dl>
<p><b>Pouze smyšlená data.</b> Použijte zkušební profil bez údajů skutečných rodin. Připojení platí 15 minut.</p>
</main></body></html>`;
}

async function spustit({ args = [], port = process.env.PORT ?? '8790', naplanovat = setTimeout } = {}) {
  if ([process.env.NODE_ENV, process.env.APP_ENV].some(v => v && !['development', 'test'].includes(v))) {
    throw new Error('Zkušební centrum je určené jen pro vývoj.');
  }
  // Číselná nula je vyhrazena testu s náhodným místním portem.
  const ip = adresaPro(args);
  if (!(port === 0 && ip === MISTNI) && (!/^[1-9]\d{3,4}$/.test(port) || +port < 1024 || +port > 65535)) {
    throw new Error('Zvolte port od 1024 do 65535.');
  }
  if (!/^[A-Z0-9]{6}$/.test(scenar.kod)) throw new Error('Neplatný zkušební kód.');
  let cil;
  let stranka;
  let casovac;
  let udalosti = [];
  const pristupy = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false });

  function uklidit() {
    for (const [token, p] of pristupy) {
      if (p.do <= Date.now()) {
        pristupy.delete(token);
        p.ws?.close(4001, 'Platnost připojení skončila.');
      }
    }
  }

  function snimek(p) {
    const z = precistSnimek({ udalosti }, scenar.navsteva.vysetreni);
    return {
      ...scenar.navsteva, stav: z.stav, krok: z.krok, max: z.max,
      strach_pred: z.strachPred, strach_po: z.strachPo,
      plan: p.plan ?? z.plan, pripraveno: [...new Set([...p.pripraveno, ...z.pripraveno])],
      udalosti,
    };
  }

  function poslat(ws, zprava) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 16_384) return ws.terminate();
    ws.send(JSON.stringify(zprava));
  }

  function dalsi() {
    uklidit();
    const vzor = scenar.udalosti[udalosti.length];
    const u = vzor && { ...vzor, ts: Math.floor(Date.now() / 1000) };
    if (u) udalosti.push(u);
    else udalosti = [];
    for (const p of pristupy.values()) {
      if (!p.ws || (u?.typ === 'plan' && p.plan)) continue;
      poslat(p.ws, u ?? { typ: 'snapshot', ...snimek(p) });
    }
    const pauza = udalosti.length === scenar.udalosti.length ? scenar.pauzaNaKonciSekund : scenar.krokSekund;
    casovac = naplanovat(dalsi, pauza * 1000);
  }

  async function obslouzit(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!povoleno(req, cil)) return chyba(res, 403, 'Nepovolená adresa nebo původ požadavku.');
    const { method, url } = req;
    if (method === 'GET' && (url === '/' || url === '/qr')) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      return res.end(stranka);
    }
    if (method === 'POST' && url === '/api/rodic/pripojit') {
      const data = await telo(req, res);
      if (!data) return;
      if (Object.keys(data).length !== 1 || typeof data.kod !== 'string' || !/^[a-z0-9]{6}$/i.test(data.kod)) {
        return chyba(res, 400, 'Zadejte šest znaků zkušebního kódu.');
      }
      if (data.kod.toUpperCase() !== scenar.kod) return chyba(res, 404, 'Neplatný zkušební kód.');
      uklidit();
      if (pristupy.size >= MAX_TEL) return chyba(res, 429, 'Zkušební centrum je plné. Zkuste to později.');
      const token = randomBytes(24).toString('hex');
      pristupy.set(token, { do: Date.now() + PLATNOST, pripraveno: [], plan: null, ws: null });
      return json(res, 200, { token, navsteva: scenar.navsteva });
    }

    const ulozit = method === 'POST' && url === '/api/rodic/priprava';
    if (!ulozit && !(method === 'GET' && url === '/api/rodic/navsteva')) {
      return chyba(res, 404, 'Tuto cestu zkušební centrum nepodporuje.');
    }
    uklidit();
    const token = /^Bearer ([a-f0-9]{48})$/i.exec(req.headers.authorization || '')?.[1];
    const p = pristupy.get(token);
    if (!p || req.headersDistinct.authorization.length !== 1) return chyba(res, 401, 'Připojte se znovu.');
    if (ulozit) {
      const data = await telo(req, res);
      if (!data) return;
      if (!platnaPriprava(data)) return chyba(res, 400, 'Zkontrolujte plán a kroky zkušební návštěvy.');
      if (p.do <= Date.now()) return chyba(res, 401, 'Připojte se znovu.');
      if (data.plan !== undefined) p.plan = data.plan;
      if (data.pripraveno !== undefined) p.pripraveno = data.pripraveno;
      return json(res, 200, { ok: true, ...snimek(p) });
    }
    return json(res, 200, snimek(p));
  }

  const server = http.createServer({
    requestTimeout: 8000, headersTimeout: 5000, connectionsCheckingInterval: 1000,
    keepAliveTimeout: 2000, maxHeaderSize: 8192,
  }, (req, res) => {
    obslouzit(req, res).catch(() => {
      if (!res.headersSent && !res.destroyed) chyba(res, 400, 'Požadavek se nepodařilo načíst.');
      else res.destroy();
    });
  });
  server.maxConnections = 64;
  server.setTimeout(10_000);
  server.on('upgrade', (req, socket, head) => {
    const odmitnout = kod => socket.end(`HTTP/1.1 ${kod} \r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    if (req.method !== 'GET' || !povoleno(req, cil)) return odmitnout(403);
    uklidit();
    const token = /^\/ws\/rodic\?token=([a-f0-9]{48})$/.exec(req.url)?.[1];
    const p = pristupy.get(token);
    if (!p) return odmitnout(401);
    wss.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => ws.terminate());
      ws.on('message', () => ws.close(1008, 'Spojení je pouze pro čtení.'));
      ws.on('close', () => { if (p.ws === ws) p.ws = null; });
      p.ws?.terminate();
      p.ws = ws;
      poslat(ws, { typ: 'snapshot', ...snimek(p) });
    });
  });

  server.listen(+port, ip);
  await once(server, 'listening');
  const vazba = server.address();
  if (vazba.address !== ip) {
    server.close();
    throw new Error('Adresa se liší od zvolené adresy.');
  }
  cil = new URL(`http://${ip}:${vazba.port}`);
  try {
    stranka = stranaQr(cil);
  } catch (e) {
    server.close();
    throw e;
  }
  casovac = naplanovat(dalsi, 1500);
  return {
    adresa: cil.origin,
    zavrit() {
      clearTimeout(casovac);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      pristupy.clear();
      server.close();
      server.closeAllConnections();
      return once(server, 'close');
    },
  };
}

module.exports = { adresaPro, spustit };

if (require.main === module) {
  spustit({ args: process.argv.slice(2) }).then(({ adresa }) => {
    console.log(`Zkušební návštěva jen pro smyšlená data — ${adresa}/qr`);
    console.log('Server ukončíte stisknutím Ctrl+C.');
  }).catch(() => {
    console.error('Zkušební centrum nelze spustit. Zkontrolujte vývojové prostředí, místní adresu a port podle README.');
    process.exitCode = 1;
  });
}
