import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, type TestContext } from 'node:test';
import { setTimeout as pauza } from 'node:timers/promises';
import { WebSocketServer, type WebSocket } from 'ws';
import { TokenySimulatoru, adresaOta, krokySimulatoru, volbySimulatoru } from './simulator';

const mac = '02:48:55:47:4F:01';
const prihlaseni = { id: 'hugo-01', token: 'testovaci-pristup-01' };
const mistni = 'ws://127.0.0.1:3001/ws/zarizeni';
const e2e = 'ws://127.0.0.1:3021/ws/zarizeni';
const jiny = 'ws://192.168.10.2:3001/ws/zarizeni';

function docasnaSlozka(t: TestContext) {
  const cesta = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-simulator-'));
  t.after(() => { fs.rmSync(cesta, { recursive: true, force: true }); });
  return cesta;
}

describe('Výběr testovacího Centra', () => {
  it('bez voleb zůstane na tomto počítači, přijme i volby z e2e/prostredi.mjs', () => {
    assert.deepEqual({ ...volbySimulatoru([]) }, { url: mistni, pocet: 3, rychlost: 1 });
    assert.deepEqual({ ...volbySimulatoru(['--pocet', '1', '--rychlost', '4', '--url', e2e]) }, { url: e2e, pocet: 1, rychlost: 4 });
    for (const host of ['127.0.0.1', '[::1]', '10.20.30.40', '172.16.0.1', '172.31.0.1', '192.168.0.2']) {
      const url = `wss://${host}:3001/ws/zarizeni`;
      assert.equal(volbySimulatoru(['--url', url]).url, url);
    }
  });

  it('neplatná nebo dvojí volba nesmí potichu vybrat jiný server', () => {
    for (const volby of [
      ['--url'], ['--url', ''], ['--url', '--hned'], ['--url', mistni, '--url', e2e],
      ['--rychlost', 'Infinity'], ['--rychlost', '0'], ['--pocet', '1.5'], ['--pocet', '4'], ['--neznamy'],
    ]) assert.throws(() => volbySimulatoru(volby));
    for (const cast of ['127.1', '127.000.0.1', '0x7f000001', '2130706433', '0.0.0.0', '192.168.0.999',
      '172.32.0.1', '169.254.1.1', '203.0.113.1', '127.0.0.1.example', 'uzivatel@127.0.0.1', '127.0.0.1\n']) {
      assert.throws(() => volbySimulatoru(['--url', mistni.replace('127.0.0.1', cast)]));
    }
    for (const url of [mistni + '?', mistni + '#', mistni + '/', mistni.replace('3001', '0'), mistni.replace('3001', '65536'),
      mistni.replace('/ws/', '/a/../ws/'), mistni.replace('ws:', 'http:'), mistni.replace(':3001', ''), ' ' + mistni]) {
      assert.throws(() => volbySimulatoru(['--url', url]));
    }
  });

  it('přijímá jen přesnou cestu skladu na stejném hostiteli, portu a odpovídajícím protokolu', () => {
    const url = 'http://127.0.0.1:3001/ota/test_1.bin';
    assert.equal(adresaOta(mistni, url), true);
    assert.equal(adresaOta(mistni.replace('ws:', 'wss:'), url.replace('http:', 'https:')), true);
    for (const zmena of [jiny, e2e, mistni.replace('ws:', 'wss:')]) assert.equal(adresaOta(zmena, url), false);
    for (const podvrh of [null, {}, '/ota/test.bin', url + '#x', url + '?a=1', url.replace('127', 'uzivatel@127'),
      url.replace('test_1', '../a'), url.replace('test_1', '%2f'), url.replace('/ota/', '/jine/'), url.replace('.bin', '.zip')]) {
      assert.equal(adresaOta(mistni, podvrh), false);
    }
  });

  it('párování patří jedné adrese a MAC i po novém spuštění, zapomenutí je místní', (t) => {
    const dir = docasnaSlozka(t);
    const tokeny = new TokenySimulatoru(dir, mistni);
    tokeny.ulozit(mac, prihlaseni);
    const soubor = path.join(dir, '.sim-tokeny.json');
    if (process.platform !== 'win32') assert.equal(fs.statSync(soubor).mode & 0o777, 0o600);
    assert.deepEqual(new TokenySimulatoru(dir, mistni).pro(mac), prihlaseni);
    assert.equal(tokeny.pro('02:48:55:47:4F:02'), undefined);
    for (const url of [e2e, jiny, mistni.replace('ws:', 'wss:')]) {
      assert.equal(new TokenySimulatoru(dir, url).pro(mac), undefined);
    }
    new TokenySimulatoru(dir, e2e).ulozit(mac, { ...prihlaseni, token: 'druhy' });
    tokeny.ulozit();
    assert.equal(new TokenySimulatoru(dir, mistni).pro(mac), undefined);
    assert.equal(new TokenySimulatoru(dir, e2e).pro(mac)?.token, 'druhy');
  });

  it('nepoužije starý, poškozený, duplicitní ani nesprávně zapsaný přístupový údaj', (t) => {
    const dir = docasnaSlozka(t);
    const zaznam = { ...prihlaseni, server: mistni, mac };
    for (const data of ['{', JSON.stringify({ [mac]: prihlaseni }), ...[
      [zaznam, zaznam], [{ ...zaznam, token: 'x\ny' }], [{ ...zaznam, id: {} }], [{ mac, ...prihlaseni }],
    ].map((parovani) => JSON.stringify({ verze: 2, parovani }))]) {
      fs.writeFileSync(path.join(dir, '.sim-tokeny.json'), data);
      assert.equal(new TokenySimulatoru(dir, mistni).pro(mac), undefined);
    }
  });

  it('bez platného vyšetření nejsou kroky ani náhradní odběr', () => {
    for (const kod of ['', ' ', 'neznámé', 'constructor', '__proto__']) assert.deepEqual(krokySimulatoru(kod), []);
    assert.deepEqual(krokySimulatoru('uzv'), ['priprava', 'gel', 'vysetreni', 'hotovo']);
  });
});

