import { appendFileSync, linkSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { NahledyExportu } from '../export/nahled.js';
import { appendHistory } from '../history.js';
import { NASTAVENI_VZOR } from '../paths.js';
import { YamlStorage } from '../storage/index.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { exportRoutes } from './export.js';

const env = vi.hoisted(() => ({
  FIRMWARE_DIR: '', HUGO_AI_ALLOWED: '',
  ANTHROPIC_API_KEY: 'synthetic-llm', ELEVENLABS_API_KEY: 'synthetic-voice', SONIOX_API_KEY: 'synthetic-stt',
  WIFI_PASS_DOMOV: 'synthetic-"wifi"\\', WIFI_PASS_PROFIL: 'synthetic-offline',
  WIFI_PASS_ODBER: 'synthetic-second', DEVICE_TOKEN: 'synthetic-device-token',
}));
const cteniTajnych = vi.hoisted(() => vi.fn());
vi.mock('../secrets.js', async (original) => ({
  ...await original<typeof import('../secrets.js')>(), readSecrets: () => { cteniTajnych(); return env; },
}));
vi.mock('../history.js', async (original) => ({
  ...await original<typeof import('../history.js')>(), appendHistory: vi.fn(),
}));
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
  const accounts = testovaciUcty({ now: () => 1_000 });
  const user = accounts.uzivatel();
  const admin = accounts.relaceZa(user);
  await app.register(exportRoutes, { store });
  const call = (route: string, headers: Record<string, string> = admin) => app.inject({
    method: route === 'zapsat-firmware' ? 'POST' : 'GET', url: base + route, headers, remoteAddress: '127.0.0.1',
  });
  const revision = async () => {
    const preview = await call('export');
    expect(preview.statusCode).toBe(200);
    const rev = preview.json().revize_exportu;
    expect(rev).toMatch(/^[a-f0-9-]{36}$/);
    return rev as string;
  };
  const download = (rev: string, headers = admin) => call('config.h?stahnout=1&revize_exportu=' + rev, headers);
  const write = (rev: unknown, headers = admin) => app.inject({
    method: 'POST', url: base + 'zapsat-firmware', headers, remoteAddress: '127.0.0.1', payload: { revize_exportu: rev },
  });
  return { app, store, accounts, user, admin, call, revision, download, write, devices, settings, folder, target: path.join(folder, 'config.h') };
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
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await s.app.close();
    for (const dir of [s.folder, path.dirname(s.accounts.soubor)]) rmSync(dir, { recursive: true, force: true });
  });

  function rejected(response: Awaited<ReturnType<typeof s.call>>) {
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ chyba: 'Náhled už neplatí. Načtěte ho znovu a zkontrolujte nastavení.' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-disposition']).toBeUndefined();
    expect(response.headers['x-hugo-obnovit-ucet']).toBeUndefined();
  }

  function noExport() {
    expect(appendHistory).not.toHaveBeenCalled();
    expect(s.accounts.zaznamy.filter((entry) => entry.akce === 'nastaveni_zmeneno')).toEqual([]);
    expect(readdirSync(s.folder).filter((file) => file.startsWith('config.h.'))).toEqual([]);
  }

  it('bez vybrané sítě povolí správci náhled, stažení a zápis s prázdnými údaji Wi-Fi', async () => {
    s.store.patch('hugo-01', { wifi_profil: '' });
    vi.mocked(appendHistory).mockClear();
    const nahled = await s.call('export');
    expect(nahled.statusCode).toBe(200);
    const { cil, chybejiciTajne, revize_exportu } = nahled.json();
    expect(cil).toEqual({ id: 'hugo-01', wifi_profil: '', ssid: '' });
    expect(chybejiciTajne).toEqual(['ANTHROPIC_API_KEY', 'SONIOX_API_KEY', 'ELEVENLABS_API_KEY']);
    const soubor = await s.download(revize_exportu);
    expect(soubor.statusCode).toBe(200);
    expect((await s.write(await s.revision())).statusCode).toBe(200);
    expect(appendHistory).toHaveBeenCalledTimes(1);
    for (const text of [nahled.json().nahled, (await s.call('config.h')).body, soubor.body, readFileSync(s.target, 'utf8')]) {
      expect(text).toMatch(/^#define WIFI_SSID\s+""$/m);
      expect(text).toMatch(/^#define WIFI_PASS\s+""$/m);
      expect(text).not.toContain(env.WIFI_PASS_PROFIL);
    }
  });

  it.each([
    { popis: 'odstraněný', profily: [] },
    { popis: 'prázdná síť', profily: [{ nazev: 'Domov', ssid: '   ' }] },
    { popis: 'duplicitní název', profily: [{ nazev: 'Domov', ssid: 'Test A' }, { nazev: 'Domov', ssid: 'Test B' }] },
    { popis: 'shodný klíč', profily: [{ nazev: 'Domov', ssid: 'Test A' }, { nazev: 'Dómov', ssid: 'Test B' }] },
  ])('po změně profilu na disku zastaví každý export před čtením hesel – $popis', async ({ profily }) => {
    const stahnout = await s.revision();
    const zapsat = await s.revision();
    const vydat = vi.spyOn(NahledyExportu.prototype, 'vydat');
    cteniTajnych.mockClear();
    const puvodni = readFileSync(s.settings, 'utf8');
    const nastaveni = YAML.parse(puvodni);
    nastaveni.wifi_profily = profily;
    writeFileSync(s.settings, YAML.stringify(nastaveni));
    // Samostatný náhled musí sám načíst změnu, aniž by mu pomohl předchozí požadavek.
    for (const cesta of ['config.h', 'export']) {
      const r = await s.call(cesta);
      expect(r.statusCode).toBe(409);
      expect(r.json()).toEqual({ chyba: 'Zkontrolujte profil Wi-Fi v Nastavení. Vyberte jednoznačný profil s názvem sítě nebo provoz bez Wi-Fi.' });
      expect(r.headers['content-disposition']).toBeUndefined();
      expect(r.headers['cache-control']).toBe('no-store');
    }
    rejected(await s.download(stahnout));
    rejected(await s.write(zapsat));
    expect(vydat).not.toHaveBeenCalled();
    expect(cteniTajnych).not.toHaveBeenCalled();
    writeFileSync(s.settings, puvodni);
    rejected(await s.download(stahnout));
    rejected(await s.write(zapsat));
    expect(readdirSync(s.folder)).not.toContain('config.h');
    noExport();
  });

  it('po poškození profilu na disku nepoužije poslední čitelné nastavení', async () => {
    const stahnout = await s.revision();
    const zapsat = await s.revision();
    const nastaveni = YAML.parse(readFileSync(s.settings, 'utf8'));
    nastaveni.wifi_profily = [{ nazev: 'Domov', ssid: null }];
    writeFileSync(s.settings, YAML.stringify(nastaveni));
    cteniTajnych.mockClear();
    rejected(await s.download(stahnout));
    rejected(await s.write(zapsat));
    rejected(await s.call('config.h'));
    rejected(await s.call('export'));
    expect(cteniTajnych).not.toHaveBeenCalled();
    expect(readdirSync(s.folder)).not.toContain('config.h');
    noExport();
  });

  it('potvrdí jen uložený cíl a zachová i krajní mezery SSID po změně platného profilu', async () => {
    const stary = await s.revision();
    const ssid = '  Testovací síť  ';
    const nastaveni = YAML.parse(readFileSync(s.settings, 'utf8'));
    nastaveni.wifi_profily = [{ nazev: 'Odběr', ssid }];
    writeFileSync(s.settings, YAML.stringify(nastaveni));
    const data = YAML.parse(readFileSync(s.devices, 'utf8'));
    data.zarizeni[0].wifi_profil = 'Odběr';
    writeFileSync(s.devices, YAML.stringify(data));
    const nahled = await s.call('export');
    expect(nahled.statusCode).toBe(200);
    expect(nahled.json().cil).toEqual({ id: 'hugo-01', wifi_profil: 'Odběr', ssid });
    expect(nahled.body).not.toContain(env.WIFI_PASS_ODBER);
    expect(nahled.body).not.toContain(profile.CHILD_NAME);
    rejected(await s.download(stary));
    const r = await s.download(nahled.json().revize_exportu);
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatch(/^#define WIFI_SSID\s+"  Testovací síť  "$/m);
    expect(r.body).toMatch(/^#define WIFI_PASS\s+"synthetic-second"$/m);
    expect(r.body).not.toContain('synthetic-\\"wifi');
    expect(r.body).not.toContain(env.WIFI_PASS_PROFIL);
  });

  it('bez jedné platné revize nevydá přílohu ani nezapíše soubor', async () => {
    rejected(await s.call('config.h?stahnout=1'));
    rejected(await s.call('zapsat-firmware'));
    rejected(await s.download('neplatna'));
    const rev = await s.revision();
    rejected(await s.download(rev + '&revize_exportu=' + rev));
    for (const invalid of [null, 1, '', [rev], { rev }]) rejected(await s.write(invalid));
    expect(readdirSync(s.folder)).not.toContain('config.h');
    noExport();
  });

  it('HEAD nespotřebuje náhled ani nezaznamená stažení, GET a POST sdílejí jeden pokus', async () => {
    const rev = await s.revision();
    const url = base + 'config.h?stahnout=1&revize_exportu=' + rev;
    const head = await s.app.inject({ method: 'HEAD', url, headers: s.admin, remoteAddress: '127.0.0.1' });
    expect(head.statusCode).toBe(405);
    expect(head.headers['content-disposition']).toBeUndefined();
    noExport();
    expect((await s.download(rev)).statusCode).toBe(200);
    rejected(await s.download(rev));
    rejected(await s.write(rev));
    expect(readdirSync(s.folder)).not.toContain('config.h');
    expect(s.accounts.zaznamy).toHaveLength(1);
    expect(JSON.stringify(s.accounts.zaznamy)).not.toContain(rev);
    const next = await s.revision();
    expect((await s.write(next)).statusCode).toBe(200);
    rejected(await s.download(next));
    rejected(await s.write(next));
    expect(appendHistory).toHaveBeenCalledTimes(1);
    expect(s.accounts.zaznamy).toHaveLength(2);
  });

  it('bez povinného záznamu nevydá soubor a pokus nejde opakovat', async () => {
    const rev = await s.revision();
    vi.spyOn(s.accounts.sluzba, 'zaznamPovinny').mockImplementationOnce(() => { throw new Error(env.DEVICE_TOKEN); });
    const result = await s.download(rev);
    expect(result.statusCode).toBe(500);
    expect(result.headers['content-disposition']).toBeUndefined();
    expect(result.body).not.toContain(env.DEVICE_TOKEN);
    rejected(await s.download(rev));
    noExport();
  });

  it('drží se původního správce, odemčení, pohledu a zařízení', async () => {
    const rev = await s.revision();
    rejected(await s.download(rev, s.accounts.hlavicky()));
    rejected(await s.download(rev));
    rejected(await s.write(await s.revision(), s.accounts.relaceZa(s.user)));
    const other = '/api/zarizeni/hugo-99/config.h?stahnout=1&revize_exportu=' + await s.revision();
    rejected(await s.app.inject({ method: 'GET', url: other, headers: s.admin, remoteAddress: '127.0.0.1' }));
    const sessions = s.accounts.sluzba.relace;
    const session = sessions.najit(s.admin.cookie.split('=')[1])!;
    const beforeLock = await s.revision();
    sessions.zamknout(session);
    expect((await s.download(beforeLock)).statusCode).toBe(423);
    sessions.odemknout(session);
    rejected(await s.download(beforeLock));
    const beforeChange = await s.revision();
    sessions.obnovitUzivatele(s.user.id);
    rejected(await s.write(beforeChange));
    expect(readdirSync(s.folder)).not.toContain('config.h');
    noExport();
  });

  it('přesně po pěti minutách odmítne náhled, i pokud je správce stále aktivní', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    const rev = await s.revision();
    clock.mockReturnValue(10_000 + 5 * 60_000);
    rejected(await s.write(rev));
    noExport();
  });

  it('ponechá nejvýše 256 výběrů a odstraní nejstarší', async () => {
    const first = await s.revision();
    const second = await s.revision();
    for (let i = 0; i < 255; i++) await s.revision();
    rejected(await s.download(first));
    noExport();
    expect((await s.download(second)).statusCode).toBe(200);
  });

  it('porovná uložené vstupy i před reakcí hlídače YAML, odmítne také nečitelnou změnu', async () => {
    const before = await s.revision();
    const data = YAML.parse(readFileSync(s.devices, 'utf8'));
    data.zarizeni[0].DEFAULT_VOLUME = 47;
    writeFileSync(s.devices, YAML.stringify(data));
    rejected(await s.download(before));
    const current = await s.revision();
    writeFileSync(s.settings, 'brana: [');
    rejected(await s.write(current));
    expect(readdirSync(s.folder)).not.toContain('config.h');
    noExport();
  });

  it('změna klíče, povolení služeb nebo přesměrování složky zruší výběr', async () => {
    const before = (await s.call('export')).json();
    const token = env.DEVICE_TOKEN;
    try {
      env.DEVICE_TOKEN = 'synthetic-rotated-token';
      expect((await s.call('export')).json().nahled).toBe(before.nahled);
      rejected(await s.download(before.revize_exportu));
    } finally { env.DEVICE_TOKEN = token; }
    const next = await s.revision();
    env.HUGO_AI_ALLOWED = '1';
    rejected(await s.write(next));
    const target = await s.revision();
    env.FIRMWARE_DIR = path.join(s.folder, 'jina');
    rejected(await s.write(target));
    expect(readdirSync(s.folder)).not.toContain('config.h');
    noExport();
  });

  it('kontroluje i původní bajty config.h při stejném maskovaném náhledu', async () => {
    const empty = await s.revision();
    writeFileSync(s.target, '// verze A\n');
    rejected(await s.download(empty));
    const before = await s.call('export');
    writeFileSync(s.target, '// verze B\n');
    expect((await s.call('export')).json().nahled).toBe(before.json().nahled);
    rejected(await s.write(before.json().revize_exportu));
    expect(readFileSync(s.target, 'utf8')).toBe('// verze B\n');
    noExport();
  });

  it('nevezme profil ani komentáře staré šablony do JSON, náhledu či staženého souboru', async () => {
    writeFileSync(s.target, old);
    const config = await s.call('config');
    const preview = await s.call('export');
    const inline = await s.call('config.h');
    const download = await s.download(preview.json().revize_exportu);
    for (const response of [config, preview, inline, download]) {
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).not.toContain(profile.CHILD_NAME);
      for (const secret of cloud) expect(response.body).not.toContain(secret);
    }
    expect(config.json()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', DEFAULT_VOLUME: 42 });
    expect(config.json()).not.toHaveProperty('nazev');
    expect(Object.keys(preview.json()).sort()).toEqual([
      'chybejiciTajne', 'cil', 'cilExistuje', 'cilovaCesta', 'nahled', 'prepsanaPole', 'revize_exportu', 'sluzbyPovoleny',
    ]);
    expect(preview.body).not.toContain(env.DEVICE_TOKEN);
    expect(preview.json().nahled).toBe(inline.body);
    expect(preview.json().sluzbyPovoleny).toBe(false);
    expect(preview.json().chybejiciTajne).toEqual(['ANTHROPIC_API_KEY', 'SONIOX_API_KEY', 'ELEVENLABS_API_KEY']);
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
    expect(preview.sluzbyPovoleny).toBe(true);
    expect(preview.chybejiciTajne).toEqual([]);
    const download = (await s.download(preview.revize_exportu)).body;
    for (const secret of cloud) {
      expect(preview.nahled).not.toContain(secret);
      expect(download).toContain(secret);
    }
    const first = await s.write(await s.revision());
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.json().zaloha).toBeNull();
    expect(readFileSync(s.target, 'utf8')).toBe(download);
    checkHeader(download);
    env.HUGO_AI_ALLOWED = '';
    const next = await s.write(await s.revision());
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

  it('mimo produkci dovolí klíče služeb i bez produkčního přepínače', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const preview = await s.call('export');
    expect(preview.json()).toMatchObject({ sluzbyPovoleny: true, chybejiciTajne: [] });
    for (const secret of cloud) expect(preview.body).not.toContain(secret);
  });

  async function refusedFile(reason: string, downloadRev: string, writeRev: string) {
    for (const route of ['export', 'config.h']) {
      const result = await s.call(route);
      expect(result.statusCode).toBe(409);
      expect(result.json().chyba).toContain(reason);
      expect(result.headers['content-disposition']).toBeUndefined();
      expect(result.body).not.toContain(env.DEVICE_TOKEN);
    }
    rejected(await s.download(downloadRev));
    rejected(await s.write(writeRev));
    noExport();
  }

  it('přijme přesně 1 MiB a odmítne větší soubor i po předchozím náhledu', async () => {
    const limit = 1024 * 1024;
    writeFileSync(s.target, Buffer.alloc(limit, 65));
    const download = await s.revision();
    const write = await s.revision();
    appendFileSync(s.target, 'B');
    await refusedFile('přesahuje 1 MiB', download, write);
    expect(statSync(s.target).size).toBe(limit + 1);
  });

  it('odmítne i příliš velký výsledný config.h před vydáním náhledu', async () => {
    const token = env.DEVICE_TOKEN;
    try {
      env.DEVICE_TOKEN = 'x'.repeat(1024 * 1024);
      const preview = await s.call('export');
      expect(preview.statusCode).toBe(409);
      expect(preview.json().chyba).toContain('Výsledný soubor config.h přesahuje 1 MiB');
    } finally { env.DEVICE_TOKEN = token; }
    expect(readdirSync(s.folder)).not.toContain('config.h');
    noExport();
  });

  it('odmítne soubor s dalším pevným odkazem i při totožném obsahu', async () => {
    const other = path.join(s.folder, 'druhy.h');
    writeFileSync(s.target, old);
    const download = await s.revision();
    const write = await s.revision();
    linkSync(s.target, other);
    await refusedFile('více pevných odkazů', download, write);
    expect(readFileSync(s.target, 'utf8')).toBe(old);
    expect(readFileSync(other, 'utf8')).toBe(old);
    expect(statSync(s.target).nlink).toBe(2);
  });

  it('nevyrobí zálohu neověřené předlohy ani ji nepřepíše', async () => {
    for (const text of [old, '#define CHILD_AGE "13"', '#define CHILD_NAME "" // TEST-DITE', '/* TEST-DITE */']) {
      writeFileSync(s.target, text);
      const write = await s.write(await s.revision());
      expect(write.statusCode).toBe(409);
      expect(write.json().chyba).toContain('chráněného úložiště');
      expect(write.body).not.toContain(profile.CHILD_NAME);
      expect(readFileSync(s.target, 'utf8')).toBe(text);
    }
    expect(readdirSync(s.folder).filter((file) => file.startsWith('config.h.'))).toEqual([]);
    expect(appendHistory).not.toHaveBeenCalled();
  });

  it('nečte ani nenahradí symbolický odkaz vytvořený po náhledu', async ({ skip }) => {
    const download = await s.revision();
    const write = await s.revision();
    const obsah = readFileSync(s.devices);
    try { symlinkSync(s.devices, s.target, 'file'); } catch (e) {
      if (process.platform === 'win32' && (e as NodeJS.ErrnoException).code === 'EPERM') return skip();
      throw e;
    }
    await refusedFile('bez symbolického odkazu', download, write);
    expect(readFileSync(s.devices)).toEqual(obsah);
  });

  it('stejná cesta k jiné složce po náhledu neumožní stažení ani zápis', async () => {
    const cil = mkdtempSync(path.join(s.folder, 'arduino-'));
    const puvodni = path.join(s.folder, 'puvodni');
    const nova = mkdtempSync(path.join(s.folder, 'jina-'));
    env.FIRMWARE_DIR = cil;
    const download = await s.revision();
    const write = await s.revision();
    // Text cesty a neexistující config.h se nezměnily. Změnil se pouze cíl odkazu.
    renameSync(cil, puvodni);
    symlinkSync(nova, cil, 'junction');
    rejected(await s.download(download));
    rejected(await s.write(write));
    expect(readdirSync(puvodni)).toEqual([]);
    expect(readdirSync(nova)).toEqual([]);
    noExport();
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
