import { useId, useState } from 'react';
import { PujcitDomu } from '../../domov/PujcitDomu';
import { useZapujcky } from '../../domov/api';
import { ChevronDown, UserRoundPlus } from 'lucide-react';
import { videnoText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, cn, StatusDot } from '../../ui';
import { souhrnOstatnich, stavSlovem } from './model';
import { NastaveniOdkaz } from './NastaveniOdkaz';

/** Malá dlaždice volného medvídka (online, bez dítěte) s tlačítkem „Vydat“. */
export function VolnyMedvidek({ pohled, onVydat }: { pohled: PohledZarizeni; onVydat: () => void }) {
  const { device } = pohled;
  const stav = stavSlovem(pohled);
  const doma = Boolean(useZapujcky().zapujcky[device.id]);
  return (
    <li className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-surface-1 px-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate font-semibold">{device.nazev}</p>
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-text-muted">
          <StatusDot tone={stav.tone} text={stav.slovo} />
          {device.umisteni ? <span className="truncate">{device.umisteni}</span> : null}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <NastaveniOdkaz id={device.id} nazev={device.nazev} />
        {/* Hugo domů: zapůjčený medvídek se nevydává, ukáže štítek Doma */}
        <PujcitDomu zarizeni={device.id} nazev={device.nazev} kompaktni />
        {!doma ? (
          <Button className="min-h-11 shrink-0" icon={<UserRoundPlus className="h-4 w-4" />} onClick={onVydat} aria-label={`Vydat: ${device.nazev}`}>
            Vydat
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** Offline, nespárovaní a medvídci s chybou: jen jeden řádek „2 offline“, po kliknutí seznam. */
export function OstatniRadek({ ostatni, now, onOtevrit }: { ostatni: PohledZarizeni[]; now: number; onOtevrit: (p: PohledZarizeni) => void }) {
  const [otevreno, setOtevreno] = useState(false);
  const seznamId = useId();
  if (ostatni.length === 0) return null;
  return (
    <section aria-label="Medvídci mimo provoz" className="rounded-lg border border-border bg-surface-1">
      <button
        type="button"
        aria-expanded={otevreno}
        aria-controls={seznamId}
        onClick={() => setOtevreno((o) => !o)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-text-muted hover:bg-surface-2"
      >
        <span className="flex items-center gap-2">
          <StatusDot tone="offline" />
          <span className="font-medium">{souhrnOstatnich(ostatni)}</span>
        </span>
        <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform duration-150', otevreno && 'rotate-180')} />
      </button>
      <ul id={seznamId} hidden={!otevreno} className="m-0 list-none divide-y divide-border border-t border-border p-0">
          {ostatni.map((p) => {
            const stav = stavSlovem(p);
            return (
              <li key={p.device.id}>
                <button type="button" onClick={() => onOtevrit(p)} className="flex min-h-11 w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-left text-sm hover:bg-surface-2">
                  <span className="font-medium">{p.device.nazev}</span>
                  <StatusDot tone={stav.tone} text={stav.slovo} />
                  {p.device.umisteni ? <span className="text-text-muted">{p.device.umisteni}</span> : null}
                  {p.stav === 'offline' && p.videnoNaposled ? <span className="text-text-muted">naposledy {videnoText(p, now)}</span> : null}
                </button>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