async function server(t: TestContext, obsluha: RequestListener) {
  const http = createServer(obsluha);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const port = (http.address() as AddressInfo).port;
  t.after(() => {
    http.closeAllConnections();
    http.close();
  });
  return { http, ws: `ws://127.0.0.1:${port}/ws/zarizeni`, ota: `http://127.0.0.1:${port}/ota/test.bin` };
}

function spustit(t: TestContext, dir: string, url: string) {
  // Žádné účty, klíče, konfigurační soubory ani adresy z prostředí volajícího.
  const proces = spawn(process.execPath, ['--import', 'tsx', 'scripts/sim.ts', '--pocet', '1', '--rychlost', '20', '--url', url], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { HUGO_DATA_DIR: dir, HOME: dir, TMPDIR: dir, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
  });
  let vystup = '';
  proces.stdout.on('data', (b) => { vystup += b; });
  proces.stderr.on('data', (b) => { vystup += b; });
  const konec = once(proces, 'close');
  t.after(async () => { proces.kill(); await konec; });
  return { vystup: () => vystup, k2: () => proces.stdin.write('k2 hugo-01\n'), konec };
}

async function cekat(kontrola: () => void) {
  const konec = Date.now() + 8000;
  while (Date.now() < konec) {
    try { kontrola(); return; }
    catch (e) { if (!(e instanceof assert.AssertionError)) throw e; }
    await pauza(25);
  }
  kontrola();
}

function overitHello(zprava: Record<string, unknown> | undefined, ocekavane: typeof prihlaseni) {
  assert.ok(zprava);
  assert.deepEqual({ mac: zprava.mac, id: zprava.id, token: zprava.token }, { mac, ...ocekavane });
}

