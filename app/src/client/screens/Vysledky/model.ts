/** Stránka Výsledky: čistá logika (texty čísel, data grafu). Průměry počítá server, tady se nic nedopočítává. */
import type { Snapshot } from '@shared/schema';
import type { Vysledky, VysledkyRadek } from '@shared/vysetreni';
import { bodu, jeStrach } from '../../vysetreni/model';

export type Obdobi = Vysledky['obdobi'];
export const OBDOBI: { id: Obdobi; label: string }[] = [
  { id: 'den', label: 'Den' },
  { id: 'tyden', label: 'Týden' },
  { id: 'mesic', label: 'Měsíc' },
  { id: 'vse', label: 'Vše' },
];
export const jeObdobi = (v: string | null): v is Obdobi => OBDOBI.some((o) => o.id === v);

const jednoMisto = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
export const cislo = (n: number | null) => (n == null ? '—' : jednoMisto.format(n));

/** „1 bod“, „3 body“, „2,4 bodu“ */
export const bodyText = (n: number) => `${jednoMisto.format(n)} ${Number.isInteger(n) ? bodu(n) : 'bodu'}`;

/** Hlavní číslo stránky. Zvýšení strachu se nesmí tvářit jako snížení. */
export function snizeni(v: Pick<Vysledky, 'snizeni_body' | 'snizeni_procent'>): { nadpis: string; hodnota: string; doplnek: string } {
  const { snizeni_body: body, snizeni_procent: procent } = v;
  if (body == null) return { nadpis: 'Snížení strachu', hodnota: '—', doplnek: 'Zatím chybí vyšetření se strachem před i po.' };
  if (body === 0) return { nadpis: 'Změna strachu', hodnota: 'beze změny', doplnek: 'Průměr před a po je stejný.' };
  const nadpis = body > 0 ? 'Snížení strachu' : 'Zvýšení strachu';
  return {
    nadpis,
    hodnota: `o ${bodyText(Math.abs(body))}`,
    doplnek: procent == null ? 'V průměru na jedno vyšetření.' : `V průměru o ${jednoMisto.format(Math.abs(procent))} % ${body > 0 ? 'méně' : 'více'} než před vyšetřením.`,
  };
}

/** Sloupec „Změna“ v tabulce: o kolik se strach pohnul. Slovy, ať znaménko nemate. */
export function zmenaText(pred: number | null, po: number | null): string {
  if (!jeStrach(pred) || !jeStrach(po)) return '—';
  if (pred === po) return 'beze změny';
  return `${pred > po ? 'klesl' : 'stoupl'} o ${Math.abs(pred - po)}`;
}

/** Do grafu jdou děti s aspoň jednou hodnotou, od nejstaršího vyšetření (čte se zleva doprava). */
export function dataGrafu(radky: VysledkyRadek[]): VysledkyRadek[] {
  return radky.filter((r) => jeStrach(r.pred) || jeStrach(r.po)).sort((a, b) => a.cas.localeCompare(b.cas));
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

const datumCasKratce = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
export function kdy(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : datumCasKratce.format(d);
}

/** Změní se, když se u aktivní návštěvy pohne strach, souhrn nebo začne a skončí: pak se výsledky načtou znovu. */
export function podpisNavstev(navstevy: Snapshot['navstevy']): string {
  return Object.values(navstevy ?? {})
    .map((n) => `${n.id}:${n.strach.pred ?? ''}:${n.strach.po ?? ''}:${n.souhrn?.cas ?? ''}:${n.konec ?? ''}`)
    .sort()
    .join('|');
}
