import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { nacistVydani, sestavitVydani } from './vydani.js';
import { webCentra } from './web.js';

let app: ReturnType<typeof Fastify>;
const tema = "document.documentElement.dataset.theme = 'dark';\r\n";
const temaMobilu = "document.documentElement.dataset.theme = 'light';\n";
const pc = '<!doctype html><script>' + tema + '</script><title>Centrum</title>';
const mobil = '<!doctype html><script>' + temaMobilu + '</script><meta name="hugo-mobil" content="2">';
const pozdeji = 'assets/Nastaveni-1.js';
const modul = 'export const nazev = "Původní nastavení";';
const zdroje: [string, string, string | Buffer][] = [
  ['assets/index-test_1.js', 'text/javascript', 'import("./Nastaveni-1.js");'],
  [pozdeji, 'text/javascript', modul],
  ['assets/style-1.css', 'text/css', 'body { color: black }'],
  ['assets/inter-2.woff', 'font/woff', Buffer.from([0, 0xff, 1])],
  ['assets/atkinson-1.woff2', 'font/woff2', Buffer.from([0xfe, 2, 0])],
  ['assets/ikona.svg', 'image/svg+xml', '<svg id="ikona"/>'],
  ['favicon.svg', 'image/svg+xml', '<svg id="favicon"/>'],
  ['hugo-logo-dark.svg', 'image/svg+xml', '<svg id="tmave"/>'],
  ['hugo-logo.svg', 'image/svg+xml', '<svg id="logo"/>'],
];

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('HUGO_MOBIL', undefined);
  vi.stubEnv('HUGO_MOBIL_ORIGIN', undefined);
  app = Fastify();
  app.get('/api/test', async () => ({ ok: true }));
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await app.close();
});

async function sestavit() {
  const slozka = await fsp.mkdtemp(path.join(tmpdir(), 'hugo-web-'));
  onTestFinished(() => fsp.rm(slozka, { recursive: true, force: true, maxRetries: 3 }));
  const dist = path.join(slozka, 'dist');
  await fsp.mkdir(path.join(dist, 'mobile-v2/web'), { recursive: true });
  await fsp.mkdir(path.join(dist, 'assets'));
  const vystupy = ['index.html', 'mobile-v2/web/index.html'];
  await fsp.writeFile(path.join(dist, 'index.html'), pc);
  await fsp.writeFile(path.join(dist, 'mobile-v2/web/index.html'), mobil);
  for (const [jmeno, , obsah] of zdroje) {
    await fsp.writeFile(path.join(dist, jmeno), obsah);
    if (jmeno.startsWith('assets/')) vystupy.push(jmeno);
  }
  await fsp.writeFile(path.join(dist, 'vydani.json'), JSON.stringify(sestavitVydani(dist, vystupy)));
  const web = nacistVydani(dist);
  if (!web) throw new Error('Zkušební vydání neprošlo kontrolou.');
  await app.register(webCentra, { web });
  await app.ready();
  return dist;
}

const skript = (text: string) => "script-src 'self' 'sha256-" +
  createHash('sha256').update(text.replace('\r\n', '\n')).digest('base64') + "'";

it('na nedostupný vstup upozorní česky a chybějící soubor nenahradí stránkou', async () => {
  await app.register(webCentra, { web: { soubor: () => undefined } });
  for (const url of ['/', '/mobile-v2/web/']) {
    const r = await app.inject(url);
    expect(r.statusCode).toBe(503);
    expect(r.body).toBe('Web HUGO Centra není připravený. Ve složce app spusťte npm run build.');
    expect(r.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(r.headers['cache-control']).toBe('no-store');
  }
  const r = await app.inject('/assets/chybi.js');
  expect(r.statusCode).toBe(404);
  expect(r.json()).toEqual({ chyba: 'Cesta neexistuje.' });
});

it('vrátí správný vstup i po obnovení odkazu, s CSP pro téma a vlastní zdroje', async () => {
  await sestavit();
  for (const url of ['/', '/index.html', '/prehled', '/navstevy', '/rodice', '/prezentace', '/dnes', '/upozorneni',
    '/vysledky', '/historie', '/zarizeni?zarizeni=hugo-05', '/zarizeni/hugo-05/prepis', '/nastaveni/uzivatele/', '/nastaveni/uceni']) {
    const r = await app.inject(url);
    expect(r.statusCode, url).toBe(200);
    expect(r.body).toBe(pc);
  }
  for (const url of ['/mobile-v2/web', '/mobile-v2/web/', '/mobile-v2/web/index.html']) {
    expect((await app.inject(url)).body).toBe(mobil);
  }
  const r = await app.inject('/');
  expect(r.headers).toMatchObject({
    'cache-control': 'no-store', 'content-type': 'text/html; charset=utf-8',
    'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
  });
  const csp = String(r.headers['content-security-policy']).split('; ');
  expect(csp).toEqual(expect.arrayContaining([
    "default-src 'none'", skript(tema), "connect-src 'self'",
    "frame-src 'none'", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'",
  ]));
  const hlavicky = await app.inject({ method: 'HEAD', url: '/mobile-v2/web/' });
  expect(hlavicky.statusCode).toBe(200);
  expect(hlavicky.body).toBe('');
  expect(hlavicky.headers['cache-control']).toBe('no-store');
  expect(hlavicky.headers['content-security-policy']).toContain(skript(temaMobilu));
});

it('obslouží moduly, písma a značku v původním kódování', async () => {
  await sestavit();
  for (const [jmeno, typ, obsah] of zdroje) {
    const r = await app.inject('/' + jmeno + '?v=1');
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload).toEqual(typeof obsah === 'string' ? Buffer.from(obsah) : obsah);
    expect(r.headers['content-type']).toContain(typ);
    expect(r.headers['cache-control']).toBe('private, max-age=3600');
    expect(String(r.headers['content-security-policy']).split('; ')).toContain("script-src 'self'");
  }
});

