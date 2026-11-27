import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoOverlay } from '../demo.js';
import { appendHistory, readHistory } from '../history.js';
import { NASTAVENI_YAML } from '../paths.js';
import { describeSecret, readSecrets, writeSecret } from '../secrets.js';
import { YamlStorage } from './index.js';

const seed = `# Ručně psaný soubor
zarizeni:
  # První medvídek
  - id: hugo-01
    nazev: Bruno
    oddeleni: Odběry
    umisteni: ""
    poznamka: ""
    stav: online
    aktivita: klid
    baterie: 70
    firmware_verze: "1.0"
    posledni_aktivita: ""
    wifi_profil: ""
    pamet: []
    DEFAULT_VOLUME: 75 # Zachovat komentář i pořadí
    dalsi_nezname_pole: zachovat
`;

describe('YAML úložiště', () => {
  let folder: string;
  let devices: string;
  let history: string;
  let storage: YamlStorage;

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'hugo-test-'));
    const settings = path.join(folder, 'nastaveni.yaml');
    devices = path.join(folder, 'zarizeni.yaml');
    history = path.join(folder, 'historie.log');
    writeFileSync(settings, readFileSync(NASTAVENI_YAML));
    writeFileSync(devices, seed);
    storage = new YamlStorage({ settings, devices }, (changes) => appendHistory(changes, history));
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('zachová komentáře, pořadí, neznámá pole a zapíše jen změněné pole', () => {
    expect(storage.getDevice('hugo-01')?.VOICE_SPEED).toBe(0.95);
    storage.patch('hugo-01', { DEFAULT_VOLUME: 80, baterie: 70 });
    expect(readFileSync(devices, 'utf8')).toBe(seed.replace('DEFAULT_VOLUME: 75', 'DEFAULT_VOLUME: 80'));
    expect(readHistory('hugo-01', history)).toEqual([
      expect.objectContaining({ pole: 'DEFAULT_VOLUME', stara: '75', nova: '80' }),
    ]);
  });

  it('zachová poslední platná data a neplatný soubor nelze přepsat', () => {
    expect(storage.getDevice('hugo-01')?.DEFAULT_VOLUME).toBe(75);
    const invalid = seed.replace('DEFAULT_VOLUME: 75', 'DEFAULT_VOLUME: 101');
    writeFileSync(devices, invalid);
    storage.reload();
    expect(storage.getSnapshot().chybySouboru).toEqual([
      expect.objectContaining({ soubor: 'zarizeni.yaml', radek: 16, zprava: 'Řádek 16: DEFAULT_VOLUME: Nejvýše 100' }),
    ]);
    expect(storage.getDevice('hugo-01')?.DEFAULT_VOLUME).toBe(75);
    expect(() => storage.patch('hugo-01', { DEFAULT_VOLUME: 20 })).toThrow('Řádek 16');
    expect(readFileSync(devices, 'utf8')).toBe(invalid);
  });

  it('po ručním uložení upozorní odběratele a načte změnu', async () => {
    const stop = storage.start();
    try {
      const changed = vi.fn();
      storage.onChange(changed);
      writeFileSync(devices, seed.replace('DEFAULT_VOLUME: 75', 'DEFAULT_VOLUME: 60'));
      await vi.waitFor(() => expect(storage.getDevice('hugo-01')?.DEFAULT_VOLUME).toBe(60), { timeout: 1500 });
      expect(changed).toHaveBeenCalledTimes(1);
    } finally {
      await stop();
    }
  });

  it('doplňuje nové zařízení a kopie nepřebírá údaje o dítěti', () => {
    const added = storage.add({ nazev: 'Kája' });
    expect(added).toMatchObject({ id: 'hugo-02', nazev: 'Kája', stav: 'offline' });
    storage.patch(added.id, { CHILD_NAME: 'Jméno dítěte', CHILD_AGE: '8', pamet: ['Soukromá poznámka'] });
    const duplicate = storage.add({ zdroj: added.id });
    expect(duplicate).toMatchObject({ id: 'hugo-03', CHILD_NAME: '', CHILD_AGE: '', pamet: [] });
    expect(readFileSync(history, 'utf8')).not.toMatch(/Jméno dítěte|Soukromá poznámka/);
    storage.remove(added.id);
    expect(storage.getDevice(added.id)).toBeUndefined();
  });

  it('mění demo hodnoty pouze v přehledu', () => {
    const device = storage.getDevice('hugo-01')!;
    expect(demoOverlay([device], {}, 1, '2026-11-27T18:00:00Z')).not.toEqual([device]);
    expect(readFileSync(devices, 'utf8')).toBe(seed);
  });

  it('demo ponechá poruchu, offline a údržbu a nabíjí bez změny aktivity', () => {
    const device = storage.getDevice('hugo-01')!;
    for (const stav of ['chyba', 'offline', 'údržba'] as const) {
      const fixed = { ...device, stav };
      expect(demoOverlay([fixed], {}, 11, '2026-11-27T18:00:00Z')).toEqual([fixed]);
    }
    const charging = { ...device, stav: 'nabíjí' as const };
    expect(demoOverlay([charging], {}, 4, '2026-11-27T18:00:00Z')).toEqual([{ ...charging, baterie: 72 }]);
  });

  it('zachová jiné řádky .env a předá klientovi jen masku', () => {
    const file = path.join(folder, '.env');
    const secret = 'test-only-#with="quotes"';
    writeFileSync(file, 'OTHER="beze změny"\r\nexport ANTHROPIC_API_KEY=original # komentář\r\n');
    expect(writeSecret('ANTHROPIC_API_KEY', secret, file)).toBe(true);
    expect(readSecrets(file).ANTHROPIC_API_KEY).toBe(secret);
    expect(readFileSync(file, 'utf8')).toBe(`OTHER="beze změny"\r\nexport ANTHROPIC_API_KEY='${secret}' # komentář\r\n`);
    expect(JSON.stringify(describeSecret('ANTHROPIC_API_KEY', secret))).not.toContain(secret);
    appendHistory([{ zarizeni: 'nastaveni', pole: 'ANTHROPIC_API_KEY', stara: '***', nova: '***' }], history);
    expect(readFileSync(history, 'utf8')).not.toContain(secret);
  });

  it('u hesla Wi-Fi, tokenu a tématu zobrazí jen koncovku, PIN skryje celý', () => {
    for (const key of ['WIFI_PASS_DOMOV', 'DEVICE_TOKEN', 'NTFY_TOPIC']) {
      expect(describeSecret(key, 'sensitive-prefix-42').maska).toBe('•••••42');
      expect(describeSecret(key, 'x').maska).toBe('•••••');
    }
    expect(describeSecret('STAFF_PIN', '93742').maska).toBe('•••••');
  });
});
