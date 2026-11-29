import fs from 'node:fs';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { Device, FirmwareConfig, Settings } from './schema.js';

const settings = Settings.parse(YAML.parse(fs.readFileSync('data/nastaveni.example.yaml', 'utf8')));

describe('voice ID schema', () => {
  it('keeps legacy invalid IDs readable for the warning path', () => {
    const legacySettings = Settings.parse({
      ...settings,
      hlas_oddeleni: { Odběry: { voice_id: 'old-invalid-id', rychlost: 1 } },
      vychozi: { ...settings.vychozi, VOICE_ID: 'old-invalid-id' },
    });
    const legacyDevice = Device.parse({
      ...settings.vychozi,
      id: 'hugo-01', nazev: 'Bruno', oddeleni: 'Odběry', umisteni: '', poznamka: '',
      stav: 'offline', aktivita: 'klid', firmware_verze: '', posledni_aktivita: '', wifi_profil: '', pamet: [],
      VOICE_ID: 'old-invalid-id',
    });

    expect(legacySettings.hlas_oddeleni['Odběry']?.voice_id).toBe('old-invalid-id');
    expect(legacySettings.vychozi.VOICE_ID).toBe('old-invalid-id');
    expect(legacyDevice.VOICE_ID).toBe('old-invalid-id');
    expect(FirmwareConfig.shape.VOICE_ID.parse('old-invalid-id')).toBe('old-invalid-id');
  });
});
