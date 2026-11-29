import { describe, expect, it } from 'vitest';
import { deviceToConfig } from './protokol';
import { jasNaProcenta, procentaNaJas } from './jas';

describe('jas LED: 0–100 % v aplikaci ↔ 0–255 v medvídkovi', () => {
  it('zaokrouhlení a meze', () => {
    expect([0, 1, 50, 99, 100].map(procentaNaJas)).toEqual([0, 3, 128, 252, 255]);
    expect([0, 3, 70, 128, 255].map(jasNaProcenta)).toEqual([0, 1, 27, 50, 100]);
    expect(procentaNaJas(-5)).toBe(0);
    expect(procentaNaJas(140)).toBe(255);
    expect(jasNaProcenta(999)).toBe(100);
  });

  it('procenta → jas → procenta je pro každé procento stejné', () => {
    for (let p = 0; p <= 100; p++) expect(jasNaProcenta(procentaNaJas(p))).toBe(p);
  });

  it('config pro medvídka nese jas 0–255 z LED_BRIGHTNESS', () => {
    const d = {
      nazev: 'Bruno', CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: 'odber' as const, DEFAULT_VOLUME: 75, LED_BRIGHTNESS: procentaNaJas(50),
      LLM_MODEL: 'claude-haiku-5-5', VOICE_ID: 'daJ4gHLkIVFskWuoLuDX', VOICE_SPEED: 1, BARGE_IN: 1 as const, hlas_vlastni: false, oddeleni: '',
    };
    expect(deviceToConfig(d)).toMatchObject({ typ: 'config', jas: 128, hlasitost: 75, preruseni: true });
  });
});
