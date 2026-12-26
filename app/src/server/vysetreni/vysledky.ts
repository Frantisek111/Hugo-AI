/** Výsledky vyšetření s medvídkem. Oba průměry počítáme ze stejných návštěv. */
import { JAZYK_POPIS } from '../../shared/protokol.js';
import { PROCEDURA_POPIS, type Procedura } from '../../shared/schema.js';
import type { Navsteva, Vysledky, VysledkyRadek } from '../../shared/vysetreni.js';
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

export function filtrovat(navstevy: Navsteva[], f: Filtr): Navsteva[] {
  return navstevy.filter((n) => {
    const cas = Date.parse(n.zacatek);
    return (f.od === undefined || cas >= f.od) && (f.do === undefined || cas <= f.do)
      && (!f.oddeleni || n.oddeleni === f.oddeleni) && (!f.vysetreni || n.vysetreni === f.vysetreni)
      && (!f.zarizeni || n.zarizeni === f.zarizeni);
  });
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

const na1 = (x: number) => Math.round(x * 10) / 10;
const prumer = (cisla: number[]) => cisla.reduce((a, b) => a + b, 0) / cisla.length;

export function sestavitVysledky(navstevy: Navsteva[], obdobi: Obdobi): Vysledky {
  // Návštěvy bez výkonu zůstávají v knize, do srovnání vyšetření ani do CSV nepatří.
  const radky = navstevy.filter((n) => n.vysetreni && Object.hasOwn(PROCEDURA_POPIS, n.vysetreni))
    .sort((a, b) => b.zacatek.localeCompare(a.zacatek)).map(radek);
  const merene = radky.filter((r): r is VysledkyRadek & { pred: number; po: number } => r.pred !== null && r.po !== null);
  const zaklad = { obdobi, pocet_vysetreni: radky.length, pocet_s_merenim: merene.length, radky };
  if (!merene.length) return { ...zaklad, prumer_pred: null, prumer_po: null, snizeni_body: null, snizeni_procent: null };
  const pred = prumer(merene.map((r) => r.pred));
  const po = prumer(merene.map((r) => r.po));
  return {
    ...zaklad,
    prumer_pred: na1(pred),
    prumer_po: na1(po),
    // z čísel, která jsou vidět, ať „před minus po" na obrazovce sedí
    snizeni_body: na1(na1(pred) - na1(po)),
    snizeni_procent: pred === 0 ? null : Math.round(((pred - po) / pred) * 100),
  };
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
