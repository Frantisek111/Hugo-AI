import { constants, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { watch } from 'chokidar';
import YAML, { LineCounter, isNode, isSeq } from 'yaml';
import { z, type ZodIssue } from 'zod';
import {
  Device, DevicePatch, FIRMWARE_KEYS, Settings, SettingsPatch, nextDeviceId, type FileError, type Snapshot,
} from '../../shared/schema.js';
import type { ApiError } from '../../shared/api.js';
import { VOICE_ID_NAHRADNI, VOICE_ID_VZOR } from '../../shared/hlas.js';
import { faze2 } from '../events/hooks.js';
import { appendHistory, verejnaZmena } from '../history.js';
import { NASTAVENI_VZOR, NASTAVENI_YAML, ZARIZENI_VZOR, ZARIZENI_YAML } from '../paths.js';
import { produkce } from '../podminky.js';
import { writeAtomic } from './atomic.js';

export class StorageError extends Error {
  readonly statusCode: number;
  readonly pole?: ApiError['pole'];

  constructor(statusCode: number, message: string, pole?: ApiError['pole']) {
    super(message);
    this.statusCode = statusCode;
    this.pole = pole;
  }
}

export function validBody<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  // Druhý klíč mapy hlasů je volně zadaný název oddělení, do odpovědi patří jen název sekce.
  const pole = Object.fromEntries(result.error.issues.map((issue) => [
    issue.path[0] === 'hlas_oddeleni' ? 'hlas_oddeleni' : issue.path.join('.'), issueText(issue),
  ]));
  throw new StorageError(400, 'Zkontrolujte zadané hodnoty.', pole);
}

function issueText(issue: ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type': return 'Chybějící hodnota nebo nesprávný typ.';
    case 'invalid_enum_value':
    case 'invalid_literal':
    case 'invalid_union': return 'Vyberte jednu z povolených hodnot.';
    case 'unrecognized_keys': return 'Pole nelze upravit.';
    default: return /^(String|Number|Array|Invalid|Unrecognized)\b/.test(issue.message)
      ? 'Hodnota má neplatný formát nebo rozsah.' : issue.message;
  }
}

type KeyPath = (string | number)[];
type Document = ReturnType<typeof YAML.parseDocument>;
type Audit = typeof appendHistory;
type KontrolaNastaveni = (pred: Settings, po: Settings) => void;
type Source<T> = {
  raw: string | null;
  doc?: Document;
  error?: FileError;
  value: T;
};

const deviceList = z.object({ zarizeni: z.array(z.record(z.unknown())) });
const newDevice = z.object({
  zdroj: z.string().optional(), nazev: Device.shape.nazev.optional(), oddeleni: Device.shape.oddeleni.optional(),
}).strict();
const coldSettings = Settings.parse({
  oddeleni: [], wifi_profily: [], hlasy: [],
  firmware_slozka: '../firmware-arduino/hugo_arduino',
  vychozi: {
    CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: 'odber', VOICE_ID: VOICE_ID_NAHRADNI,
    TTS_MODEL: 'eleven_flash_v2_5', VOICE_SPEED: 0.95, LLM_MODEL: 'claude-haiku-5-5', STT_MODEL: 'scribe_v2',
    DEFAULT_VOLUME: 75, MIC_GAIN_DB: 30, PA_ACTIVE_LEVEL: 1, MIC_USE_3_4: 0, LED_BRIGHTNESS: 70,
    AUTO_START: 1, NUDGE_AFTER_MS: 7000, MAX_NUDGES: 5, NO_SPEECH_TIMEOUT_MS: 8000, SILENCE_END_MS: 1600,
    MAX_RECORD_SEC: 20, SHORT_UTT_EXTRA_MS: 700, BARGE_IN: 1, BARGE_FACTOR: 2.2, BARGE_MIN_RMS: 700,
    BARGE_MS: 260, SONIOX_MODEL: 'stt-rt-v6', SONIOX_SENSITIVITY: -0.3, SONIOX_MAX_END_MS: 2000,
  },
});

