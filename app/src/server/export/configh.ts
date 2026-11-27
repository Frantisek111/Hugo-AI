import { readFileSync } from 'node:fs';
import { maskSecret, wifiPassEnvKey, type Device, type FirmwareConfig, type FirmwareKey, type Settings } from '../../shared/schema.js';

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
const defines = /^(#define[ \t]+([A-Z0-9_]+)[ \t]+)("(?:[^"\\]|\\.)*"|[^\s/]+)(.*)$/gm;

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
  if (settings.brana.app_url) pairs.push(['DEVICE_TOKEN', 'DEVICE_TOKEN']);
  return {
    ssid: profile?.ssid ?? '',
    values: Object.fromEntries(pairs.map(([define, key]) => [define, secrets[key] ?? ''])),
    missing: pairs.filter(([, key]) => !secrets[key]).map(([, key]) => key),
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

export function generateConfigH(device: Device, settings: Settings, secrets: Secrets, { mask }: { mask: boolean }): string {
  const { ssid, values } = firmwareSecrets(device, settings, secrets);
  const protectedValues = Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, mask ? maskSecret(value) : value]));
  const config: FirmwareConfig = device;
  const replacements = { ...config, WIFI_SSID: ssid, ...protectedValues } as Record<string, string | number>;
  let output = reference.replace(defines, (line, prefix: string, key: string, _old: string, suffix: string) =>
    Object.hasOwn(replacements, key) ? prefix + literal(key, replacements[key]) + suffix : line);

  const overrides = sketchOverrides(device);
  if (overrides.length) {
    output += section('Chování rozhovoru (přepisuje výchozí hodnoty ve sketchi)', overrides.map((key) => [key, device[key]]));
  }
  if (settings.brana.app_url) {
    output += section('Spojení s HUGO Centrem', [
      ['APP_URL', settings.brana.app_url], ['DEVICE_ID', device.id], ['DEVICE_TOKEN', protectedValues.DEVICE_TOKEN],
    ]);
  }
  return output;
}
