/**
 * Graf „před vs. po“: dva sloupce vedle sebe pro každé dítě, osa 0 až 5. Ručně kreslené SVG.
 * Osa Y stojí, sloupce se při mnoha dětech posouvají do strany. Hodnoty čte bublina (myš i klávesnice:
 * Tab do grafu, šipky mezi návštěvami). Zobrazené číslo odlišuje nulu od chybějící hodnoty.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { PROCEDURA_POPIS, type Procedura } from '@shared/schema';
import type { VysledkyRadek } from '@shared/vysetreni';
import { cn } from '../../ui';
import { cestaSloupce, cislo, dvaRadky, kdy, sirkaSkupiny } from './model';

const VYSKA_PLOCHY = 240;
const NAD = 20;
const POD = 46;
const VYSKA = NAD + VYSKA_PLOCHY + POD;
const OSA_SIRKA = 52;
const SLOUPEC = 22;
const MEZERA = 6;
const BUBLINA_SIRKA = 208;
const HODNOTY = [0, 1, 2, 3, 4, 5];
const y = (h: number) => NAD + VYSKA_PLOCHY - (h / 5) * VYSKA_PLOCHY;

export const nazevVysetreni = (k: string) => PROCEDURA_POPIS[k as Procedura] ?? k;
const hodnota = (h: number | null) => (h == null ? 'nezměřeno' : cislo(h));

/** Jeden sloupcový pár patří buď konkrétní návštěvě, nebo skupině vyšetření bez vlastního data. */
export type SkupinaVysetreni = Pick<VysledkyRadek, 'vysetreni' | 'pred' | 'po' | 'popisek'> & { pocet: number };
type RadekGrafu = VysledkyRadek | SkupinaVysetreni;
const klic = (r: RadekGrafu) => 'navsteva' in r ? r.navsteva : r.vysetreni;
const popis = (r: RadekGrafu) => 'pocet' in r
  ? `${nazevVysetreni(r.vysetreni)}, počet vyšetření ${r.pocet}, průměrný strach`
  : `${r.popisek}, ${nazevVysetreni(r.vysetreni)}, ${kdy(r.cas)}, strach`;

export function Legenda() {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      <li className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-sm bg-graf-pred" />Strach před vyšetřením</li>
      <li className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-sm bg-graf-po" />Strach po vyšetření</li>
    </ul>
  );
}

function Sloupec({ x, h, trida }: { x: number; h: number | null; trida: string }) {
  const stred = x + SLOUPEC / 2;
  if (h == null) {
    return <text x={stred} y={y(0) - 6} textAnchor="middle" className="fill-text-muted text-[12px]">?</text>;
  }
  if (h === 0) {
    return (
      <>
        <rect x={x} y={y(0) - 3} width={SLOUPEC} height={3} className={trida} />
        <text x={stred} y={y(0) - 8} textAnchor="middle" className="fill-text text-[12px] font-semibold">0</text>
      </>
    );
  }
  return (
    <>
      <path d={cestaSloupce(x, y(h), SLOUPEC, y(0) - y(h))} className={trida} />
      <text x={stred} y={y(h) - 6} textAnchor="middle" className="num fill-text text-[12px] font-medium">{cislo(h)}</text>
    </>
  );
}

