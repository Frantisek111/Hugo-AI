/** Výsledky vyšetření s medvídkem. Oba průměry počítáme ze stejných návštěv. */
import { JAZYK_POPIS } from '../../shared/protokol.js';
import { PROCEDURA_POPIS, type Procedura } from '../../shared/schema.js';
import { souhrnVysledku, type Navsteva, type Vysledky, type VysledkyRadek } from '../../shared/vysetreni.js';
import { csvTabulka } from '../csv.js';

export type Obdobi = Vysledky['obdobi'];

/** den = dnes, týden = posledních 7 dní, měsíc = posledních 30 dní (včetně dneška, místní čas počítače) */
const DNI_ZPET: Record<Obdobi, number | undefined> = { den: 0, tyden: 6, mesic: 29, vse: undefined };

export function zacatekObdobi(obdobi: Obdobi, ted: number): number | undefined {
  const zpet = DNI_ZPET[obdobi];
  if (zpet === undefined) return undefined;
  const d = new Date(ted);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - zpet).getTime();
}

export interface Filtr { od?: number; do?: number; oddeleni?: string; vysetreni?: string; zarizeni?: string }

export function odpovidaFiltru(n: Readonly<Navsteva>, f: Filtr): boolean {
  if ((f.oddeleni && n.oddeleni !== f.oddeleni) || (f.vysetreni && n.vysetreni !== f.vysetreni)
    || (f.zarizeni && n.zarizeni !== f.zarizeni)) return false;
  if (f.od === undefined && f.do === undefined) return true;
  const cas = Date.parse(n.zacatek);
  return (f.od === undefined || cas >= f.od) && (f.do === undefined || cas <= f.do);
}

export function filtrovat(navstevy: Navsteva[], f: Filtr): Navsteva[] {
  return navstevy.filter((n) => odpovidaFiltru(n, f));
}

const dve = (n: number) => String(n).padStart(2, '0');
const hodiny = (d: Date) => `${dve(d.getHours())}:${dve(d.getMinutes())}`;
const roky = (vek: number) => (vek === 1 ? 'rok' : vek >= 2 && vek <= 4 ? 'roky' : 'let');

/** „Ema, 6 let"; bez jména (nebo po anonymizaci) „Dítě 28.11. 10:42" */
function popisek(n: Navsteva): string {
  if (n.anonymizovano || !n.dite_jmeno) {
    const d = new Date(n.zacatek);
    return `Dítě ${d.getDate()}.${d.getMonth() + 1}. ${hodiny(d)}`;
  }
  return n.dite_vek ? `${n.dite_jmeno}, ${n.dite_vek} ${roky(Number(n.dite_vek))}` : n.dite_jmeno;
}

// Starší záznamy mohou mít neúplná data. Nula je platné hodnocení na stupnici 0–5.
const hodnoceni = (n: number | null) => n != null && Number.isInteger(n) && n >= 0 && n <= 5 ? n : null;

const radek = (n: Navsteva): VysledkyRadek => ({
  navsteva: n.id, popisek: popisek(n), vysetreni: n.vysetreni, oddeleni: n.oddeleni, jazyk: n.jazyk, cas: n.zacatek,
  pred: hodnoceni(n.strach?.pred), po: hodnoceni(n.strach?.po), souhrn: n.anonymizovano ? null : n.souhrn?.text ?? null,
});

export function sestavitVysledky(navstevy: Navsteva[], obdobi: Obdobi): Vysledky {
  // Návštěvy bez výkonu zůstávají v knize, do srovnání vyšetření ani do CSV nepatří.
  const radky = navstevy.filter((n) => n.vysetreni && Object.hasOwn(PROCEDURA_POPIS, n.vysetreni))
    .sort((a, b) => Date.parse(b.zacatek) - Date.parse(a.zacatek)).map(radek);
  return { obdobi, radky, ...souhrnVysledku(radky) };
}

export function vysledkyCsv(radky: VysledkyRadek[]): string {
  const datum = (iso: string) => {
    const d = new Date(iso);
    return `${dve(d.getDate())}.${dve(d.getMonth() + 1)}.${d.getFullYear()} ${hodiny(d)}`;
  };
  return csvTabulka(
    ['Datum a čas', 'Dítě', 'Vyšetření', 'Oddělení', 'Jazyk', 'Strach před', 'Strach po', 'Snížení', 'Předání pro sestru'],
    radky.map((r) => [
      datum(r.cas), r.popisek, PROCEDURA_POPIS[r.vysetreni as Procedura] ?? r.vysetreni, r.oddeleni, JAZYK_POPIS[r.jazyk] ?? r.jazyk,
      r.pred, r.po, r.pred === null || r.po === null ? null : r.pred - r.po, r.souhrn,
    ]),
  );
}
