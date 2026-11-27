import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import YAML from 'yaml';
import { FIELDS } from './fields';
import { FIRMWARE_KEYS, FirmwareConfig, Settings, maskSecret, wifiPassEnvKey, nextDeviceId } from './schema';

const settings = Settings.parse(YAML.parse(fs.readFileSync('data/nastaveni.example.yaml', 'utf8')));

describe('fields.ts odpovídá schema.ts', () => {
  it('každé pole firmwaru má popis', () => {
    const keys = new Set(FIELDS.filter((f) => f.firmware).map((f) => f.klic));
    for (const k of FIRMWARE_KEYS) expect(keys.has(k), k).toBe(true);
  });
  it('min/max ve fields jsou platné hodnoty a mimo rozsah neprojde', () => {
    for (const f of FIELDS.filter((f) => f.firmware && f.min !== undefined && f.typ !== 'cislo' || f.klic === 'MAX_NUDGES')) {
      if (f.min === undefined || f.max === undefined) continue;
      const shape = FirmwareConfig.shape[f.klic as keyof typeof FirmwareConfig.shape];
      expect(shape.safeParse(f.min).success, `${f.klic} min`).toBe(true);
      expect(shape.safeParse(f.max).success, `${f.klic} max`).toBe(true);
      expect(shape.safeParse(f.min - (f.krok ?? 1)).success, `${f.klic} pod min`).toBe(false);
      expect(shape.safeParse(f.max + (f.krok ?? 1)).success, `${f.klic} nad max`).toBe(false);
    }
  });
});

describe('vzorová data pro první spuštění', () => {
  it('nastaveni.example.yaml je platné a bez demo režimu', () => {
    expect(settings.vychozi.DEFAULT_VOLUME).toBe(75);
    expect(fs.readFileSync('data/nastaveni.example.yaml', 'utf8')).not.toMatch(/demo/i);
  });
  it('zarizeni.example.yaml neobsahuje žádné medvídky (ti přijdou párováním)', () => {
    expect(YAML.parse(fs.readFileSync('data/zarizeni.example.yaml', 'utf8'))).toEqual({ zarizeni: [] });
  });
});

describe('pomocníci', () => {
  it('maskSecret', () => {
    expect(maskSecret('sk-ant-api03-abcdefghijklmnopgAA')).toBe('sk-ant-…gAA');
    expect(maskSecret('short')).toBe('•••••');
    expect(maskSecret('')).toBe('');
  });
  it('wifiPassEnvKey', () => expect(wifiPassEnvKey('Dětské odd.')).toBe('WIFI_PASS_DETSKE_ODD'));
  it('nextDeviceId', () => expect(nextDeviceId(['hugo-01', 'hugo-02', 'hugo-04'])).toBe('hugo-03'));
});