// Stará nastavení čteme bez přepisu původního YAML. V provozu patří identita jen k vydanému medvídkovi.
function proPouziti(nastaveni: Settings): Settings {
  const { vychozi } = nastaveni;
  if (process.env.NODE_ENV !== 'production' || (!vychozi.CHILD_NAME && !vychozi.CHILD_AGE)) return nastaveni;
  return { ...nastaveni, vychozi: { ...vychozi, CHILD_NAME: '', CHILD_AGE: '' } };
}

// Z předlohy přebíráme jen číselné ladění firmwaru a modely omezené výčtem.
function nastaveniKopie(zdroj: Device) {
  return Object.fromEntries(FIRMWARE_KEYS
    .filter((klic) => typeof zdroj[klic] === 'number' || klic === 'TTS_MODEL' || klic === 'LLM_MODEL')
    .map((klic) => [klic, zdroj[klic]]));
}

function errorAt(soubor: FileError['soubor'], message: string, location?: { line: number; col: number }): FileError {
  if (!location) return { soubor, zprava: message };
  return {
    soubor, radek: location.line, sloupec: location.col,
    zprava: `Řádek ${location.line}: ${message}`,
  };
}

function nodeLocation(doc: Document, counter: LineCounter, path: KeyPath) {
  for (let length = path.length; length > 0; length--) {
    const node = doc.getIn(path.slice(0, length), true);
    if (isNode(node) && node.range) return counter.linePos(node.range[0]);
  }
  return counter.linePos(0);
}

function rawFile(file: string): string | null {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
}

function readDocument<T>(
  raw: string | null, name: FileError['soubor'], previous: T, parse: (value: unknown) => T,
): Source<T> {
  if (raw === null) return { raw, value: previous, error: errorAt(name, 'Soubor se nepodařilo přečíst.') };
  const lineCounter = new LineCounter();
  const doc = YAML.parseDocument(raw, { lineCounter, prettyErrors: false });
  const issue = doc.errors[0];
  if (issue) {
    return { raw, value: previous, error: errorAt(name, 'Zkontrolujte odsazení, dvojtečky a uvozovky v souboru YAML.', lineCounter.linePos(issue.pos[0])) };
  }
  try {
    return { raw, doc, value: parse(doc.toJS({ maxAliasCount: 0 })) };
  } catch (error) {
    const issue = error instanceof z.ZodError ? error.issues[0] : undefined;
    // Klíč záznamu může obsahovat ručně zadané jméno. Ve zprávě ponecháme jen známý název pole.
    const key = issue?.path.slice().reverse().find((k) => typeof k === 'string' &&
      (Object.hasOwn(Device.shape, k) || Object.hasOwn(Settings.shape, k)));
    const message = issue
      ? `${typeof key === 'string' ? `${key}: ` : ''}${issueText(issue)}`
      : 'Soubor obsahuje nepodporovanou strukturu YAML.';
    return { raw, value: previous, error: errorAt(name, message, nodeLocation(doc, lineCounter, issue?.path ?? [])) };
  }
}

function parseDevices(raw: unknown, settings: Settings): Device[] {
  const seen = new Set<string>();
  return deviceList.parse(raw).zarizeni.map((item, index) => {
    const parsed = Device.safeParse({ ...settings.vychozi, ...item });
    if (!parsed.success) {
      throw new z.ZodError(parsed.error.issues.map((issue) => ({ ...issue, path: ['zarizeni', index, ...issue.path] })));
    }
    if (seen.has(parsed.data.id)) {
      throw new z.ZodError([{ code: 'custom', path: ['zarizeni', index, 'id'], message: 'Toto ID je už použité.' }]);
    }
    seen.add(parsed.data.id);
    return parsed.data;
  });
}

type VazbyOddeleni = {
  oddeleniIris?: string;
  /** Poškozený soubor účtů se nesmí zaměnit za prázdný seznam. */
  personal: () => readonly { oddeleni: readonly string[] }[] | undefined;
  domov: () => readonly { oddeleni: string }[];
  navstevy: () => readonly { oddeleni: string; konec: string | null }[];
};

