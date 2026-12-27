import { readFileSync } from 'node:fs';
import { FirmwareConfig, type Device, type FirmwareKey, type Settings } from '../../shared/schema.js';
import { wifiProExport } from '../../shared/wifi.js';
import { produkce, proSluzby } from '../podminky.js';
import { describeSecret } from '../secrets.js';

const reference = readFileSync(new URL('../../../firmware-ref/config.h.reference', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n');

const sketchDefaults = {
  AUTO_START: 1,
  NUDGE_AFTER_MS: 7000,
  MAX_NUDGES: 5,
  SHORT_UTT_EXTRA_MS: 700,
  BARGE_IN: 1,
  BARGE_FACTOR: 2.2,
  BARGE_MIN_RMS: 700,
  BARGE_MS: 260,
  SONIOX_MODEL: 'stt-rt-v6',
  SONIOX_SENSITIVITY: -0.3,
  SONIOX_MAX_END_MS: 2000,
} satisfies Partial<FirmwareConfig>;

type SketchKey = keyof typeof sketchDefaults;
type Secrets = Record<string, string | undefined>;
const sketchKeys = Object.keys(sketchDefaults) as SketchKey[];
const floats = new Set<FirmwareKey>(['VOICE_SPEED', 'BARGE_FACTOR', 'SONIOX_SENSITIVITY']);
const defines = /^([ \t]*#[ \t]*define[ \t]+([A-Z0-9_]+)[ \t]+)([^\r\n]*)/gm;
const credential = /(?:TOKEN|SECRET|PASSWORD|PASS(?:_|$)|PSK(?:_|$)|(?:^|_)KEY(?:_|$)|CREDENTIAL)/;
const sketchTitle = 'Chování rozhovoru (přepisuje výchozí hodnoty ve sketchi)';
const bridgeTitle = 'Spojení s HUGO Centrem';
const heading = (title: string) => `// ======= ${title} =======`;
const tokens = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/|\/\*/g;

export function sketchOverrides(device: Device): SketchKey[] {
  return sketchKeys.filter((key) => device[key] !== sketchDefaults[key]);
}

/** Společná hranice pro JSON i C++. Profil návštěvy zůstává jen v Centru. */
export function firmwareConfig(device: Device): FirmwareConfig {
  const config = FirmwareConfig.parse(device);
  return produkce() ? { ...config, CHILD_NAME: '', CHILD_AGE: '' } : config;
}

export function firmwareSecrets(device: Device, settings: Settings, env: Secrets) {
  const wifi = wifiProExport(device.wifi_profil, settings.wifi_profily);
  const apiKeys = ['ANTHROPIC_API_KEY', 'SONIOX_API_KEY', 'ELEVENLABS_API_KEY'] as const;
  const pairs: [string, string][] = [];
  if (wifi.stav === 'vybrany') pairs.push(['WIFI_PASS', wifi.klic]);
  for (const key of apiKeys) pairs.push([key, key]);
  pairs.push(['DEVICE_TOKEN', 'DEVICE_TOKEN']);
  // proSluzby v produkci kopíruje vstup. Nečteme proto ani hodnoty jiných profilů.
  const vybrane: Secrets = { HUGO_AI_ALLOWED: env.HUGO_AI_ALLOWED };
  for (const [, key] of pairs) vybrane[key] = env[key];
  const secrets = proSluzby(vybrane);
  const values: Record<string, string> = { WIFI_PASS: '' };
  for (const [define, key] of pairs) values[define] = secrets[key] ?? '';
  return {
    ssid: wifi.stav === 'vybrany' ? wifi.profil.ssid : '',
    values,
    missing: pairs.filter(([, key]) => !secrets[key] && (key !== 'DEVICE_TOKEN' || settings.brana.app_url)).map(([, key]) => key),
  };
}

function literal(key: string, value: number | string): string {
  if (typeof value === 'string') {
    const escaped = value.replace(/["\\\x00-\x1f\x7f]/g, (char) => {
      if (char === '"' || char === '\\') return '\\' + char;
      return '\\' + char.charCodeAt(0).toString(8).padStart(3, '0');
    });
    return `"${escaped}"`;
  }
  if (!floats.has(key as FirmwareKey)) return String(value);
  return `${Number.isInteger(value) ? value.toFixed(1) : value}f`;
}

const section = (title: string, values: [string, string | number][]) =>
  `\n${heading(title)}\n${values.map(([key, value]) => `#define ${key.padEnd(22)} ${literal(key, value)}\n`).join('')}`;

// Záloha je přesná kopie. Neznámé komentáře, direktivy nebo další makra mohou
// obsahovat starý profil i mimo CHILD_*. Nezkoušíme obecně parsovat C++.
const fixedLines = new Set([
  ...reference.split('\n').filter((line) => !line.startsWith('#define')),
  heading(sketchTitle), heading(bridgeTitle),
]);
const knownKeys = new Set([
  ...Object.keys(FirmwareConfig.shape), ...Array.from(reference.matchAll(defines), (m) => m[2]),
  'APP_URL', 'DEVICE_ID', 'DEVICE_TOKEN',
]);

export function safeForBackup(template: string): boolean {
  const seen = new Set<string>();
  return template.split(/\r?\n/).every((line) => {
    if (fixedLines.has(line)) return true;
    const match = /^#define[ \t]+([A-Z0-9_]+)[ \t]+("(?:[^"\\\x00-\x1f]|\\(?:["\\]|[0-7]{3}))*"|-?\d+(?:\.\d+)?f?)$/.exec(line);
    if (!match) return false;
    const [, key, value] = match;
    if (!knownKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return (key !== 'CHILD_NAME' && key !== 'CHILD_AGE') || value === '""';
  });
}

function valueAndComment(body: string): [string, string] {
  const comment = Array.from(body.matchAll(tokens)).find(([token]) => token === '//' || token === '/*');
  const value = body.slice(0, comment?.index ?? body.length).trimEnd();
  return [value, body.slice(value.length)];
}

export function generateConfigH(
  device: Device, settings: Settings, secrets: Secrets,
  { mask, template = reference }: { mask: boolean; template?: string },
): string {
  const { ssid, values } = firmwareSecrets(device, settings, secrets);
  const protectedValues = Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, mask ? describeSecret(key, value).maska : value]));
  const config = firmwareConfig(device);
  const lineEnd = template.includes('\r\n') ? '\r\n' : '\n';
  // Staré config.h může obsahovat údaje dítěte i v komentáři, víceřádkovém
  // makru nebo zakomentované kopii. V produkci přebíráme jen konce řádků.
  const production = produkce();
  const source = production ? reference.replace(/\n/g, lineEnd) : template;
  const bridge: [string, string][] = [
    ['APP_URL', settings.brana.app_url], ['DEVICE_ID', device.id], ['DEVICE_TOKEN', protectedValues.DEVICE_TOKEN],
  ];
  const replacements: Record<string, string | number> = {
    ...config, WIFI_SSID: ssid, ...protectedValues, APP_URL: settings.brana.app_url, DEVICE_ID: device.id,
  };
  const redact = new Set<string>();
  const remember = (value: string) => {
    if (value.length >= 6) redact.add(value);
  };
  if (mask) for (const value of Object.values(values)) remember(value);
  const seen = new Set<string>();
  let extra = '';
  const output = source.replace(defines, (line, prefix: string, key: string, body: string) => {
    seen.add(key);
    const known = Object.hasOwn(replacements, key);
    if (production && known) return prefix + literal(key, replacements[key]);
    if (!known && !(mask && credential.test(key))) return line;
    const [value, suffix] = valueAndComment(body);
    if (mask && (Object.hasOwn(values, key) || credential.test(key))) {
      const quoted = value.match(/^["'](.*)["']$/);
      if (quoted) remember(quoted[1]);
    }
    if (known) {
      if (!mask && value === literal(key, replacements[key])) return line;
      return prefix + literal(key, replacements[key]) + suffix;
    }
    return prefix + literal(key, '•••••') + suffix;
  });

  const overrides = sketchOverrides(device).filter((key) => !seen.has(key));
  if (overrides.length) {
    extra += section(sketchTitle, overrides.map((key) => [key, device[key]]));
  }
  const missing = settings.brana.app_url ? bridge.filter(([key]) => !seen.has(key)) : [];
  if (missing.length) extra += section(bridgeTitle, missing);
  let result = output;
  if (extra) result += (output.endsWith('\n') ? '' : lineEnd) + extra.replace(/\n/g, lineEnd);
  for (const value of Array.from(redact).sort((left, right) => right.length - left.length)) {
    result = result.replaceAll(value, '•••••');
  }
  return result;
}
