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

/** Při shodných jménech může být stejný i čas vytvoření. Rozlišuje je veřejné číslo účtu, nikoli kód nebo revize. */
function rozliseniUctu(ucty: UcetRodiceSestra[]) {
  const jmena = new Map<string, number>();
  const cisla = new Map<string, number>();
  const zacatek = (u: UcetRodiceSestra) => u.id.slice(0, 8).toUpperCase();
  for (const u of ucty) {
    jmena.set(shoda(u), (jmena.get(shoda(u)) ?? 0) + 1);
    cisla.set(zacatek(u), (cisla.get(zacatek(u)) ?? 0) + 1);
  }
  return (u: UcetRodiceSestra) => {
    if ((jmena.get(shoda(u)) ?? 0) < 2) return undefined;
    const cislo = cisla.get(zacatek(u)) === 1 ? zacatek(u) : u.id.toUpperCase();
    return 'Účet ' + cislo + ' · založen ' + datumCas(u.vytvoreno);
  };
}

export function popisUctu(u: UcetRodiceSestra, stav: PrehledDomova) {
  return [u.jmeno, u.dite, u.oddeleni, rozliseniUctu(stav.ucty)(u)].filter(Boolean).join(' · ');
}

/** Stejné číslo samo o sobě nestačí k přiřazení pozdější odpovědi k rodině v otevřeném okně. */
export function stejnaRodina(puvodni: UcetRodiceSestra, ted: UcetRodiceSestra | undefined) {
  return ted?.id === puvodni.id && ted.oddeleni === puvodni.oddeleni && ted.jmeno === puvodni.jmeno
    && ted.dite === puvodni.dite && ted.vytvoreno === puvodni.vytvoreno && ted.zarizeni === puvodni.zarizeni;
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
  const rozlisit = rozliseniUctu(stav.ucty);
  for (const ucet of stav.ucty) {
    if (oddeleni && ucet.oddeleni !== oddeleni) continue;
    const z = ucet.zarizeni && stav.zapujcky[ucet.zarizeni];
    // Chybějící údaje nesmějí změnit zápůjčku na nabídku dalšího medvídka.
    const zapujcka = z && z.ucet === ucet.id && z.oddeleni === ucet.oddeleni ? z : undefined;
    const rozliseni = rozlisit(ucet);
    if (!obsahuje(ucet.jmeno, ucet.dite, ucet.oddeleni, zapujcka?.nazev ?? '', rozliseni ?? '')) continue;
    (ucet.zarizeni ? zapujcene : bezMedvidka).push({ ucet, zapujcka, rozliseni });
  }
  const jmeno = (a: Radek, b: Radek) => a.ucet.dite.localeCompare(b.ucet.dite, 'cs') || a.ucet.jmeno.localeCompare(b.ucet.jmeno, 'cs');
  // První jsou neověřené a zpožděné zápůjčky, pak nejbližší termíny vrácení.
  zapujcene.sort((a, b) => (a.zapujcka?.den ?? '').localeCompare(b.zapujcka?.den ?? '') || jmeno(a, b));
  bezMedvidka.sort(jmeno);
  return { zapujcene, bezMedvidka };
}

export function proRodinu(pohledy: PohledZarizeni[], oddeleni: string, stav: PrehledDomova) {
  return pohledy.filter((p) => oddeleni && p.device.oddeleni === oddeleni && p.device.mac
    && !Object.hasOwn(stav.zapujcky, p.device.id) && lzeVydat(p))
    .sort((a, b) => a.device.nazev.localeCompare(b.device.nazev, 'cs', { numeric: true }));
}
