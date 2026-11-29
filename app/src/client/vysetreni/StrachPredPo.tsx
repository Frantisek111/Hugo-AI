import { ArrowRight, TrendingDown, TrendingUp } from 'lucide-react';
import { Badge, cn, TONE_SOFT, type Tone } from '../ui';
import { bodu, jeStrach, stitekStrachu, strachTon, zmenaStrachu, type StrachHodnota } from './model';

export interface StrachPredPoProps {
  pred: StrachHodnota;
  po: StrachHodnota;
  /** velky = detail dítěte, obri = prezentace na projektoru */
  velikost?: 'velky' | 'obri';
  /** vyšetření skončilo: už se na „po“ nečeká */
  konec?: boolean;
  className?: string;
}

const CISLO = { velky: 'text-5xl leading-none', obri: 'text-[9rem] leading-none' } as const;
const BOX = { velky: 'min-w-0 flex-1 gap-2 px-2 py-3', obri: 'min-w-[16rem] px-10 py-6' } as const;

function Cislo({ hodnota, popisek, velikost, cekam }: { hodnota: StrachHodnota; popisek: string; velikost: 'velky' | 'obri'; cekam?: boolean }) {
  const zname = jeStrach(hodnota);
  const ton: Tone = zname ? strachTon(hodnota) : 'neutral';
  return (
    <div className={cn('flex flex-col items-center rounded border text-center', TONE_SOFT[ton], BOX[velikost])}>
      <span className={cn('num font-semibold', CISLO[velikost])}>{zname ? hodnota : cekam ? '…' : '—'}</span>
      <span className={cn('font-medium', velikost === 'obri' ? 'text-3xl' : 'text-sm')}>{popisek}</span>
    </div>
  );
}

function veta(pred: StrachHodnota, po: StrachHodnota, konec: boolean): string {
  const z = zmenaStrachu(pred, po);
  if (z) {
    if (z.smer === 'dolu') return `Strach klesl o ${z.body} ${bodu(z.body)}${z.procenta != null ? ` (o ${z.procenta} %)` : ''}.`;
    if (z.smer === 'nahoru') return `Strach vzrostl o ${z.body} ${bodu(z.body)}. Stojí za to s dítětem ještě chvíli zůstat.`;
    return 'Strach se nezměnil.';
  }
  if (!jeStrach(pred) && !jeStrach(po)) return konec ? 'Strach se nepodařilo zjistit.' : 'Strach se zatím neměřil.';
  if (!jeStrach(po)) return konec ? 'Strach po vyšetření se nepodařilo zjistit.' : 'Čeká se na konec vyšetření.';
  return 'Strach před vyšetřením se nezjistil.';
}

/** Velká dvojice čísel „Strach před 4 → po 1“. Barva jen doplňuje číslo a slova, nikdy je nenahrazuje. */
export function StrachPredPo({ pred, po, velikost = 'velky', konec = false, className }: StrachPredPoProps) {
  const z = zmenaStrachu(pred, po);
  const Sipka = z?.smer === 'dolu' ? TrendingDown : z?.smer === 'nahoru' ? TrendingUp : ArrowRight;
  const obri = velikost === 'obri';
  const text = veta(pred, po, konec);
  return (
    <section aria-label="Strach před a po vyšetření" className={cn('flex flex-col gap-3', obri && 'items-center gap-6', className)}>
      <div className={cn('flex items-center', obri ? 'gap-8' : 'w-full max-w-sm gap-2 sm:gap-3')}>
        <Cislo hodnota={pred} popisek={obri ? 'před' : 'Před vyšetřením'} velikost={velikost} />
        <Sipka aria-hidden className={cn('shrink-0 text-text-muted', obri ? 'h-24 w-24' : 'h-6 w-6')} />
        <Cislo hodnota={po} popisek={obri ? 'po' : 'Po vyšetření'} velikost={velikost} cekam={!konec && jeStrach(pred)} />
      </div>
      <p role="status" className={cn(obri ? 'text-4xl' : 'font-medium')}>
        <span className="sr-only">Strach před {jeStrach(pred) ? pred : 'neznámý'}, po {jeStrach(po) ? po : 'neznámý'}, stupnice 0 až 5. </span>
        {text}
      </p>
      {!obri ? <p className="text-sm text-text-muted">Strach hlásí dítě samo na prstech 0 až 5, ptá se ho medvídek. 0 je žádný strach, 5 největší.</p> : null}
    </section>
  );
}

/** Malý štítek na kartě dítěte: „Strach 4 → 1“. Bez údaje se nezobrazí. */
export function StrachStitek({ pred, po, className }: { pred: StrachHodnota; po: StrachHodnota; className?: string }) {
  const text = stitekStrachu(pred, po);
  if (!text) return null;
  const rozhodujici = jeStrach(po) ? po : jeStrach(pred) ? pred : null;
  return <Badge tone={rozhodujici == null ? 'neutral' : strachTon(rozhodujici)} className={cn('num', className)}>{text}</Badge>;
}
