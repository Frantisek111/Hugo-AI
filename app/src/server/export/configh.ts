import { readFileSync } from 'node:fs';
import { wifiPassEnvKey, type Device, type FirmwareConfig, type FirmwareKey, type Settings } from '../../shared/schema.js';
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
const tokens = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/|\/\*/g;

export function sketchOverrides(device: Device): SketchKey[] {
  return sketchKeys.filter((key) => device[key] !== sketchDefaults[key]);
}

export function firmwareSecrets(device: Device, settings: Settings, secrets: Secrets) {
  const profile = settings.wifi_profily.find((entry) => entry.nazev === device.wifi_profil);
  const apiKeys = ['ANTHROPIC_API_KEY', 'SONIOX_API_KEY', 'ELEVENLABS_API_KEY'] as const;
  const pairs: [string, string][] = [
    ['WIFI_PASS', wifiPassEnvKey(profile?.nazev ?? device.wifi_profil)],
    ...apiKeys.map((key): [string, string] => [key, key]),
  ];
  pairs.push(['DEVICE_TOKEN', 'DEVICE_TOKEN']);
  return {
    ssid: profile?.ssid ?? '',
    values: Object.fromEntries(pairs.map(([define, key]) => [define, secrets[key] ?? ''])),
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
  `\n// ======= ${title} =======\n${values.map(([key, value]) => `#define ${key.padEnd(22)} ${literal(key, value)}\n`).join('')}`;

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
  const config: FirmwareConfig = device;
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
  const output = template.replace(defines, (line, prefix: string, key: string, body: string) => {
    seen.add(key);
    const known = Object.hasOwn(replacements, key);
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
    extra += section('Chování rozhovoru (přepisuje výchozí hodnoty ve sketchi)', overrides.map((key) => [key, device[key]]));
  }
  const missing = settings.brana.app_url ? bridge.filter(([key]) => !seen.has(key)) : [];
  if (missing.length) extra += section('Spojení s HUGO Centrem', missing);
  const lineEnd = template.includes('\r\n') ? '\r\n' : '\n';
  let result = output;
  if (extra) result += (output.endsWith('\n') ? '' : lineEnd) + extra.replace(/\n/g, lineEnd);
  for (const value of Array.from(redact).sort((left, right) => right.length - left.length)) {
    result = result.replaceAll(value, '•••••');
  }
  return result;
}
