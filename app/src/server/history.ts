import { appendFileSync, readFileSync } from 'node:fs';
import { Device, FirmwareConfig, LLM_MODELY, PEVNE_TAJNE, Settings, TTS_MODELY, type HistoryEntry } from '../shared/schema.js';
import { HISTORIE_LOG } from './paths.js';

type Change = Omit<HistoryEntry, 'cas' | 'stara' | 'nova'> & { stara: unknown; nova: unknown };

// Do historie patří pouze známé technické hodnoty. I volný text v názvu, poznámce,
// cestě nebo v nově přidaném poli může obsahovat osobní údaj nebo přístupový klíč.
const cisla = new Set([
  'DEFAULT_VOLUME', 'MIC_GAIN_DB', 'PA_ACTIVE_LEVEL', 'MIC_USE_3_4', 'LED_BRIGHTNESS',
  'VOICE_SPEED', 'AUTO_START', 'NUDGE_AFTER_MS', 'MAX_NUDGES', 'NO_SPEECH_TIMEOUT_MS',
  'SILENCE_END_MS', 'MAX_RECORD_SEC', 'SHORT_UTT_EXTRA_MS', 'BARGE_IN', 'BARGE_FACTOR',
  'BARGE_MIN_RMS', 'BARGE_MS', 'SONIOX_SENSITIVITY', 'SONIOX_MAX_END_MS',
  'brana.port', 'upozorneni.retence_hodin', 'upozorneni.eskalace_s',
]);
const prepinace = new Set(['demo_rezim', 'hlas_vlastni', 'upozorneni.ntfy_zapnuto', 'upozorneni.zvuk']);
const poleZaznamu = new Set([
  ...Object.keys(Device.shape), ...Object.keys(Settings.shape), ...PEVNE_TAJNE,
  ...Object.keys(FirmwareConfig.shape).map((klic) => 'vychozi.' + klic),
  ...cisla, ...prepinace, 'brana.app_url', 'upozorneni.ntfy_server', 'DEVICE_TOKEN',
  'zařízení', 'firmware', 'config.h', 'ZOBRAZENI_PREPISU',
]);

function hodnota(pole: string, vstup: unknown): string {
  const klic = pole.replace(/^vychozi\./, '');
  if (!poleZaznamu.has(pole) || !['string', 'number', 'boolean'].includes(typeof vstup)) return '***';
  const text = String(vstup);
  if (cisla.has(klic) && /^-?\d+(?:\.\d+)?$/.test(text)) return text;
  if (prepinace.has(klic) && /^(?:true|false)$/.test(text)) return text;
  if (klic === 'TTS_MODEL' && TTS_MODELY.some((m) => m === text)) return text;
  if (klic === 'LLM_MODEL' && LLM_MODELY.some((m) => m === text)) return text;
  return '***';
}

export function verejnaZmena({ zarizeni, pole, stara, nova }: Change): Omit<HistoryEntry, 'cas'> {
  // Dynamické části klíčů (např. jméno sítě či oddělení) jsou také volný text.
  const skupina = pole.split('.')[0];
  const nazev = poleZaznamu.has(pole) ? pole : poleZaznamu.has(skupina) ? skupina : 'Soukromý údaj';
  return {
    zarizeni: Device.shape.id.safeParse(zarizeni).success ? zarizeni : 'nastaveni',
    pole: nazev, stara: hodnota(pole, stara), nova: hodnota(pole, nova),
  };
}

const escapeValue = (text: string) =>
  text.replace(/[\\|→\r\n]/g, (char) => ({ '\\': '\\\\', '|': '\\p', '→': '\\a', '\r': '\\r', '\n': '\\n' })[char]!);
const unescapeValue = (value: string) =>
  value.replace(/\\([\\parn])/g, (_, char: string) => ({ '\\': '\\', p: '|', a: '→', r: '\r', n: '\n' })[char]!);

export function appendHistory(changes: Change[], file = HISTORIE_LOG): void {
  if (!changes.length) return;
  const cas = new Date().toISOString();
  const lines = changes.map((change) => {
    const { zarizeni, pole, stara, nova } = verejnaZmena(change);
    return `${cas} | ${escapeValue(zarizeni)} | ${escapeValue(pole)} | ${escapeValue(stara)} → ${escapeValue(nova)}\n`;
  });
  appendFileSync(file, lines.join(''), { encoding: 'utf8', mode: 0o600 });
}

export function readHistory(onlyDevice?: string, file = HISTORIE_LOG, smi?: (zarizeni: string) => boolean): HistoryEntry[] {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  const entries: HistoryEntry[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0 && entries.length < 500; i--) {
    const match = /^([^|]+?) \| (.*?) \| (.*?) \| (.*?) → (.*)$/.exec(lines[i]);
    if (!match) continue;
    const [, cas, zarizeni, pole, stara, nova] = match.map(unescapeValue);
    if ((onlyDevice && zarizeni !== onlyDevice) || (smi && !smi(zarizeni))) continue;
    if (!/^\d{4}-\d{2}-\d{2}T[\d:.+-]+Z?$/.test(cas) || !Number.isFinite(Date.parse(cas))) continue;
    entries.push({ cas, ...verejnaZmena({ zarizeni, pole, stara, nova }) });
  }
  return entries;
}
