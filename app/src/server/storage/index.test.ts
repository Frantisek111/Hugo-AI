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

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });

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

  it('do kopie přenese technické nastavení, nikoli dítě, umístění a údaje původního zařízení', () => {
    const audit = vi.fn();
    storage = new YamlStorage({ settings: settingsFile, devices }, audit);
    const puvodni = storage.patch('hugo-01', {
      nazev: 'SOUKROME', oddeleni: 'Odběry', poznamka: 'SOUKROME', umisteni: 'SOUKROME',
      CHILD_NAME: 'SOUKROME', CHILD_AGE: '7', PROCEDURE: 'ekg', pamet: ['SOUKROME'], pas: true, jazyk: 'uk',
      mac: '11:22:33:44:55:66', wifi_profil: 'SOUKROME', firmware_verze: 'SOUKROME',
      hlas_vlastni: true, VOICE_ID: 'SOUKROME12345678', DEFAULT_VOLUME: 34, LED_BRIGHTNESS: 198,
    });
    const kopie = storage.add({ zdroj: puvodni.id });
    expect(kopie).toMatchObject({
      id: 'hugo-02', nazev: 'Medvídek hugo-02', oddeleni: 'Odběry', umisteni: '', poznamka: '', pamet: [],
      CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: storage.getSettings().vychozi.PROCEDURE, jazyk: 'cs', pas: false,
      mac: '', wifi_profil: '', firmware_verze: '', hlas_vlastni: false, VOICE_ID: storage.getSettings().vychozi.VOICE_ID,
      DEFAULT_VOLUME: 34, LED_BRIGHTNESS: 198,
    });
    expect(storage.getDevice(puvodni.id)).toEqual(puvodni);
    expect(storage.getDevice(kopie.id)).toEqual(kopie);
    expect(JSON.stringify(audit.mock.calls)).not.toMatch(/SOUKROME|11:22:33:44:55:66/);
  });

  it('v provozu ignoruje staré jméno a věk ve výchozích hodnotách, konkrétní vydání zachová', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const obsah = YAML.parse(readFileSync(settingsFile, 'utf8'));
    Object.assign(obsah.vychozi, { CHILD_NAME: 'SOUKROME', CHILD_AGE: '8', PROCEDURE: 'uzv' });
    const puvodni = YAML.stringify(obsah);
    writeFileSync(settingsFile, puvodni);
    expect(storage.getSettings().vychozi).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: 'uzv' });
    expect(storage.getDevice('hugo-01')).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '' });
    expect(storage.add({})).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: 'uzv' });
    expect(storage.patch('hugo-01', { CHILD_NAME: 'Zkouška', CHILD_AGE: '6' })).toMatchObject({ CHILD_NAME: 'Zkouška' });
    expect(() => storage.patchSettings({ vychozi: obsah.vychozi })).toThrow('při vydání');
    expect(readFileSync(settingsFile, 'utf8')).toBe(puvodni);
    obsah.firmware_slozka = 'upraveno-na-disku';
    writeFileSync(settingsFile, YAML.stringify(obsah));
    const zmena = storage.patchSettings((nyni) => {
      expect(nyni.firmware_slozka).toBe('upraveno-na-disku');
      expect(nyni.vychozi).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '' });
      return { vychozi: { ...nyni.vychozi, DEFAULT_VOLUME: 54 } };
    });
    expect(zmena.firmware_slozka).toBe('upraveno-na-disku');
    expect(zmena.vychozi.DEFAULT_VOLUME).toBe(54);
    expect(readFileSync(settingsFile, 'utf8')).not.toContain('SOUKROME');
    expect(storage.getDevice('hugo-01')?.CHILD_NAME).toBe('Zkouška');
    expect(readFileSync(history, 'utf8')).not.toMatch(/SOUKROME|Zkouška/);
  });

  it('v provozu zapne ntfy jen s adresou HTTPS bez přihlášení, dotazu a fragmentu', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const puvodni = readFileSync(settingsFile, 'utf8');
    const ulozit = (ntfy_server: string, ntfy_zapnuto = true) => storage.patchSettings({
      upozorneni: { ...storage.getSettings().upozorneni, ntfy_server, ntfy_zapnuto },
    });
    for (const cil of [
      'http://example.test', 'https://jmeno:heslo@example.test', 'https://example.test/?tema=SOUKROME',
      'https://example.test/#SOUKROME', 'https://example.test/?', 'https://example.test/#',
    ]) expect(() => ulozit(cil)).toThrow(expect.objectContaining({
      statusCode: 400, pole: { 'upozorneni.ntfy_server': expect.stringContaining('HTTPS') },
    }));
    expect(readFileSync(settingsFile, 'utf8')).toBe(puvodni);
    expect(readHistory('nastaveni', history)).toEqual([]);
    expect(ulozit('http://example.test', false).upozorneni.ntfy_zapnuto).toBe(false);
    expect(ulozit('https://example.test/ntfy/').upozorneni.ntfy_zapnuto).toBe(true);
    expect(readFileSync(history, 'utf8')).not.toContain('example.test');
  });

  it('neodebere používané oddělení a po zrušení jeho hlasu se obnoví obecná volba', () => {
    storage.patchSettings({
      oddeleni: ['Odběry', 'Echo'],
      hlas_oddeleni: { Odběry: { voice_id: 'PlatnyHlas12345678', rychlost: 1.1 } },
    });
    expect(() => storage.patchSettings({ oddeleni: ['Echo'] })).toThrow('přesuňte');
    expect(storage.getSettings().oddeleni).toEqual(['Odběry', 'Echo']);
    storage.patchSettings({ hlas_oddeleni: {} });
    expect(new YamlStorage({ settings: settingsFile, devices }).getSettings().hlas_oddeleni).toEqual({});
    storage.patch('hugo-01', { oddeleni: 'Echo' });
    expect(storage.patchSettings({ oddeleni: ['Echo'] }).oddeleni).toEqual(['Echo']);
  });

  it('při souběhu úprav neodstraní hlas s oddělením ani nevrátí hlas již odebraného oddělení', () => {
    const druhe = new YamlStorage({ settings: settingsFile, devices }, () => {});
    storage.patchSettings({ oddeleni: ['Odběry', 'Echo'] });
    const hlas_oddeleni = { Echo: { voice_id: 'PlatnyHlas12345678', rychlost: 1.1 } };
    const oddeleni = ['Odběry'];
    druhe.patchSettings({ hlas_oddeleni });
    expect(() => storage.patchSettings({ oddeleni })).toThrow('výchozí hlas');
    expect(() => storage.patchSettings({ oddeleni, hlas_oddeleni: {} })).toThrow('výchozí hlas');
    expect(storage.getSettings().hlas_oddeleni).toEqual(hlas_oddeleni);
    druhe.patchSettings({ hlas_oddeleni: {} });
    storage.patchSettings({ oddeleni });
    expect(() => druhe.patchSettings({ hlas_oddeleni })).toThrow('není v seznamu');
    expect(druhe.getSettings()).toMatchObject({ oddeleni, hlas_oddeleni: {} });
  });

  it('neodebere oddělení propojené s IRIS přes nastavení ani při načtení YAML', () => {
    const puvodni = storage.patchSettings({ oddeleni: ['Odběry', 'Echo'] });
    const vazba = storage.hlidatOddeleni({ oddeleniIris: 'Echo', personal: () => [], domov: () => [], navstevy: () => [] });
    expect(() => storage.patchSettings({ oddeleni: ['Odběry'] })).toThrow('nemocničním systémem');
    writeFileSync(settingsFile, YAML.stringify({ ...puvodni, oddeleni: ['Odběry'] }));
    storage.reload();
    expect(storage.getSettings()).toEqual(puvodni);
    expect(storage.getSnapshot().chybySouboru[0]?.zprava).toContain('nemocničním systémem');
    vazba();
    const poRestartuBezIris = new YamlStorage({ settings: settingsFile, devices }, () => {});
    poRestartuBezIris.reload();
    expect(poRestartuBezIris.getSettings().oddeleni).toEqual(['Odběry']);
  });

  it('při ručním odebrání oddělení zachová poslední platné YAML včetně výchozích hodnot', () => {
    const puvodni = storage.patchSettings({ oddeleni: ['Odběry', 'Echo'] });
    const obsah = { ...puvodni, oddeleni: ['Odběry'], vychozi: { ...puvodni.vychozi, VOICE_SPEED: 1.12 } };
    const odhlasit = storage.hlidatOddeleni({
      personal: () => [], domov: () => [], navstevy: () => [{ oddeleni: 'Echo', konec: null }],
    });
    writeFileSync(settingsFile, YAML.stringify(obsah));
    storage.reload();
    expect(storage.getSettings()).toEqual(puvodni);
    expect(storage.getDevice('hugo-01')?.VOICE_SPEED).toBe(0.95);
    expect(storage.getSnapshot().chybySouboru[0]?.zprava).toContain('návštěvy');
    expect(() => storage.patchSettings({ oddeleni: ['Odběry'] })).toThrow('návštěvy');
    odhlasit();
    writeFileSync(settingsFile, YAML.stringify(puvodni));
    storage.reload();
    const hlas_oddeleni = { Echo: { voice_id: 'PlatnyHlas12345678', rychlost: 1.1 } };
    storage.patchSettings({ hlas_oddeleni });
    writeFileSync(settingsFile, YAML.stringify(obsah));
    storage.reload();
    expect(storage.getSnapshot().chybySouboru[0]?.zprava).toContain('výchozí hlas');
    expect(storage.getSettings().hlas_oddeleni).toEqual(hlas_oddeleni);
  });

  it('nečte návštěvy při běžné práci a bez ověření neodebere oddělení ani neprozradí obsah chyby', () => {
    const navstevy = vi.fn(() => { throw new Error('SOUKROME'); });
    const personal = vi.fn<() => [] | undefined>(() => undefined);
    const odhlasit = storage.hlidatOddeleni({ personal, domov: () => [], navstevy });
    const { oddeleni, vychozi } = storage.getSettings();
    storage.patchSettings({ oddeleni: [...oddeleni, 'Echo'] });
    storage.patchSettings({ vychozi: { ...vychozi, DEFAULT_VOLUME: 64 } });
    storage.getSnapshot();
    expect(personal).not.toHaveBeenCalled();
    expect(() => storage.patchSettings({ oddeleni })).toThrow('uzivatele.json');
    expect(navstevy).not.toHaveBeenCalled();
    personal.mockReturnValue([]);
    expect(() => storage.patchSettings({ oddeleni })).toThrow(expect.objectContaining({
      statusCode: 409, message: expect.not.stringContaining('SOUKROME'),
    }));
    odhlasit();
    expect(storage.patchSettings({ oddeleni }).oddeleni).toEqual(oddeleni);
  });

  it('zpráva o chybě YAML ukáže řádek bez obsahu a nejistý stav neumožní odebrat oddělení', () => {
    storage.patchSettings({ oddeleni: ['Odběry', 'Echo'] });
    writeFileSync(devices, 'zarizeni:\n  - nazev: [SOUKROME\n');
    storage.reload();
    const { chybySouboru } = storage.getSnapshot();
    expect(chybySouboru[0]).toMatchObject({ soubor: 'zarizeni.yaml', radek: expect.any(Number) });
    expect(chybySouboru[0].zprava).toContain('YAML');
    expect(JSON.stringify(chybySouboru)).not.toContain('SOUKROME');
    expect(() => storage.patchSettings({ oddeleni: ['Echo'] })).toThrow('YAML');
    expect(storage.getDevice('hugo-01')?.nazev).toBe('Bruno');
    const obsah = YAML.parse(readFileSync(settingsFile, 'utf8'));
    obsah.hlas_oddeleni = { SOUKROME: 'vadné' };
    writeFileSync(settingsFile, YAML.stringify(obsah));
    storage.reload();
    expect(storage.getSnapshot().chybySouboru).toHaveLength(2);
    expect(JSON.stringify(storage.getSnapshot().chybySouboru)).not.toContain('SOUKROME');
  });

  it('při ručním odebrání používaného oddělení počká i s dalšími změnami, dokud není medvídek přesunutý', () => {
    storage.patchSettings({ oddeleni: ['Odběry', 'Echo'] });
    const obsah = YAML.parse(readFileSync(settingsFile, 'utf8'));
    obsah.oddeleni = ['Echo'];
    obsah.vychozi.VOICE_SPEED = 1.12;
    writeFileSync(settingsFile, YAML.stringify(obsah));
    storage.reload();
    expect(storage.getSettings().oddeleni).toEqual(['Odběry', 'Echo']);
    expect(storage.getDevice('hugo-01')?.VOICE_SPEED).toBe(0.95);
    expect(storage.getSnapshot().chybySouboru[0]?.zprava).toContain('přesuňte');
    writeFileSync(devices, seed.replace('oddeleni: Odběry', 'oddeleni: Echo'));
    storage.reload();
    expect(storage.getSettings().oddeleni).toEqual(['Echo']);
    expect(storage.getDevice('hugo-01')?.VOICE_SPEED).toBe(1.12);
    expect(storage.getSnapshot().chybySouboru).toEqual([]);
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
