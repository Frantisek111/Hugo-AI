import type { PrehledDomova, UcetRodiceSestra, Zapujcka } from '@shared/domov';
import { lzeVydat, type PohledZarizeni } from '../../lib/zarizeni';
import { datumCas } from '../../lib/format';
import { hledani } from '../Navstevy/model';

export interface Radek {
  ucet: UcetRodiceSestra;
  zapujcka?: Zapujcka;
  rozliseni?: string;
}

const shoda = (u: UcetRodiceSestra) => JSON.stringify([u.jmeno, u.dite, u.oddeleni]).normalize('NFC').toLocaleLowerCase('cs');

export function popisUctu(u: UcetRodiceSestra, stav: PrehledDomova) {
  const stejny = stav.ucty.some((v) => v.id !== u.id && shoda(v) === shoda(u));
  return [u.jmeno, u.dite, u.oddeleni, stejny && 'Účet založen ' + datumCas(u.vytvoreno)].filter(Boolean).join(' · ');
}

export function pristupRodicu(stav: PrehledDomova['pristup']) {
  return stav === 'pripojeno' || stav === 'zkouska';
}

/** Domov i klient používají místní kalendář Centra, i když má telefon jiné časové pásmo. */
export function ceskyDen(den: string) {
  const [rok, mesic, d] = den.split('-');
  return Number(d) + '. ' + Number(mesic) + '. ' + rok;
}

export function rozpis(stav: PrehledDomova, oddeleni: string, dotaz: string) {
  const { obsahuje } = hledani(dotaz);
  const zapujcene: Radek[] = [];
  const bezMedvidka: Radek[] = [];
  const pocty = new Map<string, number>();
  for (const u of stav.ucty) pocty.set(shoda(u), (pocty.get(shoda(u)) ?? 0) + 1);
  for (const ucet of stav.ucty) {
    if (oddeleni && ucet.oddeleni !== oddeleni) continue;
    const z = ucet.zarizeni && stav.zapujcky[ucet.zarizeni];
    // Chybějící údaje nesmějí změnit zápůjčku na nabídku dalšího medvídka.
    const zapujcka = z && z.ucet === ucet.id && z.oddeleni === ucet.oddeleni ? z : undefined;
    if (!obsahuje(ucet.jmeno, ucet.dite, ucet.oddeleni, zapujcka?.nazev ?? '')) continue;
    const rozliseni = pocty.get(shoda(ucet))! > 1 ? 'Účet založen ' + datumCas(ucet.vytvoreno) : undefined;
    (ucet.zarizeni ? zapujcene : bezMedvidka).push({ ucet, zapujcka, rozliseni });
  }
  const jmeno = (a: Radek, b: Radek) => a.ucet.dite.localeCompare(b.ucet.dite, 'cs') || a.ucet.jmeno.localeCompare(b.ucet.jmeno, 'cs');
  // První jsou neověřené a zpožděné zápůjčky, pak nejbližší termíny vrácení.
  zapujcene.sort((a, b) => (a.zapujcka?.den ?? '').localeCompare(b.zapujcka?.den ?? '') || jmeno(a, b));
  bezMedvidka.sort(jmeno);
  return { zapujcene, bezMedvidka };
}

export function proRodinu(pohledy: PohledZarizeni[], oddeleni: string, stav: PrehledDomova) {
  return pohledy.filter((p) => p.device.oddeleni === oddeleni && !stav.zapujcky[p.device.id] && lzeVydat(p))
    .sort((a, b) => a.device.nazev.localeCompare(b.device.nazev, 'cs', { numeric: true }));
}
