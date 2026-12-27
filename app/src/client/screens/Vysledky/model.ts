/** Výsledky Centra. Zobrazíme jen úplnou odpověď pro právě vybraný rozsah. */
import { z } from 'zod';
import { Procedura, type Snapshot } from '@shared/schema';
import { platneRadkyVysledku, souhrnVysledku, type Vysledky, type VysledkyRadek } from '@shared/vysetreni';
import type { FiltrVysledku } from '../../api';
import { bodu, jeStrach } from '../../vysetreni/model';

export type Obdobi = Vysledky['obdobi'];
export const OBDOBI: { id: Obdobi; label: string }[] = [
  { id: 'den', label: 'Dnes' },
  { id: 'tyden', label: '7 dní' },
  { id: 'mesic', label: '30 dní' },
  { id: 'vse', label: 'Vše' },
];
export const jeObdobi = (v: string | null): v is Obdobi => OBDOBI.some((o) => o.id === v);

/** Prázdná volba se v adrese vynechává. Odkaz nesmí tiše rozšířit výběr. */
export function platnyOdkazVysledku(params: URLSearchParams): boolean {
  const klice = new Set<string>();
  for (const [klic, hodnota] of params) {
    if (klice.has(klic) || !hodnota.trim()) return false;
    klice.add(klic);
    if (klic === 'obdobi' && jeObdobi(hodnota)) continue;
    if (klic === 'vysetreni' && Procedura.safeParse(hodnota).success) continue;
    if (klic === 'oddeleni' && hodnota.length <= 80) continue;
    return false;
  }
  return true;
}

const Cislo = z.number().finite().nullable();
const Odpoved = z.object({
  obdobi: z.enum(['den', 'tyden', 'mesic', 'vse']),
  pocet_vysetreni: z.number().int().nonnegative(),
  pocet_s_merenim: z.number().int().nonnegative(),
  prumer_pred: Cislo, prumer_po: Cislo, snizeni_body: Cislo, snizeni_procent: Cislo,
  radky: z.custom<VysledkyRadek[]>(platneRadkyVysledku),
}).strict();

/** Období určuje čas Centra. Jen správce smí číst všechna oddělení (null). */
export function overitVysledky(data: unknown, filtr: FiltrVysledku, povolena: readonly string[] | null): Vysledky | null {
  const odpoved = Odpoved.safeParse(data);
  if (!odpoved.success) return null;
  const v = odpoved.data;
  if (v.obdobi !== filtr.obdobi || v.radky.some((r) =>
    (povolena !== null && (!r.oddeleni || !povolena.includes(r.oddeleni))) || (filtr.oddeleni && r.oddeleni !== filtr.oddeleni)
    || (filtr.vysetreni && r.vysetreni !== filtr.vysetreni))) return null;

  const souhrn = souhrnVysledku(v.radky);
  for (const klic of Object.keys(souhrn) as (keyof typeof souhrn)[]) {
    if (v[klic] !== souhrn[klic]) return null;
  }
  // Rozdílné časové posuny v ISO nelze porovnávat jako text.
  return { ...v, radky: [...v.radky].sort((a, b) => Date.parse(b.cas) - Date.parse(a.cas)) };
}

export const NA_STRANKU = 40;

/** Tabulka i graf používají tentýž výřez. Souhrn a CSV mají vždy celý výběr. */
export function strankaVysledku(radky: readonly VysledkyRadek[], strana: number) {
  const zacatek = strana * NA_STRANKU;
  const vyrez = radky.slice(zacatek, zacatek + NA_STRANKU);
  return {
    radky: vyrez,
    od: vyrez.length ? zacatek + 1 : 0,
    do: zacatek + vyrez.length,
    predchozi: strana > 0,
    dalsi: zacatek + vyrez.length < radky.length,
  };
}

const jednoMisto = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
export const cislo = (n: number | null) => (n == null ? '—' : jednoMisto.format(n));

/** „1 bod“, „3 body“, „2,4 bodu“ */
export const bodyText = (n: number) => `${jednoMisto.format(n)} ${Number.isInteger(n) ? bodu(n) : 'bodu'}`;

