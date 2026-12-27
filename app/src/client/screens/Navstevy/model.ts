import { PROCEDURA_POPIS, PROCEDURY } from '@shared/schema';
import type { Navsteva } from '@shared/vysetreni';
import { normalizovat } from '../../components/vydat/model';
import { denOddeleni, okamzikNavstevy, popisTerminu } from '../../lib/termin';
import type { PohledZarizeni } from '../../lib/zarizeni';

export function vysetreniText(n: Navsteva): string {
  return PROCEDURA_POPIS[PROCEDURY.find((typ) => typ === n.vysetreni) ?? ''];
}

export function termin(n: Navsteva, ted: number): { iso: string; den: string; cas: string; pasmo?: string } | null {
  const iso = n.stav === 'ceka' ? n.planovano : n.zacatek;
  const popis = popisTerminu(iso, ted);
  if (!iso || !popis) return null;
  const { den, cas, pasmo } = popis;
  return pasmo ? { iso, den, cas, pasmo } : { iso, den, cas };
}

/** Dnešní termíny, návštěvy bez termínu, starší neuzavřené a potom budoucí. Neurčuje pořadí vyšetření. */
export function seraditCekajici(navstevy: readonly Navsteva[], ted: number): Navsteva[] {
  const dnes = denOddeleni(ted);
  const poradi = (n: Navsteva) => {
    const cas = okamzikNavstevy(n.planovano);
    const den = cas === null ? null : denOddeleni(cas);
    if (cas === null || den === null || dnes === null) return [1, okamzikNavstevy(n.zacatek) ?? 0];
    if (den < dnes) return [2, -cas];
    return [den === dnes ? 0 : 3, cas];
  };
  return navstevy.map((n) => ({ n, p: poradi(n) }))
    .sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1] || a.n.dite_jmeno.localeCompare(b.n.dite_jmeno, 'cs'))
    .map(({ n }) => n);
}

/** Hledáme jen ve viditelných údajích, nikdy v přepisu, profilu nebo plánu dítěte. */
export function hledani(dotaz: string) {
  const slova = normalizovat(dotaz).split(/\s+/).filter(Boolean);
  function obsahuje(...pole: string[]) {
    if (!slova.length) return true;
    const text = normalizovat(pole.join(' '));
    return slova.every((s) => text.includes(s));
  }
  return {
    aktivni: slova.length > 0,
    obsahuje,
    navsteva: (n: Navsteva) => obsahuje(n.dite_jmeno, n.nazev_zarizeni, n.umisteni, n.oddeleni, vysetreniText(n)),
    medvidek: ({ device: d }: PohledZarizeni) => obsahuje(d.CHILD_NAME, d.nazev, d.umisteni, d.oddeleni, PROCEDURA_POPIS[d.PROCEDURE]),
  };
}
