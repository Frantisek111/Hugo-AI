import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webCentra } from './web.js';

const test = vi.hoisted(() => ({ slozka: '' }));
vi.mock('../paths.js', async (puvodni) => ({
  ...await puvodni<typeof import('../paths.js')>(),
  get APP_DIR() { return test.slozka; },
}));

let app: ReturnType<typeof Fastify>;
const dist = (jmeno: string) => path.join(test.slozka, 'dist', jmeno);
const tema = "document.documentElement.dataset.theme = 'dark';\r\n";
const pc = '<!doctype html><script>' + tema + '</script><title>Centrum</title>';
const mobil = '<!doctype html><meta name="hugo-mobil" content="2">';

beforeEach(async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('HUGO_MOBIL', undefined);
  vi.stubEnv('HUGO_MOBIL_ORIGIN', undefined);
  test.slozka = await mkdtemp(path.join(tmpdir(), 'hugo-web-'));
  app = Fastify();
  app.get('/api/test', async () => ({ ok: true }));
  await app.register(webCentra);
});

afterEach(async () => {
  await app.close();
  await rm(test.slozka, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function sestavit() {
  await mkdir(dist('mobile-v2/web'), { recursive: true });
  await mkdir(dist('assets'));
  await writeFile(dist('index.html'), pc);
  await writeFile(dist('mobile-v2/web/index.html'), mobil);
}

it('na chybějící sestavení upozorní česky a chybějící soubor nenahradí stránkou', async () => {
  for (const url of ['/', '/mobile-v2/web/']) {
    const r = await app.inject(url);
    expect(r.statusCode).toBe(503);
    expect(r.body).toContain('npm run build');
    expect(r.body).not.toContain(test.slozka);
    expect(r.headers['cache-control']).toBe('no-store');
  }
  expect((await app.inject('/assets/chybi.js')).statusCode).toBe(404);
});

it('vrátí správný vstup i po obnovení odkazu, s CSP pro téma a vlastní zdroje', async () => {
  await sestavit();
  for (const url of ['/', '/index.html', '/prehled', '/navstevy', '/rodice', '/prezentace', '/dnes', '/upozorneni',
    '/vysledky', '/historie', '/zarizeni?zarizeni=hugo-05', '/zarizeni/hugo-05/prepis', '/nastaveni/uzivatele/']) {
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
  const otisk = createHash('sha256').update(tema.replace('\r\n', '\n')).digest('base64');
  expect(csp).toEqual(expect.arrayContaining([
    "default-src 'none'", `script-src 'self' 'sha256-${otisk}'`, "connect-src 'self'",
    "frame-src 'none'", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'",
  ]));
  const hlavicky = await app.inject({ method: 'HEAD', url: '/mobile-v2/web/' });
  expect(hlavicky.statusCode).toBe(200);
  expect(hlavicky.body).toBe('');
});

it('obslouží moduly, písma a značku, API i soukromé soubory ponechá mimo web', async () => {
  await sestavit();
  for (const [jmeno, typ] of [
    ['assets/index-test_1.js', 'text/javascript'], ['assets/style-1.css', 'text/css'],
    ['assets/inter-2.woff', 'font/woff'], ['assets/atkinson-1.woff2', 'font/woff2'],
    ['favicon.svg', 'image/svg+xml'], ['hugo-logo-dark.svg', 'image/svg+xml'], ['hugo-logo.svg', 'image/svg+xml'],
  ]) {
    await writeFile(dist(jmeno), jmeno);
    const r = await app.inject('/' + jmeno + '?v=1');
    expect(r.statusCode).toBe(200);
    expect(r.body).toBe(jmeno);
    expect(r.headers['content-type']).toContain(typ);
  }
  expect((await app.inject('/api/test')).json()).toEqual({ ok: true });
  await writeFile(dist('assets/test.js.map'), 'neveřejné');
  await writeFile(dist('assets/tajne.json'), 'neveřejné');
  await writeFile(dist('tajne.js'), 'neveřejné');
  for (const url of ['/api', '/api/nezname', '/api/stav', '/%61pi/stav', '/data/uzivatele.json', '/.env',
    '/src/server/index.ts', '/mobile-v2/web/main.tsx', '/assets/test.js.map', '/assets/tajne.json', '/tajne.js',
    '/assets/%2e%2e%2ftajne.js', '/assets/..%5ctajne.js', '/node_modules/test.js', '/@vite/client']) {
    const r = await app.inject(url);
    expect(r.statusCode, url).toBe(404);
    expect(r.body).not.toContain('neveřejné');
    expect(r.headers['content-type']).toContain('application/json');
  }
  expect((await app.inject({ method: 'POST', url: '/' })).statusCode).toBe(404);
});

it('nečte soubory přes přesměrovanou složku sestavení', async () => {
  const venku = path.join(test.slozka, 'mimo');
  await mkdir(venku);
  await writeFile(path.join(venku, 'index.html'), 'neveřejné');
  await symlink(venku, dist(''), 'junction');
  const r = await app.inject('/');
  expect(r.statusCode).toBe(404);
  expect(r.body).not.toContain('neveřejné');
});

it('stejná ochrana hostitele platí pro oba vstupy i jejich soubory', async () => {
  await sestavit();
  await writeFile(dist('assets/main.js'), 'modul');
  const host = 'centrum.nemocnice.example';
  const origin = 'https://' + host;
  vi.stubEnv('HUGO_MOBIL_ORIGIN', origin);
  expect((await app.inject({ url: '/', headers: { host } })).statusCode).toBe(403);
  vi.stubEnv('HUGO_MOBIL', '1');
  for (const url of ['/', '/mobile-v2/web/', '/assets/main.js']) {
    expect((await app.inject({ url, headers: { host, origin } })).statusCode).toBe(200);
    expect((await app.inject({ url, headers: { host, origin: 'http://' + host } })).statusCode).toBe(403);
    expect((await app.inject({ url, headers: { host: 'cizi.example', 'x-forwarded-host': host } })).statusCode).toBe(403);
    expect((await app.inject({ url, remoteAddress: '192.0.2.1', headers: { host, origin } })).statusCode).toBe(403);
  }
});