function chybaOddeleni(pred: Settings, po: Settings, zarizeni: Source<Device[]>, vazby?: VazbyOddeleni): string | undefined {
  // První načtení nemá předchozí seznam, se kterým by šlo změnu porovnat.
  if (pred === coldSettings || pred === po) return;
  const nova = new Set(po.oddeleni);
  // Staré hlasy mimo seznam lze opravit. Opožděné uložení ale nesmí vrátit hlas odebraného oddělení.
  if (Object.keys(po.hlas_oddeleni).some((o) => !nova.has(o) && !Object.hasOwn(pred.hlas_oddeleni, o))) {
    return 'Oddělení pro vybraný hlas není v seznamu. Obnovte stránku a zvolte existující oddělení.';
  }
  const odebrana = new Set(pred.oddeleni.filter((o) => !nova.has(o)));
  if (!odebrana.size) return;
  if (zarizeni.error) return 'Před odebráním oddělení opravte soubor YAML se seznamem medvídků (zarizeni.yaml).';
  if (zarizeni.value.some((d) => odebrana.has(d.oddeleni))) {
    return 'K oddělení stále patří medvídci. Nejdřív je přesuňte na jiné oddělení.';
  }
  if (Object.keys(pred.hlas_oddeleni).some((o) => odebrana.has(o))) {
    return 'K oddělení stále patří vlastní hlas. Nejdřív obnovte výchozí hlas oddělení.';
  }
  // Živé zdroje potřebujeme jen při odebrání nebo přejmenování, nikdy při běžném čtení.
  if (!vazby) return;
  if (vazby.oddeleniIris && odebrana.has(vazby.oddeleniIris)) {
    return 'Oddělení používá propojení s nemocničním systémem. Před jeho odebráním vypněte IRIS a restartujte Centrum.';
  }
  try {
    const personal = vazby.personal();
    if (!personal) return 'Nelze ověřit účty zaměstnanců. Nejdřív opravte soubor uzivatele.json.';
    if (personal.some((u) => u.oddeleni.some((o) => odebrana.has(o)))) {
      return 'K oddělení stále patří účty zaměstnanců. Nejdřív jim v seznamu uživatelů změňte oddělení.';
    }
    if (vazby.domov().some((u) => odebrana.has(u.oddeleni))) {
      return 'K oddělení stále patří účty rodičů. Nejdřív zkontrolujte účty Hugo domů. Dokud je používáte, ponechte původní název oddělení.';
    }
    if (vazby.navstevy().some((n) => n.konec === null && odebrana.has(n.oddeleni))) {
      return 'K oddělení stále patří čekající nebo probíhající návštěvy. Nejdřív je dokončete a uzavřete.';
    }
  } catch {
    return 'Nelze ověřit účty a návštěvy. Zkontrolujte jejich dostupnost a zkuste oddělení odebrat znovu.';
  }
}

function copyChanges(doc: Document, prefix: KeyPath, before: object, after: object, changes: Parameters<Audit>[0], device: string) {
  // Odebrání vlastního hlasu oddělení musí zrušit i položku v YAML, jinak se po načtení vrátí.
  for (const key of Object.keys(before)) {
    if (Object.hasOwn(after, key)) continue;
    doc.deleteIn([...prefix, key]);
    changes.push({ zarizeni: device, pole: [...prefix, key].join('.'), stara: Reflect.get(before, key), nova: '' });
  }
  for (const [key, value] of Object.entries(after)) {
    const old: unknown = Reflect.get(before, key);
    if (isDeepStrictEqual(old, value)) continue;
    const path = [...prefix, key];
    if (old && value && typeof old === 'object' && typeof value === 'object'
      && !Array.isArray(old) && !Array.isArray(value) && doc.hasIn(path)) {
      copyChanges(doc, path, old, value, changes, device);
      continue;
    }
    const node = doc.getIn(path, true);
    if (isSeq(node) && Array.isArray(old) && Array.isArray(value)) {
      if (old.length === value.length + 1) {
        const removed = old.findIndex((item, i) => !isDeepStrictEqual(item, value[i]));
        if (removed >= 0 && isDeepStrictEqual(old.filter((_, i) => i !== removed), value)) {
          node.delete(removed);
        } else {
          doc.setIn(path, value);
        }
      } else {
        for (let i = 0; i < value.length; i++) {
          if (!isDeepStrictEqual(old[i], value[i])) doc.setIn([...path, i], value[i]);
        }
        while (node.items.length > value.length) node.delete(node.items.length - 1);
      }
    } else {
      doc.setIn(path, value);
    }
    changes.push({ zarizeni: device, pole: path.filter((part) => typeof part === 'string' && part !== 'zarizeni').join('.'), stara: old, nova: value });
  }
}