async function brana(t: TestContext, obsluha: RequestListener) {
  const cil = await server(t, obsluha);
  const wss = new WebSocketServer({ server: cil.http, path: '/ws/zarizeni' });
  const zpravy: Record<string, unknown>[] = [];
  let klient: WebSocket;
  wss.on('connection', (ws) => {
    klient = ws;
    ws.on('message', (data) => zpravy.push(JSON.parse(data.toString())));
  });
  t.after(() => {
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  });
  const prijato = (typ: string) => zpravy.filter((m) => m.typ === typ);
  const poslat = (m: unknown) => klient.send(JSON.stringify(m));
  const prikaz = (id: number, prikaz: string, data = {}) => poslat({ typ: 'prikaz', id, prikaz, ...data });
  const potvrzeno = (id: number, ok: boolean) => cekat(() => assert.equal(prijato('ack').find((m) => m.id === id)?.ok, ok));
  return { ...cil, prijato, poslat, prikaz, potvrzeno };
}

describe('Skutečné připojení simulátoru na tomto počítači', () => {
  it('nezveřejní obsah neplatné adresy ani nepřejde na náhradní server', { timeout: 30_000 }, async (t) => {
    const sim = spustit(t, docasnaSlozka(t), mistni.replace('127', 'citlive-heslo@127'));
    const [kod] = await sim.konec;
    assert.equal(kod, 1);
    assert.ok(sim.vystup().includes('Neplatné volby'));
    assert.ok(!sim.vystup().includes('citlive-heslo'));
  });

  it('odmítne přesměrování WebSocketu i se známým párováním', { timeout: 30_000 }, async (t) => {
    const dir = docasnaSlozka(t);
    const jinde = await brana(t, (_req, res) => res.end());
    const prvni = await server(t, (_req, res) => { res.writeHead(302, { Location: jinde.ws }); res.end(); });
    new TokenySimulatoru(dir, prvni.ws).ulozit(mac, prihlaseni);
    const sim = spustit(t, dir, prvni.ws);
    await cekat(() => assert.ok(sim.vystup().includes('Centrum není dostupné')));
    assert.equal(jinde.prijato('hello')?.length, 0);
    assert.ok(!sim.vystup().includes(prihlaseni.token));
  });

  it('při restartu zachová adresu, na jiném portu ani při přesměrování OTA přístup neprozradí', { timeout: 30_000 }, async (t) => {
    const dir = docasnaSlozka(t);
    fs.writeFileSync(path.join(dir, '.sim-tokeny.json'), JSON.stringify({ [mac]: prihlaseni }));
    const jinePozadavky: string[] = [];
    const jinde = await brana(t, (req, res) => { jinePozadavky.push(req.url!); res.end(); });
    const hlavicky: unknown[] = [];
    const cil = await brana(t, (req, res) => {
      hlavicky.push(req.headers['x-hugo-token']);
      if (req.url === '/ota/presmerovat.bin') res.writeHead(307, { Location: jinde.ota });
      res.end('ukazka');
    });
    const sim = spustit(t, dir, cil.ws);
    await cekat(() => overitHello(cil.prijato('hello')[0], { token: '', id: '' }));
    cil.poslat(null);
    cil.poslat({ typ: 'hugo_server', url: jinde.ws });
    cil.poslat({ typ: 'vitej', id: prihlaseni.id });
    cil.prikaz(1, 'ota', { url: cil.ota });
    cil.poslat({ typ: 'sparovano', ...prihlaseni });
    await cekat(() => assert.equal(cil.prijato('stav')?.length, 1));
    assert.equal(cil.prijato('ack')?.length, 0);
    assert.deepEqual(hlavicky, []);
    cil.prikaz(2, 'restart');
    await cekat(() => overitHello(cil.prijato('hello')[1], { ...prihlaseni }));
    assert.equal(jinde.prijato('hello')?.length, 0);
    cil.poslat({ typ: 'vitej', id: prihlaseni.id });
    cil.prikaz(3, 'ota', { url: jinde.ota });
    await cil.potvrzeno(3, false);
    cil.prikaz(4, 'ota', { url: cil.ota.replace('test.bin', 'presmerovat.bin') });
    await cekat(() => assert.equal(cil.prijato('ota')[0]?.ok, false));
    cil.prikaz(5, 'ota', { url: cil.ota });
    await cekat(() => assert.equal(cil.prijato('ota')[1]?.ok, true));
    assert.deepEqual(hlavicky, [prihlaseni.token, prihlaseni.token]);
    assert.deepEqual(jinePozadavky, []);
    spustit(t, dir, jinde.ws);
    await cekat(() => overitHello(jinde.prijato('hello')[0], { token: '', id: '' }));
    cil.poslat({ typ: 'odmitnuto', duvod: 'soukromy-duvod' });
    await cekat(() => assert.ok(sim.vystup().includes('Centrum odmítlo')));
    assert.doesNotMatch(sim.vystup(), /soukromy-duvod|testovaci-pristup-01/);
    await cekat(() => assert.equal(new TokenySimulatoru(dir, cil.ws).pro(mac), undefined));
  });

  it('K2 čeká na platné vyšetření, ultrazvuk je obecný a soukromé texty nejdou do výpisu', { timeout: 30_000 }, async (t) => {
    const cil = await brana(t, (_req, res) => res.end());
    const sim = spustit(t, docasnaSlozka(t), cil.ws);
    await cekat(() => assert.equal(cil.prijato('hello')?.length, 1));
    cil.poslat({ typ: 'sparovano', ...prihlaseni });
    cil.poslat({ typ: 'config', nazev: 'soukromy-nazev', jmeno: 'soukrome-jmeno', kontext: 'soukromy-kontext', vysetreni: '' });
    cil.prikaz(1, 'rict', { text: 'soukromy-vzkaz', hlas: 'sestra' });
    await cil.potvrzeno(1, true);
    await cekat(() => assert.equal(cil.prijato('replika')[0]?.text, 'soukromy-vzkaz'));
    sim.k2();
    await cekat(() => assert.ok(sim.vystup().includes('Není přiřazeno vyšetření')));
    cil.prikaz(2, 'vydat', { jmeno: 'soukrome-jmeno', vysetreni: 'nezname', zacit: false });
    await cil.potvrzeno(2, true);
    sim.k2();
    await cekat(() => assert.equal(sim.vystup().match(/Není přiřazeno/g)?.length, 2));
    cil.prikaz(3, 'faze', { faze: 'hotovo' });
    await cil.potvrzeno(3, false);
    assert.deepEqual(cil.prijato('faze'), []);
    assert.doesNotMatch(sim.vystup(), /hotov|odběr/i);

    cil.prikaz(4, 'vydat', { jmeno: 'soukrome-jmeno', vysetreni: 'uzv', jazyk: 'uk', zacit: false });
    await cil.potvrzeno(4, true);
    cil.prikaz(5, 'faze', { faze: 'vpich' });
    await cil.potvrzeno(5, false);
    for (const faze of ['priprava', 'gel', 'vysetreni']) {
      sim.k2();
      await cekat(() => assert.equal(cil.prijato('faze').at(-1)?.faze, faze));
    }
    await cekat(() => assert.match(String(cil.prijato('replika').at(-1)?.preklad), /ultrazvuku/));
    const rec = JSON.stringify(cil.prijato('replika'));
    assert.match(rec, /gel/);
    assert.match(rec, /УЗД/);
    assert.doesNotMatch(rec, /bříš|srd|studen|tepl|живот|серц|холод|тепл/i);
    cil.prikaz(6, 'vratit');
    await cil.potvrzeno(6, true);
    sim.k2();
    await cekat(() => assert.equal(sim.vystup().match(/Není přiřazeno/g)?.length, 3));
    assert.deepEqual(cil.prijato('faze').map((m) => m.faze), ['priprava', 'gel', 'vysetreni']);
    assert.doesNotMatch(sim.vystup(), /soukrom|testovaci-pristup-01|УЗД|gel\.|ultrazvuku|hotovo/i);
  });
});
