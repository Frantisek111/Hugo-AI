import { PROCEDURA_POPIS, PROCEDURY } from '@shared/schema';
import type { Navsteva } from '@shared/vysetreni';
import { normalizovat } from '../../components/vydat/model';
import type { PohledZarizeni } from '../../lib/zarizeni';

export function vysetreniText(n: Navsteva): string {
  return PROCEDURA_POPIS[PROCEDURY.find((typ) => typ === n.vysetreni) || 'odber'];
}

const datum = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
const hodiny = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function pulnoc(ted: number, posun = 0): number {
  const d = new Date(ted);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + posun).getTime();
}

/** Počítáme kalendářní dny v místním čase, den změny času nemusí mít 24 hodin. */
export function termin(n: Navsteva, ted: number) {
  const iso = n.stav === 'ceka' ? n.planovano : n.zacatek;
  const cas = Date.parse(iso ?? '');
  if (!iso || !Number.isFinite(cas)) return null;
  const den = pulnoc(cas);
  const popis = den === pulnoc(ted) ? 'Dnes' : den === pulnoc(ted, 1) ? 'Zítra'
    : den === pulnoc(ted, -1) ? 'Včera' : datum.format(cas);
  return { iso, den: popis, cas: hodiny.format(cas) };
}

/** Dnešní termíny, návštěvy bez termínu, starší neuzavřené a potom budoucí. Neurčuje pořadí vyšetření. */
export function seraditCekajici(navstevy: readonly Navsteva[], ted: number): Navsteva[] {
  const dnes = pulnoc(ted);
  const zitra = pulnoc(ted, 1);
  const poradi = (n: Navsteva) => {
    const cas = Date.parse(n.planovano ?? '');
    if (!Number.isFinite(cas)) return [1, Date.parse(n.zacatek) || 0];
    if (cas < dnes) return [2, -cas];
    return [cas < zitra ? 0 : 3, cas];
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