it('před čtením vyřadí API, soupis i jiné nepovolené cesty', async () => {
  const soubor = vi.fn(() => Buffer.from('neveřejné'));
  await app.register(webCentra, { web: { soubor } });
  expect((await app.inject('/api/test')).json()).toEqual({ ok: true });
  for (const url of ['/api', '/api/nezname', '/api/stav', '/%61pi/stav', '/data/uzivatele.json', '/.env', '/vydani.json',
    '/src/server/index.ts', '/mobile-v2/web/main.tsx', '/assets/test.js.map', '/assets/tajne.json', '/tajne.js',
    '/assets/%2e%2e%2ftajne.js', '/assets/..%5ctajne.js', '/node_modules/test.js', '/@vite/client']) {
    const r = await app.inject(url);
    expect(r.statusCode, url).toBe(404);
    expect(r.json()).toEqual({ chyba: 'Cesta neexistuje.' });
    expect(r.headers['content-type']).toContain('application/json');
    expect(r.headers['cache-control']).toBe('no-store');
  }
  expect((await app.inject({ method: 'POST', url: '/' })).statusCode).toBe(404);
  expect(soubor).not.toHaveBeenCalled();
});

it('po změně, přesunu i přesměrování dist vrací jen ověřené stránky, jejich CSP a odložený modul', async () => {
  const dist = await sestavit();
  const nove = 'assets/nove-2.js';
  // První požadavek na každý soubor přijde až po záměně.
  for (const jmeno of ['index.html', 'mobile-v2/web/index.html', pozdeji, nove]) {
    await fsp.writeFile(path.join(dist, jmeno), '<script>jineTema()</script>');
  }
  await fsp.unlink(path.join(dist, 'vydani.json'));

  async function overit() {
    for (const [url, html, temaStranky] of [['/nastaveni/uceni', pc, tema], ['/mobile-v2/web/', mobil, temaMobilu]]) {
      const r = await app.inject(url);
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload).toEqual(Buffer.from(html));
      expect(r.headers['cache-control']).toBe('no-store');
      expect(String(r.headers['content-security-policy']).split('; ')).toContain(skript(temaStranky));
    }
    const js = await app.inject('/' + pozdeji);
    expect(js.statusCode).toBe(200);
    expect(js.rawPayload).toEqual(Buffer.from(modul));
    const hlavicky = await app.inject({ method: 'HEAD', url: '/' + pozdeji });
    expect(hlavicky.statusCode).toBe(200);
    expect(hlavicky.headers['content-type']).toContain('text/javascript');
    expect(hlavicky.body).toBe('');
    const chybi = await app.inject('/' + nove);
    expect(chybi.statusCode).toBe(404);
    expect(chybi.json()).toEqual({ chyba: 'Cesta neexistuje.' });
  }

  // Nejdřív necháme Fastify načíst obsluhu app.inject i při samostatném spuštění tohoto testu.
  await app.inject('/api/test');
  const cteni = vi.spyOn(fsp, 'readFile');
  const umisteni = vi.spyOn(fsp, 'realpath');
  const vlastnosti = vi.spyOn(fsp, 'stat');
  const otevreni = vi.spyOn(fs, 'openSync');
  await overit();
  const presunuto = path.join(path.dirname(dist), 'jine');
  await fsp.rename(dist, presunuto);
  await overit();
  await fsp.symlink(presunuto, dist, 'junction');
  await overit();
  expect(cteni).not.toHaveBeenCalled();
  expect(umisteni).not.toHaveBeenCalled();
  expect(vlastnosti).not.toHaveBeenCalled();
  expect(otevreni).not.toHaveBeenCalled();
});

it('stejná ochrana hostitele platí pro oba vstupy i jejich soubory', async () => {
  await sestavit();
  const host = 'centrum.nemocnice.example';
  const origin = 'https://' + host;
  vi.stubEnv('HUGO_MOBIL_ORIGIN', origin);
  expect((await app.inject({ url: '/', headers: { host } })).statusCode).toBe(403);
  vi.stubEnv('HUGO_MOBIL', '1');
  for (const url of ['/', '/mobile-v2/web/', '/' + pozdeji]) {
    expect((await app.inject({ url, headers: { host, origin } })).statusCode).toBe(200);
    expect((await app.inject({ url, headers: { host, origin: 'http://' + host } })).statusCode).toBe(403);
    expect((await app.inject({ url, headers: { host: 'cizi.example', 'x-forwarded-host': host } })).statusCode).toBe(403);
    expect((await app.inject({ url, remoteAddress: '192.0.2.1', headers: { host, origin } })).statusCode).toBe(403);
  }
});
