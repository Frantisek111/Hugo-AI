import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { appendHistory, readHistory } from '../history.js';
import { NASTAVENI_VZOR, ZARIZENI_VZOR } from '../paths.js';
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
  let settingsFile: string;
  let devices: string;
  let history: string;
  let storage: YamlStorage;

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'hugo-test-'));
    settingsFile = path.join(folder, 'nastaveni.yaml');
    devices = path.join(folder, 'zarizeni.yaml');
    history = path.join(folder, 'historie.log');
    writeFileSync(settingsFile, readFileSync(NASTAVENI_VZOR));
    writeFileSync(devices, seed);
    storage = new YamlStorage({ settings: settingsFile, devices }, (changes) => appendHistory(changes, history));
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

  it('při čtení zachová stará neplatná ID, dovolí je beze změny a odmítne nová neplatná ID', () => {
    const neplatneZarizeni = seed.replace('    DEFAULT_VOLUME: 75', '    VOICE_ID: legacy-device-id\n    DEFAULT_VOLUME: 75');
    writeFileSync(devices, neplatneZarizeni);
    const legacySettings = YAML.parse(readFileSync(settingsFile, 'utf8')) as Record<string, any>;
    legacySettings.hlas_oddeleni = {
      Odběry: { voice_id: 'legacy-ward-id', rychlost: 1 },
      EKG: { voice_id: 'legacy-ekg-id', rychlost: 0.9 },
    };
    legacySettings.vychozi.VOICE_ID = 'legacy-global-id';
    writeFileSync(settingsFile, YAML.stringify(legacySettings));
    storage.reload();

    expect(storage.getDevice('hugo-01')?.VOICE_ID).toBe('legacy-device-id');
    expect(storage.getSettings().hlas_oddeleni['Odběry']?.voice_id).toBe('legacy-ward-id');
    expect(storage.getSettings().vychozi.VOICE_ID).toBe('legacy-global-id');
    expect(() => storage.patch('hugo-01', { VOICE_ID: 'different-invalid-id' })).toThrow('ID hlasu musí mít');
    expect(storage.patch('hugo-01', { VOICE_SPEED: 1, VOICE_ID: 'legacy-device-id' }).VOICE_ID).toBe('legacy-device-id');
    expect(() => storage.patch('hugo-01', { VOICE_ID: 'ValidVoiceId12345' })).not.toThrow();

    const staraOddeleni = storage.getSettings().hlas_oddeleni;
    expect(() => storage.patchSettings({
      hlas_oddeleni: { ...staraOddeleni, Odběry: { voice_id: 'different-invalid-id', rychlost: 1 } },
    })).toThrow('ID hlasu musí mít');
    expect(storage.patchSettings({
      hlas_oddeleni: { ...staraOddeleni, Odběry: { voice_id: 'ValidVoiceId12345', rychlost: 1 } },
    }).hlas_oddeleni.EKG?.voice_id).toBe('legacy-ekg-id');

    const stareVychozi = storage.getSettings().vychozi;
    expect(() => storage.patchSettings({ vychozi: { ...stareVychozi, VOICE_ID: 'different-invalid-id' } })).toThrow('ID hlasu musí mít');
    expect(storage.patchSettings({ vychozi: { ...stareVychozi, VOICE_SPEED: 1.05 } }).vychozi.VOICE_ID).toBe('legacy-global-id');
    expect(storage.patchSettings({ vychozi: { ...stareVychozi, VOICE_ID: 'ValidVoiceId12345' } }).vychozi.VOICE_ID).toBe('ValidVoiceId12345');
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

  it('žádná demo data: stav z yaml se v čase sám nemění a nové zařízení nemá vymyšlenou baterii', () => {
    vi.useFakeTimers();
    const stop = storage.start();
    try {
      const pred = storage.getSnapshot();
      const zmeny = vi.fn();
      storage.onChange(zmeny);
      vi.advanceTimersByTime(60_000);
      const po = storage.getSnapshot();
      expect(po.zarizeni).toEqual(pred.zarizeni);
      expect(po.demo).toBe(false);
      expect(zmeny).not.toHaveBeenCalled();
      expect(storage.add({ nazev: 'Nový' }).baterie).toBeNull();
    } finally {
      vi.useRealTimers();
      void stop();
    }
  });

  it('první spuštění: chybějící soubory vytvoří ze vzorů, existující nikdy nepřepíše', () => {
    const cil = { settings: path.join(folder, 'data', 'nastaveni.yaml'), devices: path.join(folder, 'data', 'zarizeni.yaml') };
    const vzory = { settings: NASTAVENI_VZOR, devices: ZARIZENI_VZOR };
    const prvni = new YamlStorage(cil, () => {}, vzory);
    expect(prvni.getSnapshot().chybySouboru).toEqual([]);
    expect(readFileSync(cil.devices, 'utf8')).toBe(readFileSync(ZARIZENI_VZOR, 'utf8'));
    expect(readFileSync(cil.settings, 'utf8')).toBe(readFileSync(NASTAVENI_VZOR, 'utf8'));
    const nove = prvni.add({ nazev: 'Bruno' });
    // do prázdného seznamu se přidává čitelným blokem, ne na jeden řádek v hranatých závorkách
    expect(readFileSync(cil.devices, 'utf8')).toMatch(/zarizeni:\r?\n  - /);
    expect(readFileSync(cil.devices, 'utf8')).toContain('# HUGO Centrum');
    expect(new YamlStorage(cil, () => {}, vzory).getDevice(nove.id)?.nazev).toBe('Bruno');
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
    // PINy se skrývají celé: koncovka by prozradila číslice
    for (const pin of ['STAFF_PIN', 'TECH_PIN']) expect(describeSecret(pin, '937420').maska).toBe('•••••');
  });
});