type Soubory = { settings: string; devices: string };

/** První spuštění: chybějící datové soubory vytvoří ze vzorů. Existující nikdy nepřepíše. */
function pripravitSoubory(soubory: Soubory, vzory: Soubory): void {
  for (const klic of ['settings', 'devices'] as const) {
    if (existsSync(soubory[klic]) || !existsSync(vzory[klic])) continue;
    mkdirSync(path.dirname(soubory[klic]), { recursive: true });
    copyFileSync(vzory[klic], soubory[klic], constants.COPYFILE_EXCL);
  }
}

export class YamlStorage {
  private settings: Source<Settings> = { raw: null, value: coldSettings };
  private devices: Source<Device[]> = { raw: null, value: [] };
  private vazby?: VazbyOddeleni;
  private initialized = false;
  private listeners = new Set<() => void>();

  private readonly paths: Soubory;
  private readonly audit: Audit;
  private readonly vzory?: Soubory;

  constructor(paths: Soubory = { settings: NASTAVENI_YAML, devices: ZARIZENI_YAML }, audit: Audit = appendHistory, vzory?: Soubory) {
    this.paths = paths;
    this.audit = audit;
    this.vzory = vzory;
  }

  hlidatOddeleni(vazby: VazbyOddeleni): () => void {
    this.vazby = vazby;
    return () => { if (this.vazby === vazby) this.vazby = undefined; };
  }

  reload(): void {
    // jen při prvním načtení: soubor smazaný za běhu se nesmí potichu nahradit vzorem
    if (!this.initialized && this.vzory) pripravitSoubory(this.paths, this.vzory);
    const settings = rawFile(this.paths.settings);
    const devices = rawFile(this.paths.devices);
    const settingsChanged = !this.initialized || settings !== this.settings.raw;
    if (!settingsChanged && devices === this.devices.raw) return;
    this.initialized = true;
    const pred = this.settings.value;
    const kandidat = settingsChanged || this.settings.error
      ? readDocument(settings, 'nastaveni.yaml', pred, Settings.parse)
      : this.settings;
    const nactiZarizeni = (s: Settings) => readDocument(devices, 'zarizeni.yaml', this.devices.value, (raw) => parseDevices(raw, proPouziti(s)));
    const nove = nactiZarizeni(kandidat.value);
    // Při ruční změně obou souborů kontrolujeme už nové přiřazení. Při chybě se nesmí
    // uplatnit ani jiné výchozí hodnoty z odmítnutého souboru.
    const chyba = chybaOddeleni(pred, kandidat.value, nove, this.vazby);
    this.settings = chyba
      ? { raw: settings, value: pred, error: errorAt('nastaveni.yaml', `Vraťte poslední změnu v nastaveni.yaml. ${chyba}`) }
      : kandidat;
    this.devices = chyba ? nactiZarizeni(pred) : nove;
    this.notifyChange();
  }

  start(): () => Promise<void> {
    this.reload();
    const watcher = watch([this.paths.settings, this.paths.devices], {
      ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 },
    });
    watcher.on('all', () => this.reload()).on('ready', () => this.reload());
    watcher.on('error', () => this.reload());
    return async () => { await watcher.close(); };
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  notifyChange(): void {
    for (const listener of this.listeners) listener();
  }

  getSettings(): Settings {
    if (!this.initialized) this.reload();
    return proPouziti(this.settings.value);
  }

  getDevice(id: string): Device | undefined {
    if (!this.initialized) this.reload();
    return this.devices.value.find((device) => device.id === id);
  }

