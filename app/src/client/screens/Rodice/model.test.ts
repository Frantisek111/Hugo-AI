import { describe, expect, it } from 'vitest';
import type { PrehledDomova, UcetRodiceSestra, Zapujcka } from '@shared/domov';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { ceskyDen, popisUctu, pristupRodicu, proRodinu, rozpis, stejnaRodina } from './model';

const ucet = (id: string, dite: string, zarizeni: string | null, oddeleni = 'Odběry'): UcetRodiceSestra => ({
  id, dite, jmeno: 'Tereza Dvořáková', oddeleni, zarizeni, pripojen: true, aktivace_do: null, revize: 'r' + id, vytvoreno: '2026-03-26T08:00:00Z',
});
const zapujcka = (u: UcetRodiceSestra, den: string, nazev: string): Zapujcka => ({
  oddeleni: u.oddeleni, ucet: u.id, nazev, jmeno: u.jmeno, dite: u.dite, den, do: den + 'T21:59:59Z', od: u.vytvoreno,
  pripraven: true, online: true, vyprsela: den < '2026-03-29',
});
const ucty = [ucet('a', 'Alžběta', 'm1'), ucet('b', 'Žofie', 'm2'), ucet('c', 'Jakub', null), ucet('d', 'Míša', null, 'EKG')];
const stav: PrehledDomova = {
  ucty, pristup: 'pripojeno', dnes: '2026-03-29', vychoziDo: '2026-04-12',
  zapujcky: { m1: zapujcka(ucty[0], '2026-03-29', 'Bruno'), m2: zapujcka(ucty[1], '2026-03-28', 'Hnědáček') },
};

describe('Přehled zápůjček', () => {
  it('nejdřív nabídne vrácení po termínu, zachová datum i v den změny času a nerozbije pořadí zdroje', () => {
    const { zapujcene, bezMedvidka } = rozpis(stav, 'Odběry', '');
    expect(zapujcene.map((r) => r.ucet.id)).toEqual(['b', 'a']);
    expect(bezMedvidka.map((r) => r.ucet.id)).toEqual(['c']);
    expect(ucty[0].id).toBe('a');
    expect(ceskyDen(stav.dnes)).toBe('29. 3. 2026');
  });
  it('hledá napříč jmény i názvem medvídka a respektuje vybrané oddělení', () => {
    expect(rozpis(stav, '', 'zof dvor hne').zapujcene.map((r) => r.ucet.id)).toEqual(['b']);
    expect(rozpis(stav, 'Odběry', 'misa').bezMedvidka).toEqual([]);
    expect(rozpis(stav, '', 'misa').bezMedvidka[0].ucet.id).toBe('d');
  });
  it('u stejných jmen ukáže čas založení i při potvrzení, aniž by slučoval účty', () => {
    const druhy = { ...ucty[0], id: 'm', vytvoreno: '2026-03-19T13:00:00Z', zarizeni: null };
    const data = { ...stav, ucty: [...ucty, druhy] };
    const { zapujcene, bezMedvidka } = rozpis(data, '', 'alzbeta');
    expect(zapujcene[0].rozliseni).not.toEqual(bezMedvidka[0].rozliseni);
    expect(popisUctu(druhy, data)).toContain(bezMedvidka[0].rozliseni);
    expect(popisUctu(ucty[0], stav)).not.toContain('založen');
  });
  it('nepropojí řádek s cizím zařízením ani nenabídne druhou zápůjčku', () => {
    const zmena = { ...stav, zapujcky: { m1: stav.zapujcky.m2 } };
    const r = rozpis(zmena, '', 'alzbeta');
    expect(r.bezMedvidka).toEqual([]);
    expect(r.zapujcene[0].zapujcka).toBeUndefined();
    expect(rozpis(zmena, '', 'hneda').zapujcene).toEqual([]);
  });

  it('rozliší souběžně založené rodiny i při shodě času a začátku čísla účtu', () => {
    const a = ucet('1234abcd-eeee-4444-aaaa-123456789012', 'Daniel', null);
    const b = { ...a, id: '1234abcd-ffff-4444-aaaa-123456789012' };
    const data = { ...stav, ucty: [a, b] };
    expect(popisUctu(a, data)).not.toEqual(popisUctu(b, data));
    const { bezMedvidka } = rozpis(data, '', 'ffff');
    expect(bezMedvidka).toHaveLength(1);
    expect(popisUctu(b, data)).toContain(bezMedvidka[0].rozliseni);
    expect(bezMedvidka[0].rozliseni).not.toContain(b.revize);
  });
  it('přijme jen volné medvídky stejného oddělení v klidu a bez existující zápůjčky', () => {
    const medvidek = (id: string, oddeleni = 'Odběry', stav = 'klid') => ({
      device: { id, oddeleni, nazev: id, mac: '02:00:00:00:00:01' }, spojeni: { stav }, stav: 'online', vydan: false, vRozhovoru: false,
    } as PohledZarizeni);
    const dostupni = proRodinu([medvidek('m1'), medvidek('m3'), medvidek('m4', 'EKG'), medvidek('m5', 'Odběry', 'mluví'),
      { ...medvidek('m8'), device: { ...medvidek('m8').device, mac: '' } },
      { ...medvidek('m6'), vydan: true }, { ...medvidek('m7'), vRozhovoru: true }], 'Odběry', stav);
    expect(dostupni.map((p) => p.device.id)).toEqual(['m3']);
  });
  it('aktivační odpověď smí změnit revizi a přístup, nikdy údaje vybrané rodiny', () => {
    const puvodni = ucty[0];
    expect(stejnaRodina(puvodni, { ...puvodni, revize: 'nova', pripojen: false })).toBe(true);
    expect(stejnaRodina(puvodni, undefined)).toBe(false);
    for (const zmena of [{ id: 'b' }, { oddeleni: 'EKG' }, { jmeno: 'Tereza' }, { dite: 'Žofie' },
      { vytvoreno: '2026-03-26T08:01:00Z' }, { zarizeni: null }]) {
      expect(stejnaRodina(puvodni, { ...puvodni, ...zmena })).toBe(false);
    }
  });
  it('vypnutý nebo přerušený tunel neumožní vydávat kódy', () => {
    expect(pristupRodicu('odpojeno')).toBe(false);
    expect(pristupRodicu('vypnuto')).toBe(false);
    expect(pristupRodicu('zkouska')).toBe(true);
    expect(pristupRodicu('pripojeno')).toBe(true);
  });
});
