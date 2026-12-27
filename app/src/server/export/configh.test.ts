import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { Device, Settings } from '../../shared/schema.js';
import { appendHistory } from '../history.js';
import { NASTAVENI_VZOR } from '../paths.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { exportRoutes } from '../routes/export.js';
import { YamlStorage } from '../storage/index.js';
import { firmwareSecrets, generateConfigH, sketchOverrides } from './configh.js';

const testEnv = vi.hoisted(() => ({ FIRMWARE_DIR: '', ANTHROPIC_API_KEY: 'test-only-placeholder' }));
vi.mock('../secrets.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../secrets.js')>(),
  readSecrets: () => testEnv,
}));
vi.mock('../history.js', () => ({ appendHistory: vi.fn() }));

const reference = readFileSync(new URL('../../../firmware-ref/config.h.reference', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const settings = Settings.parse(YAML.parse(readFileSync(NASTAVENI_VZOR, 'utf8')));
const PROTOTYP = new URL('./hugo-01.fixture.yaml', import.meta.url);
const raw = YAML.parse(readFileSync(PROTOTYP, 'utf8')).zarizeni[0];
const device = Device.parse({ ...settings.vychozi, ...raw });
// Referenční prototyp má vlastní SSID, ukázkové profily Centra se mohou měnit.
settings.wifi_profily.find((p) => p.nazev === device.wifi_profil)!.ssid =
  reference.match(/^#define WIFI_SSID\s+"([^"]+)"$/m)![1];
const placeholderSecrets = {
  WIFI_PASS_DOMOV: '__WIFI_PASS__',
  ANTHROPIC_API_KEY: '__ANTHROPIC_API_KEY__',
  SONIOX_API_KEY: '__SONIOX_API_KEY__',
  ELEVENLABS_API_KEY: '__ELEVENLABS_API_KEY__',
};

describe('export config.h', () => {
  it('bez jednoznačného profilu nečte ani nemaskuje žádné heslo Wi-Fi', () => {
    const cteni: string[] = [];
    const env = new Proxy({ WIFI_PASS_PROFIL: 'test-offline', WIFI_PASS_DOMOV: 'test-network' }, {
      get(target, key, receiver) {
        if (typeof key === 'string' && key.startsWith('WIFI_PASS_')) cteni.push(key);
        return Reflect.get(target, key, receiver);
      },
    });
    const domov = { nazev: 'Domov', ssid: '  Testovací síť  ' };
    vi.stubEnv('NODE_ENV', 'production');
    try {
      for (const [wifi_profil, wifi_profily] of [
        ['', [domov]], ['Domov', []], ['Domov', [{ ...domov, ssid: '   ' }]],
        ['Domov', [domov, domov]], ['Domov', [domov, { ...domov, nazev: 'Dómov' }]],
      ] as const) {
        const d = { ...device, wifi_profil };
        const s = { ...settings, wifi_profily: [...wifi_profily] };
        const tajne = firmwareSecrets(d, s, env);
        expect(tajne).toMatchObject({ ssid: '', values: { WIFI_PASS: '' } });
        expect(tajne.missing.some((key) => key.startsWith('WIFI_PASS'))).toBe(false);
        for (const mask of [true, false]) {
          const text = generateConfigH(d, s, env, { mask });
          expect(text).toMatch(/^#define WIFI_SSID\s+""$/m);
          expect(text).toMatch(/^#define WIFI_PASS\s+""$/m);
          expect(text).not.toMatch(/test-offline|test-network/);
        }
      }
      expect(cteni).toEqual([]);
      const d = { ...device, wifi_profil: domov.nazev };
      const s = { ...settings, wifi_profily: [domov] };
      expect(firmwareSecrets(d, s, env)).toMatchObject({ ssid: domov.ssid, values: { WIFI_PASS: 'test-network' } });
      expect(cteni).toEqual(['WIFI_PASS_DOMOV']);
      expect(firmwareSecrets(d, s, {}).missing).toContain('WIFI_PASS_DOMOV');
    } finally { vi.unstubAllEnvs(); }
  });

  it('pro výchozí hugo-01 zachová přesný tvar referenčního firmware', () => {
    expect(generateConfigH(device, settings, placeholderSecrets, { mask: false })).toBe(reference);
  });

  it('u změny hlasitosti nahradí pouze hodnotu na jednom řádku', () => {
    const config = generateConfigH({ ...device, DEFAULT_VOLUME: 42 }, settings, placeholderSecrets, { mask: false });
    expect(config).toBe(reference.replace(/(#define DEFAULT_VOLUME\s+)75/, '$142'));
  });

  it('přidá pouze nenulové rozdíly od výchozích hodnot a používá literály C++', () => {
    const changed = { ...device, CHILD_NAME: 'Mína "Mí"\\', BARGE_FACTOR: 3, SONIOX_SENSITIVITY: -0.2 };
    const text = generateConfigH(changed, settings, placeholderSecrets, { mask: false });
    expect(sketchOverrides(changed)).toEqual(['BARGE_FACTOR', 'SONIOX_SENSITIVITY']);
    expect(text).toContain('"Mína \\"Mí\\"\\\\"');
    expect(text).toMatch(/^#define BARGE_FACTOR\s+3\.0f$/m);
    expect(text).toMatch(/^#define SONIOX_SENSITIVITY\s+-0\.2f$/m);
    expect(text).not.toContain('#define AUTO_START');
  });

  it('maskuje Wi-Fi, API klíče i token a přidává bránu jen při nastavené adrese', () => {
    const live = { ...settings, brana: { ...settings.brana, app_url: 'http://127.0.0.1:3001' } };
    const secrets = { ...placeholderSecrets, DEVICE_TOKEN: 'test-only-device-token' };
    const preview = generateConfigH(device, live, secrets, { mask: true });
    for (const value of Object.values(secrets)) expect(preview).not.toContain(value);
    expect(preview).toMatch(/^#define DEVICE_TOKEN\s+"•••••en"$/m);
    const download = generateConfigH(device, live, secrets, { mask: false });
    expect(download).toMatch(/^#define DEVICE_ID\s+"hugo-01"$/m);
    expect(download).toContain(secrets.DEVICE_TOKEN);
  });

  it('zachová přidané definice a nahradí stávající APP_URL bez duplikátu', () => {
    const live = { ...settings, brana: { ...settings.brana, app_url: 'http://192.168.1.50:3001' } };
    const addition = '#define EXTRA_SETTING "ponechat" // ruční doplnění';
    const token = '#define SENSOR_KEY "do-not-show" // původní: do-not-show';
    const password = '#define WIFI_PSK "another-test-password"';
    const template = [reference + addition, token, password, '#define APP_URL "http://old.example:3001" // brána', ''].join('\n');
    const text = generateConfigH(device, live, placeholderSecrets, { mask: false, template });
    expect(text).toContain(addition);
    expect(text).toContain(token);
    expect(text.match(/^#define APP_URL\b/gm)).toHaveLength(1);
    expect(text).toContain('#define APP_URL "http://192.168.1.50:3001" // brána');
    const preview = generateConfigH(device, live, placeholderSecrets, { mask: true, template });
    expect(preview).toContain(addition);
    expect(preview).not.toContain('do-not-show');
    expect(preview).not.toContain('another-test-password');
  });
});

it('stáhne skutečnou konfiguraci, uloží předchozí verzi a nahradí soubor', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'hugo-firmware-'));
  testEnv.FIRMWARE_DIR = folder;
  const app = Fastify();
  const ucty = testovaciUcty();
  const base = '/api/zarizeni/hugo-01';
  try {
    const devices = path.join(folder, 'zarizeni.yaml');
    const nastaveni = path.join(folder, 'nastaveni.yaml');
    writeFileSync(devices, readFileSync(PROTOTYP));
    writeFileSync(nastaveni, readFileSync(NASTAVENI_VZOR));
    const spravce = ucty.hlavicky('spravce');
    await app.register(exportRoutes, { store: new YamlStorage({ settings: nastaveni, devices }, () => {}) });
    const technik = (url: string) => app.inject({ method: 'GET', url, headers: spravce });
    const zapis = async () => app.inject({
      method: 'POST', url: base + '/zapsat-firmware', headers: spravce,
      payload: { revize_exportu: (await technik(base + '/export')).json().revize_exportu },
    });
    const target = path.join(folder, 'config.h');
    const previous = (reference + '#define EXTRA_SETTING 1 // nová položka\n').replace(/\n/g, '\r\n');
    writeFileSync(target, previous);

    const preview = await technik(base + '/export');
    const config = await technik(base + '/config');
    const inline = await technik(base + '/config.h');
    const download = await technik(base + '/config.h?stahnout=1&revize_exportu=' + preview.json().revize_exportu);
    expect(preview.statusCode).toBe(200);
    expect(preview.body).not.toContain(testEnv.ANTHROPIC_API_KEY);
    expect(config.body).not.toContain(testEnv.ANTHROPIC_API_KEY);
    expect(inline.body).not.toContain(testEnv.ANTHROPIC_API_KEY);
    expect(download.headers['content-disposition']).toBe('attachment; filename="config.h"');
    expect(download.body).toContain(testEnv.ANTHROPIC_API_KEY);
    expect(download.body).toContain('#define EXTRA_SETTING 1 // nová položka');

    const write = await zapis();
    expect(write.statusCode).toBe(200);
    const { zaloha } = write.json();
    expect(zaloha).toMatch(/config\.h\.bak-\d{8}-\d{6}$/);
    expect(readFileSync(zaloha, 'utf8')).toBe(previous);
    expect(readFileSync(target, 'utf8')).toBe(download.body);
    expect(JSON.stringify(vi.mocked(appendHistory).mock.calls)).not.toContain(testEnv.ANTHROPIC_API_KEY);

    testEnv.FIRMWARE_DIR = path.join(folder, 'neexistuje');
    const missing = await zapis();
    expect(missing.statusCode).toBe(404);
    expect(missing.json().chyba).toContain('Složka se sketchem nebyla nalezena.');
  } finally {
    await app.close();
    rmSync(path.dirname(ucty.soubor), { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  }
});
