import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { appendHistory } from '../history.js';
import { NASTAVENI_VZOR } from '../paths.js';
import { YamlStorage } from '../storage/index.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { exportRoutes } from './export.js';

const env = vi.hoisted(() => ({
  FIRMWARE_DIR: '', HUGO_AI_ALLOWED: '',
  ANTHROPIC_API_KEY: 'synthetic-llm', ELEVENLABS_API_KEY: 'synthetic-voice', SONIOX_API_KEY: 'synthetic-stt',
  WIFI_PASS_DOMOV: 'synthetic-"wifi"\\', DEVICE_TOKEN: 'synthetic-device-token',
}));
vi.mock('../secrets.js', async (original) => ({
  ...await original<typeof import('../secrets.js')>(), readSecrets: () => env,
}));
vi.mock('../history.js', () => ({ appendHistory: vi.fn() }));
const base = '/api/zarizeni/hugo-01/';
const cloud = [env.ANTHROPIC_API_KEY, env.ELEVENLABS_API_KEY, env.SONIOX_API_KEY];
const profile = { CHILD_NAME: 'TEST-DITE', CHILD_AGE: '13' };
const old = [
  '// TEST-STARE, věk 16', '#define CHILD_NAME "TEST-STARE" // TEST-DITE', '#define CHILD_AGE "16"',
  '#define CHILD_NAME \\', '"TEST-DITE"', '#define SENSOR_KEY "old-credential"', '/* TEST-DITE */', '',
].join('\r\n');

async function setup() {
  const folder = mkdtempSync(path.join(tmpdir(), 'hugo-export-'));
  env.FIRMWARE_DIR = folder;
  env.HUGO_AI_ALLOWED = '';
  const devices = path.join(folder, 'zarizeni.yaml');
  const settings = path.join(folder, 'nastaveni.yaml');
  const data = YAML.parse(readFileSync(new URL('../export/hugo-01.fixture.yaml', import.meta.url), 'utf8'));
  Object.assign(data.zarizeni[0], profile, { nazev: profile.CHILD_NAME, DEFAULT_VOLUME: 42, MAX_NUDGES: 3 });
  writeFileSync(devices, YAML.stringify(data));
  const config = YAML.parse(readFileSync(NASTAVENI_VZOR, 'utf8'));
  config.brana.app_url = 'http://192.0.2.1:3001';
  writeFileSync(settings, YAML.stringify(config));
  const store = new YamlStorage({ devices, settings }, () => {});
  const app = Fastify();
  const accounts = testovaciUcty();
  const admin = accounts.hlavicky();
  await app.register(exportRoutes, { store });
  const call = (route: string, headers: Record<string, string> = admin) => app.inject({
    method: route === 'zapsat-firmware' ? 'POST' : 'GET', url: base + route, headers, remoteAddress: '127.0.0.1',
  });
  return { app, store, accounts, call, folder, target: path.join(folder, 'config.h') };
}

