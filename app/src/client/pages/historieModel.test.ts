import { expect, it } from 'vitest';
import { hodnotaPole, nazevPole } from './historieModel';

it('popíše změny výchozích hodnot, jednotek a přepínačů', () => {
  expect(nazevPole('vychozi.VOICE_SPEED')).toBe('Výchozí nastavení – Rychlost řeči');
  expect(hodnotaPole('vychozi.VOICE_SPEED', '0.95')).toBe('0,95 ×');
  expect(hodnotaPole('vychozi.PROCEDURE', 'ekg')).toBe('EKG');
  expect(hodnotaPole('LED_BRIGHTNESS', '255')).toBe('100 %');
  expect(hodnotaPole('upozorneni.ntfy_zapnuto', 'false')).toBe('Vypnuto');
  expect(hodnotaPole('jazyk', 'uk')).toBe('Ukrajinština');
});

it('zachová původní text, u citlivých polí skryje i staré nemaskované záznamy', () => {
  expect(hodnotaPole('nazev', 'true')).toBe('true');
  expect(hodnotaPole('wifi_profily', '[{"nazev":"Síť","ssid":"ABC"}]')).toBe('Síť – ABC');
  for (const klic of ['vychozi.CHILD_NAME', 'CHILD_AGE', 'WIFI_PASS_SIT', 'NTFY_TOPIC', 'pamet']) {
    expect(hodnotaPole(klic, 'původní hodnota')).toBe('Skryto');
  }
});
