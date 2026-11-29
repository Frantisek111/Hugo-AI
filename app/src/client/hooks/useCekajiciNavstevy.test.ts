import { describe, expect, it } from 'vitest';
import type { Navsteva } from '@shared/vysetreni';
import { platnyKodDo } from '../screens/Navstevy/PozvankaDialog';
import { pocetCekajicich } from './useCekajiciNavstevy';

const n = (z: Partial<Navsteva>): Navsteva => ({
  id: 'n', zarizeni: '', nazev_zarizeni: '', oddeleni: 'Odběry', umisteni: '', vysetreni: 'odber', jazyk: 'cs',
  dite_jmeno: 'Ema', dite_vek: '6', zacatek: '', konec: null, faze_aktualni: null, casova_osa: [],
  strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false, stav: 'ceka', ...z,
});

describe('odznak Návštěvy v menu', () => {
  const seznam = [n({ id: 'a' }), n({ id: 'b', oddeleni: 'Kardiologie' }), n({ id: 'c', stav: 'probiha' })];

  it('počítá jen čekající, podle vybraného oddělení', () => {
    expect(pocetCekajicich(seznam, '')).toBe(2);
    expect(pocetCekajicich(seznam, 'Odběry')).toBe(1);
    expect(pocetCekajicich(seznam, 'Chirurgie')).toBe(0);
  });
});

describe('platnost kódu pro rodiče', () => {
  const ted = Date.parse('2026-11-29T10:00:00Z');

  it('jen pozvaný rodič s kódem, který ještě nevypršel', () => {
    expect(platnyKodDo({ pozvan: true, pripojen: false, vyprsi: '2026-11-29T12:00:00Z' }, ted)).toBe('2026-11-29T12:00:00Z');
    expect(platnyKodDo({ pozvan: true, pripojen: false, vyprsi: '2026-11-29T09:00:00Z' }, ted)).toBeNull();
    expect(platnyKodDo({ pozvan: false, pripojen: false, vyprsi: null }, ted)).toBeNull();
    expect(platnyKodDo(undefined, ted)).toBeNull();
  });
});
