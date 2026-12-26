import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Upozorneni } from '@shared/udalosti';
import { ukazOznameni } from './oznameni';
import { cekajiciPrivolani, hladinaZvuku, popisMedvidka, probihajiciPrivolani } from './privolani';

const puvodni: Upozorneni = {
  id: 'puvodni', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'pokoj 12', cas: '2026-11-28T10:00:00.000Z',
  uroven: 'nalehave', popis: 'Přijďte na kontrolu', citace: 'Chci maminku', zdroj: 'medvidek',
  kratce: 'Chce maminku', vzkaz: 'Přivolejte rodiče', predchozi: true, stav: 'nove', volat: true, eskalovano: false, ponechat: false,
};
const aktualni = { ...puvodni, id: 'nova', predchozi: undefined, umisteni: 'pokoj 25' };

describe('přivolání po vrácení medvídka', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ponechá původní místo. Dítě a věk patří jen k aktuálnímu přivolání', () => {
    const dite = { CHILD_NAME: 'Anička', CHILD_AGE: '7' };
    expect(popisMedvidka(puvodni, dite)).toBe('Dřívější návštěva – Medvídek Bruno (původně pokoj 12)');
    expect(popisMedvidka({ ...puvodni, umisteni: '' }, dite)).toBe('Dřívější návštěva – Medvídek Bruno');
    expect(popisMedvidka({ ...puvodni, neurcene: true }, dite)).toBe('Návštěva neověřena – Medvídek Bruno');
    expect(popisMedvidka(aktualni, dite)).toBe('Medvídek Bruno (pokoj 25, Anička, 7 let)');
  });

  it.each([true, false])('obě volání zvoní samostatně, zamčeno %s', (zamceno) => {
    const hluk = [aktualni, { ...puvodni, eskalovano: true }];
    const cekaji = cekajiciPrivolani(hluk, zamceno);
    expect(cekaji.map((u) => u.id)).toEqual(['puvodni', 'nova']);
    expect(hladinaZvuku(cekaji)).toBe('eskalace');
    const potom = [aktualni, { ...puvodni, stav: 'jde' as const }];
    expect(probihajiciPrivolani(potom, zamceno).map((u) => u.id)).toEqual(['puvodni']);
    expect(hladinaZvuku(cekajiciPrivolani(potom, zamceno))).toBe('nalehave');
  });

  it('oznámení mimo Centrum neobsahují osobní údaje, místnost ani volný text', () => {
    const zpravy: { nadpis: string; parametry: NotificationOptions }[] = [];
    vi.stubGlobal('Notification', class {
      static permission = 'granted';
      constructor(nadpis: string, parametry: NotificationOptions) { zpravy.push({ nadpis, parametry }); }
    });
    for (const u of [puvodni, aktualni, { ...puvodni, domov: true }]) ukazOznameni(u);
    expect(zpravy.map((z) => z.nadpis)).toEqual([
      expect.stringContaining('dřívější návštěvy'), expect.stringContaining('Přivolání sestry'), expect.stringContaining('z domova'),
    ]);
    for (const { nadpis, parametry } of zpravy) {
      expect(parametry.requireInteraction).toBe(true);
      for (const udaj of [puvodni.nazev_zarizeni, puvodni.umisteni, aktualni.umisteni, puvodni.citace, puvodni.popis, puvodni.kratce!, puvodni.vzkaz!]) {
        expect(nadpis + parametry.body).not.toContain(udaj);
      }
    }
  });
});