  getSnapshot(): Snapshot {
    const nastaveni = this.getSettings();
    const phase = faze2.snapshot();
    const cas = new Date().toISOString();
    const chybySouboru = [this.settings.error, this.devices.error].filter((error): error is FileError => error !== undefined);
    // stav, aktivitu a poslední kontakt doplní spojení s medvídky; žádné simulované hodnoty
    return { nastaveni, zarizeni: faze2.overlay(this.devices.value), chybySouboru, demo: false, cas, ...phase };
  }

  private editable<T>(source: Source<T>): Document {
    if (source.error || !source.doc) throw new StorageError(409, source.error?.zprava ?? 'Opravte soubor YAML a zkuste to znovu.');
    return source.doc.clone();
  }

  private commit(file: string, source: Source<unknown>, doc: Document, changes: Parameters<Audit>[0], predVymenou?: () => void): void {
    if (!changes.length) return;
    const text = doc.toString({ lineWidth: 0 });
    writeAtomic(file, source.raw?.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text, () => {
      predVymenou?.();
      if (rawFile(file) !== source.raw) throw new StorageError(409, 'Soubor se mezitím změnil. Zkuste uložení znovu.');
      if (source === this.settings && changes.some((z) => z.pole === 'oddeleni') && rawFile(this.paths.devices) !== this.devices.raw) {
        throw new StorageError(409, 'Seznam medvídků se mezitím změnil. Zkontrolujte jejich oddělení a zkuste uložení znovu.');
      }
    });
    try { this.audit(changes.map(verejnaZmena)); } finally { this.reload(); }
  }

  add(input: unknown): Device {
    this.reload();
    const doc = this.editable(this.devices);
    this.editable(this.settings);
    const request = validBody(newDevice, input);
    const source = request.zdroj === undefined ? undefined : this.requireDevice(request.zdroj);
    const id = nextDeviceId(this.devices.value.map((device) => device.id));
    const { vychozi } = this.getSettings();
    const device = Device.parse({
      umisteni: '', poznamka: '', wifi_profil: '', ...vychozi, ...(source && nastaveniKopie(source)),
      id, nazev: request.nazev ?? `Medvídek ${id}`,
      oddeleni: request.oddeleni ?? source?.oddeleni ?? '',
      stav: 'offline', aktivita: 'klid', baterie: null, mac: '', firmware_verze: '', posledni_aktivita: '', jazyk: 'cs',
      CHILD_NAME: source ? '' : vychozi.CHILD_NAME,
      CHILD_AGE: source ? '' : vychozi.CHILD_AGE, pamet: [],
    });
    const seznam = doc.get('zarizeni', true);
    if (isSeq(seznam)) seznam.flow = false; // prázdný vzor má "zarizeni: []"
    doc.addIn(['zarizeni'], doc.createNode(device));
    this.commit(this.paths.devices, this.devices, doc, [{ zarizeni: id, pole: 'zařízení', stara: '', nova: device.nazev }]);
    return device;
  }

  requireDevice(id: string): Device {
    const device = this.getDevice(id);
    if (!device) throw new StorageError(404, 'Zařízení nebylo nalezeno.');
    return device;
  }

  patch(id: string, change: DevicePatch | ((device: Device) => DevicePatch)): Device {
    this.reload();
    const doc = this.editable(this.devices);
    this.editable(this.settings);
    const before = this.requireDevice(id);
    const patch = validBody(DevicePatch.strict(), typeof change === 'function' ? change(before) : change);
    if (patch.VOICE_ID !== undefined && patch.VOICE_ID !== before.VOICE_ID && !VOICE_ID_VZOR.test(patch.VOICE_ID)) {
      throw new StorageError(400, 'ID hlasu musí mít 15–40 písmen nebo číslic.', { VOICE_ID: 'ID hlasu musí mít 15–40 písmen nebo číslic.' });
    }
    const after = { ...before, ...patch };
    const changes: Parameters<Audit>[0] = [];
    copyChanges(doc, ['zarizeni', this.devices.value.indexOf(before)], before, after, changes, id);
    this.commit(this.paths.devices, this.devices, doc, changes);
    return after;
  }