/** Hlavní číslo stránky. Zvýšení strachu se nesmí tvářit jako snížení. */
export function snizeni(v: Pick<Vysledky, 'snizeni_body' | 'snizeni_procent'>): { nadpis: string; hodnota: string; doplnek: string } {
  const { snizeni_body: body, snizeni_procent: procent } = v;
  if (body == null) return { nadpis: 'Změna strachu', hodnota: '—', doplnek: 'Chybí dvojice hodnocení.' };
  if (body === 0) return { nadpis: 'Změna strachu', hodnota: 'beze změny', doplnek: 'Po zaokrouhlení jsou průměry stejné.' };
  const nadpis = body > 0 ? 'Snížení strachu' : 'Zvýšení strachu';
  return {
    nadpis,
    hodnota: `o ${bodyText(Math.abs(body))}`,
    doplnek: !procent ? 'Rozdíl mezi průměry.' : `Po vyšetření děti uváděly v průměru o ${jednoMisto.format(Math.abs(procent))} % ${body > 0 ? 'méně' : 'více'} bodů než před ním.`,
  };
}

/** Porovnáváme dvě odpovědi v téže návštěvě. Nula je hodnocení, chybějící odpověď není nula. */
export function rozdeleni(radky: VysledkyRadek[]) {
  const pocty = { nizsi: 0, stejne: 0, vyssi: 0, neuplne: 0 };
  for (const { pred, po } of radky) {
    if (!jeStrach(pred) || !jeStrach(po)) pocty.neuplne++;
    else if (po < pred) pocty.nizsi++;
    else if (po > pred) pocty.vyssi++;
    else pocty.stejne++;
  }
  return pocty;
}

/** Sloupec „Změna“ v tabulce: o kolik se strach pohnul. Slovy, ať znaménko nemate. */
export function zmenaText(pred: number | null, po: number | null): string {
  if (!jeStrach(pred) || !jeStrach(po)) return '—';
  if (pred === po) return 'beze změny';
  return `${pred > po ? 'klesl' : 'stoupl'} o ${Math.abs(pred - po)}`;
}

/** Do grafu jdou návštěvy s aspoň jednou hodnotou, od nejstaršího vyšetření. */
export function dataGrafu(radky: VysledkyRadek[]): VysledkyRadek[] {
  return radky.filter((r) => jeStrach(r.pred) || jeStrach(r.po)).sort((a, b) => Date.parse(a.cas) - Date.parse(b.cas));
}

const zkratit = (s: string, max: number) => (s.length > max ? `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…` : s);

/** Popisek pod sloupci na dva řádky: „Ema“ / „6 let“, „Dítě“ / „28.11. 10:42“. Celý text je v bublině a v tabulce. */
export function dvaRadky(popisek: string, maxZnaku: number): [string, string] {
  const anonym = /^(Dítě)\s+(\d.*)$/.exec(popisek);
  if (anonym) return [anonym[1], zkratit(anonym[2], maxZnaku)];
  const i = popisek.lastIndexOf(', ');
  return i < 0 ? [zkratit(popisek, maxZnaku), ''] : [zkratit(popisek.slice(0, i), maxZnaku), zkratit(popisek.slice(i + 2), maxZnaku)];
}

export const MIN_SKUPINA = 92;
export const MAX_SKUPINA = 168;

/** Šířka místa pro jedno dítě: vyplní dostupnou šířku, ale nikdy tak úzké, aby se popisky slily (pak se posouvá). */
export const sirkaSkupiny = (dostupna: number, pocet: number) =>
  pocet === 0 ? MIN_SKUPINA : Math.min(MAX_SKUPINA, Math.max(MIN_SKUPINA, Math.floor(dostupna / pocet)));

/** Sloupec s kulatým koncem (4 px) a rovnou patou na ose. */
export function cestaSloupce(x: number, y: number, sirka: number, vyska: number, polomer = 4): string {
  const r = Math.max(0, Math.min(polomer, vyska, sirka / 2));
  return `M${x} ${y + vyska}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + sirka - r}Q${x + sirka} ${y} ${x + sirka} ${y + r}V${y + vyska}Z`;
}

const datumCasKratce = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export function kdy(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : datumCasKratce.format(d);
}

/** Změní se, když se u aktivní návštěvy pohne strach, souhrn nebo začne a skončí: pak se výsledky načtou znovu. */
export function podpisNavstev(navstevy: Snapshot['navstevy']): string {
  return JSON.stringify(Object.values(navstevy ?? {}).map((n) => [
    n.id, n.oddeleni, n.vysetreni, n.jazyk, n.dite_jmeno, n.dite_vek, n.anonymizovano,
    n.strach?.pred, n.strach?.po, n.souhrn?.cas, n.konec,
  ]));
}