function checkHeader(text: string) {
  expect(text).not.toMatch(/TEST-DITE|TEST-STARE|old-credential|"13"|"16"/);
  for (const key of Object.keys(profile)) {
    expect(text.match(new RegExp('^#define ' + key + '\\b.*$', 'gm'))).toEqual([expect.stringMatching(/^[^"]+""$/)]);
  }
  expect(text).toMatch(/^#define DEFAULT_VOLUME\s+42$/m);
  expect(text).toMatch(/^#define MAX_NUDGES\s+3$/m);
  expect(text).toMatch(/^#define DEVICE_ID\s+"hugo-01"$/m);
}

describe('produkční export firmwaru', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.clearAllMocks();
    s = await setup();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await s.app.close();
    for (const dir of [s.folder, path.dirname(s.accounts.soubor)]) rmSync(dir, { recursive: true, force: true });
  });

  it('nevezme profil ani komentáře staré šablony do JSON, náhledu či staženého souboru', async () => {
    writeFileSync(s.target, old);
    const config = await s.call('config');
    const preview = await s.call('export');
    const inline = await s.call('config.h');
    const download = await s.call('config.h?stahnout=1');
    for (const response of [config, preview, inline, download]) {
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).not.toContain(profile.CHILD_NAME);
      for (const secret of cloud) expect(response.body).not.toContain(secret);
    }
    expect(config.json()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', DEFAULT_VOLUME: 42 });
    expect(config.json()).not.toHaveProperty('nazev');
    expect(preview.json().nahled).toBe(inline.body);
    expect(preview.json().chybejiciTajne).toContain('SONIOX_API_KEY');
    expect(inline.headers['content-disposition']).toBeUndefined();
    expect(inline.body).not.toMatch(/synthetic-|wifi/);
    expect(download.headers['content-disposition']).toBe('attachment; filename="config.h"');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.body).toContain(env.DEVICE_TOKEN);
    expect(download.body).toContain('synthetic-\\"wifi\\"\\\\');
    expect(download.body).toContain('\r\n');
    for (const header of [inline.body, download.body]) checkHeader(header);
    expect(s.store.requireDevice('hugo-01')).toMatchObject(profile);
    expect(JSON.stringify(s.accounts.zaznamy)).not.toContain(profile.CHILD_NAME);
  });

  it('pouze po povolení vloží klíče služeb, zapisuje bez dítěte a zálohuje přesně', async () => {
    env.HUGO_AI_ALLOWED = '1';
    const preview = (await s.call('export')).json();
    expect(preview.chybejiciTajne).toEqual([]);
    const download = (await s.call('config.h?stahnout=1')).body;
    for (const secret of cloud) {
      expect(preview.nahled).not.toContain(secret);
      expect(download).toContain(secret);
    }
    const first = await s.call('zapsat-firmware');
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.json().zaloha).toBeNull();
    expect(readFileSync(s.target, 'utf8')).toBe(download);
    checkHeader(download);
    env.HUGO_AI_ALLOWED = '';
    const next = await s.call('zapsat-firmware');
    expect(next.statusCode).toBe(200);
    expect(readFileSync(next.json().zaloha, 'utf8')).toBe(download);
    const current = readFileSync(s.target, 'utf8');
    checkHeader(current);
    for (const secret of cloud) expect(current).not.toContain(secret);
    if (process.platform !== 'win32') {
      for (const file of [s.target, next.json().zaloha]) expect(statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(JSON.stringify([s.accounts.zaznamy, vi.mocked(appendHistory).mock.calls])).not.toMatch(/TEST-DITE|synthetic-/);
  });

  it('nevyrobí zálohu neověřené předlohy ani ji nepřepíše', async () => {
    for (const text of [old, '#define CHILD_AGE "13"', '#define CHILD_NAME "" // TEST-DITE', '/* TEST-DITE */']) {
      writeFileSync(s.target, text);
      const write = await s.call('zapsat-firmware');
      expect(write.statusCode).toBe(409);
      expect(write.json().chyba).toContain('chráněného úložiště');
      expect(write.body).not.toContain(profile.CHILD_NAME);
      expect(readFileSync(s.target, 'utf8')).toBe(text);
    }
    expect(readdirSync(s.folder).filter((file) => file.startsWith('config.h.'))).toEqual([]);
    expect(appendHistory).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === 'win32')('nečte ani nenahradí symbolický odkaz', async () => {
    symlinkSync('zarizeni.yaml', s.target);
    for (const route of ['export', 'config.h?stahnout=1', 'zapsat-firmware']) {
      expect((await s.call(route)).statusCode).toBe(409);
    }
  });

  it('odmítne i zamčeného správce a požadavky z jiné stránky', async () => {
    const locked = s.accounts.sluzba.relace.vytvorit(s.accounts.uzivatel().id);
    s.accounts.sluzba.relace.zamknout(locked.relace);
    const admin = s.accounts.hlavicky();
    const nurse = s.accounts.hlavicky('sestra');
    const cookie = admin.cookie.split('=')[0] + '=' + locked.token;
    for (const route of ['config', 'export', 'config.h', 'config.h?stahnout=1', 'zapsat-firmware']) {
      expect((await s.call(route, {})).statusCode).toBe(401);
      expect((await s.call(route, nurse)).statusCode).toBe(403);
      expect((await s.call(route, { cookie })).statusCode).toBe(423);
      expect((await s.call(route, { ...admin, origin: 'https://example.invalid' })).statusCode).toBe(403);
    }
    expect(readdirSync(s.folder)).not.toContain('config.h');
  });
});