  remove(id: string): void {
    this.reload();
    const doc = this.editable(this.devices);
    const device = this.requireDevice(id);
    doc.deleteIn(['zarizeni', this.devices.value.indexOf(device)]);
    this.commit(this.paths.devices, this.devices, doc, [{ zarizeni: id, pole: 'zařízení', stara: device.nazev, nova: '' }]);
  }

  /** Kontrola revizí a sestavení změny probíhá po načtení YAML nad stejným stavem jako zápis. */
  patchSettings(change: (before: Settings) => unknown, predVymenou?: KontrolaNastaveni): Settings;
  patchSettings(input: unknown): Settings;
  patchSettings(input: unknown, predVymenou?: KontrolaNastaveni): Settings {
    this.reload();
    const doc = this.editable(this.settings);
    const before = this.settings.value;
    const patch = validBody(SettingsPatch.strict(), typeof input === 'function' ? input(proPouziti(before)) : input);
    if (produkce() && (patch.vychozi?.CHILD_NAME || patch.vychozi?.CHILD_AGE)) {
      throw new StorageError(400, 'Výchozí jméno a věk nechte prázdné. Údaje dítěte vyplňte až při vydání medvídka.');
    }
    if (produkce() && patch.upozorneni?.ntfy_zapnuto) {
      const cil = new URL(patch.upozorneni.ntfy_server);
      if (cil.protocol !== 'https:' || cil.username || cil.password || /[?#]/.test(patch.upozorneni.ntfy_server)) {
        const zprava = 'Pro oznámení zadejte adresu HTTPS bez přihlašovacích údajů, dotazu a fragmentu.';
        throw new StorageError(400, zprava, { 'upozorneni.ntfy_server': zprava });
      }
    }
    if (patch.oddeleni) {
      const nova = new Set(patch.oddeleni);
      if (nova.size !== patch.oddeleni.length || patch.oddeleni.some((o) => !o.trim() || o !== o.trim())) {
        throw new StorageError(400, 'Každé oddělení musí mít vlastní název bez mezer na začátku a na konci.');
      }
    }
    const voiceIdDefault = patch.vychozi?.VOICE_ID;
    if (voiceIdDefault !== undefined && voiceIdDefault !== before.vychozi.VOICE_ID && !VOICE_ID_VZOR.test(voiceIdDefault)) {
      throw new StorageError(400, 'ID hlasu musí mít 15–40 písmen nebo číslic.', { 'vychozi.VOICE_ID': 'ID hlasu musí mít 15–40 písmen nebo číslic.' });
    }
    for (const [oddeleni, nastaveni] of Object.entries(patch.hlas_oddeleni ?? {})) {
      const puvodniId = before.hlas_oddeleni[oddeleni]?.voice_id;
      if (nastaveni.voice_id !== puvodniId && !VOICE_ID_VZOR.test(nastaveni.voice_id)) {
        throw new StorageError(400, 'ID hlasu musí mít 15–40 písmen nebo číslic.', { hlas_oddeleni: 'ID hlasu musí mít 15–40 písmen nebo číslic.' });
      }
    }
    const after = { ...before, ...patch };
    if (patch.oddeleni || patch.hlas_oddeleni) {
      const chyba = chybaOddeleni(before, after, this.devices, this.vazby);
      if (chyba) throw new StorageError(409, chyba);
    }
    const changes: Parameters<Audit>[0] = [];
    copyChanges(doc, [], before, after, changes, 'nastaveni');
    this.commit(this.paths.settings, this.settings, doc, changes, () => predVymenou?.(proPouziti(before), proPouziti(after)));
    return this.getSettings();
  }
}

export const storage = new YamlStorage(undefined, undefined, { settings: NASTAVENI_VZOR, devices: ZARIZENI_VZOR });
export const getSnapshot = () => storage.getSnapshot();
export const getSettings = () => storage.getSettings();
export const getDevice = (id: string) => storage.getDevice(id);
export const onChange = (listener: () => void) => storage.onChange(listener);
export const notifyChange = () => storage.notifyChange();
export function pridatFakt(id: string, fakt: string): void {
  storage.reload();
  if (!getDevice(id)) return;
  storage.patch(id, (device) => device.pamet.includes(fakt) ? {} : { pamet: [...device.pamet, fakt] });
}