export function Graf({ radky }: { radky: VysledkyRadek[] | SkupinaVysetreni[] }) {
  const posuvnik = useRef<HTMLDivElement>(null);
  const skupiny = useRef<(SVGGElement | null)[]>([]);
  const [dostupna, setDostupna] = useState(600);
  const detail = useRef<HTMLDivElement>(null);
  const [aktivni, setAktivni] = useState<number | null>(null);
  const [fokusIndex, setFokusIndex] = useState<number | null>(null);
  const [klavesou, setKlavesou] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = posuvnik.current;
    if (!el) return;
    const zmerit = () => setDostupna(el.clientWidth);
    zmerit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(zmerit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const skupina = sirkaSkupiny(dostupna, radky.length);
  const sirka = Math.max(skupina * radky.length, dostupna);
  const maxZnaku = Math.floor((skupina - 6) / 7);
  const posledni = radky.length ? klic(radky[radky.length - 1]) : null;
  const nazev = radky.length && 'pocet' in radky[0]
    ? 'Průměrný strach před vyšetřením a po něm. Šipkami procházíte druhy vyšetření.'
    : 'Strach před vyšetřením a po něm. Šipkami procházíte návštěvy seřazené od nejstarší.';

  // při mnoha dětech je hned vidět nejnovější (vpravo)
  useEffect(() => {
    const el = posuvnik.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [posledni, skupina]);

  const naTabulatoru = Math.min(fokusIndex ?? radky.length - 1, radky.length - 1);

  function klavesa(e: KeyboardEvent, i: number) {
    let dalsi = i;
    if (e.key === 'ArrowRight') dalsi = Math.min(radky.length - 1, i + 1);
    else if (e.key === 'ArrowLeft') dalsi = Math.max(0, i - 1);
    else if (e.key === 'Home') dalsi = 0;
    else if (e.key === 'End') dalsi = radky.length - 1;
    else if (e.key === 'Escape') { setAktivni(null); return; }
    else return;
    e.preventDefault();
    skupiny.current[dalsi]?.focus();
  }

  const bublina = aktivni != null ? radky[aktivni] : undefined;
  // Na telefonu omezíme bublinu na viditelnou část grafu. Posuv nepřekresluje všechna měření.
  const sirkaBubliny = Math.min(BUBLINA_SIRKA, dostupna);
  useLayoutEffect(() => {
    const el = posuvnik.current;
    const okno = detail.current;
    if (!el || !okno || aktivni == null) return;
    const vpravo = (aktivni + 1) * skupina;
    const umistit = () => {
      const od = el.scrollLeft;
      const doX = od + dostupna - sirkaBubliny;
      const vedle = vpravo <= doX ? vpravo : vpravo - skupina - sirkaBubliny;
      okno.style.left = `${Math.max(od, Math.min(vedle, doX))}px`;
    };
    umistit();
    el.addEventListener('scroll', umistit);
    return () => el.removeEventListener('scroll', umistit);
  }, [aktivni, skupina, dostupna, sirkaBubliny]);

  return (
    <div className="flex">
      <svg width={OSA_SIRKA} height={VYSKA} aria-hidden className="shrink-0">
        <text transform={`translate(13 ${NAD + VYSKA_PLOCHY / 2}) rotate(-90)`} textAnchor="middle" className="fill-text-muted text-[12.5px] font-medium">
          Strach (0–5)
        </text>
        {HODNOTY.map((h) => (
          <text key={h} x={OSA_SIRKA - 10} y={y(h) + 4} textAnchor="end" className="num fill-text-muted text-[12px]">{h}</text>
        ))}
      </svg>
      <div ref={posuvnik} className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div className="relative" style={{ width: sirka }} onPointerLeave={() => setAktivni(klavesou)}>
          <svg width={sirka} height={VYSKA} role="group" aria-label={nazev} className="block">
            {HODNOTY.map((h) => (
              <line key={h} x1={0} x2={sirka} y1={y(h) + 0.5} y2={y(h) + 0.5} className={h === 0 ? 'stroke-border-strong' : 'stroke-border'} aria-hidden />
            ))}
            {radky.map((r, i) => {
              const x0 = i * skupina;
              const stred = x0 + skupina / 2;
              const [prvni, druhy] = dvaRadky(r.popisek, maxZnaku);
              return (
                <g
                  key={klic(r)}
                  ref={(el) => { skupiny.current[i] = el; }}
                  role="img"
                  tabIndex={i === naTabulatoru ? 0 : -1}
                  aria-label={`${popis(r)} před ${hodnota(r.pred)}, po ${hodnota(r.po)}`}
                  onFocus={() => { setFokusIndex(i); setKlavesou(i); setAktivni(i); }}
                  onBlur={() => { setKlavesou(null); setAktivni(null); }}
                  onPointerEnter={() => setAktivni(i)}
                  onPointerDown={() => setAktivni(i)}
                  onKeyDown={(e) => klavesa(e, i)}
                  className="outline-none"
                >
                  {/* celé místo dítěte je cíl pro myš; zvýraznění ukazuje, které čtete */}
                  <rect
                    x={x0 + 2}
                    y={4}
                    width={skupina - 4}
                    height={VYSKA - 6}
                    rx={4}
                    className={cn(aktivni === i ? 'fill-surface-3/50' : 'fill-transparent', klavesou === i && 'stroke-ring stroke-2')}
                  />
                  <Sloupec x={stred - SLOUPEC - MEZERA / 2} h={r.pred} trida="fill-graf-pred" />
                  <Sloupec x={stred + MEZERA / 2} h={r.po} trida="fill-graf-po" />
                  <text x={stred} y={y(0) + 19} textAnchor="middle" className="fill-text text-[12.5px]">{prvni}</text>
                  <text x={stred} y={y(0) + 35} textAnchor="middle" className="num fill-text-muted text-[12px]">{druhy}</text>
                </g>
              );
            })}
          </svg>
          {bublina ? (
            <div ref={detail} aria-hidden className="pointer-events-none absolute top-0 z-10 rounded border border-border bg-surface-1 px-3 py-2 text-sm shadow-float print:hidden" style={{ width: sirkaBubliny }}>
              <p className="break-words font-semibold">{'pocet' in bublina ? nazevVysetreni(bublina.vysetreni) : bublina.popisek}</p>
              <p className="text-text-muted">{'pocet' in bublina
                ? <>Počet vyšetření: <span className="num">{bublina.pocet}</span></>
                : <>{nazevVysetreni(bublina.vysetreni)}, <span className="num">{kdy(bublina.cas)}</span></>}</p>
              <p className="mt-1 flex items-center gap-2"><span className="h-[3px] w-3 bg-graf-pred" /><strong className="num">{hodnota(bublina.pred)}</strong><span className="text-text-muted">před</span></p>
              <p className="flex items-center gap-2"><span className="h-[3px] w-3 bg-graf-po" /><strong className="num">{hodnota(bublina.po)}</strong><span className="text-text-muted">po</span></p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
