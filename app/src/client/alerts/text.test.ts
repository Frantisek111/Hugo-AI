import { describe, expect, it } from 'vitest';
import { IKONY_UPOZORNENI, type Upozorneni } from '@shared/udalosti';
import { cekaNaPrevzeti, cekajiciNaPrevzeti } from './privolani';
import { IKONA_UPOZORNENI, ikonaUpozorneni, textUpozorneni } from './text';

const u = (z: Partial<Upozorneni>): Upozorneni => ({
  id: z.id ?? 'u1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'pokoj 12', cas: '2026-11-28T10:00:00.000Z',
  uroven: 'info', popis: 'p', citace: 'je mi zima', zdroj: 'medvidek', stav: 'nove', volat: false, eskalovano: false, ponechat: false, ...z,
});

describe('textUpozorneni: jeden text všude', () => {
  it('kratce, jinak vzkaz, jinak popis; nejvýš 60 znaků', () => {
    expect(textUpozorneni({ kratce: 'Chce deku, je mu zima', vzkaz: 'Je mu zima', popis: 'Dítě si stěžuje, že mu je zima na nohy, což je běžná potřeba' }))
      .toBe('Chce deku, je mu zima');
    expect(textUpozorneni({ vzkaz: 'Chce pít', popis: 'x' })).toBe('Chce pít');
    expect(textUpozorneni({ popis: 'b'.repeat(200) })).toHaveLength(60);
    expect(textUpozorneni({ popis: '' })).toBe('Podrobnosti v Upozornění');
  });

  it('každá ikona má Lucide komponentu; prosba bez ikony = „jine“, jinak null', () => {
    for (const k of IKONY_UPOZORNENI) expect(IKONA_UPOZORNENI[k]).toBeTruthy();
    expect(ikonaUpozorneni({ ikona: 'piti' })).toBe('piti');
    expect(ikonaUpozorneni({ prosba: true })).toBe('jine');
    expect(ikonaUpozorneni({})).toBeNull();
  });
});

describe('informace se nepočítají mezi nepřevzatá', () => {
  const info = u({ id: 'info', uroven: 'info' });
  const infoDup = u({ id: 'dup', uroven: 'dulezite', potlaceno: true });
  const dulezite = u({ id: 'dul', uroven: 'dulezite' });
  const volani = u({ id: 'vol', uroven: 'dulezite', volat: true });
  const prosba = u({ id: 'pro', uroven: 'info', volat: true, prosba: true, vzkaz: 'Chce deku' });
  const vyresene = u({ id: 'hot', uroven: 'dulezite', stav: 'vyreseno' });

  it('obyčejná informace (bez přivolání a prosby) nečeká na převzetí', () => {
    expect(cekaNaPrevzeti(info)).toBe(false);
    expect(cekaNaPrevzeti({ ...info, volat: undefined })).toBe(false);
    expect(cekaNaPrevzeti(infoDup)).toBe(false);
    expect(cekaNaPrevzeti(vyresene)).toBe(false);
  });

  it('důležité, přivolání a prosba dítěte ano (sestra tam jít musí)', () => {
    expect(cekaNaPrevzeti(dulezite)).toBe(true);
    expect(cekaNaPrevzeti(volani)).toBe(true);
    expect(cekaNaPrevzeti(prosba)).toBe(true);
  });

  it('počet pro odznak a „Nepřevzatá upozornění“', () => {
    expect(cekajiciNaPrevzeti([info, infoDup, dulezite, volani, prosba, vyresene]).map((x) => x.id).sort()).toEqual(['dul', 'pro', 'vol']);
  });
});
