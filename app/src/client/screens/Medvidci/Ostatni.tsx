import { useId, useState } from 'react';
import { ChevronDown, UserRoundPlus } from 'lucide-react';
import { duvodNedostupnosti, videnoText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, cn, StatusDot } from '../../ui';
import { souhrnOstatnich, stavSlovem } from './model';
import { NastaveniOdkaz } from './NastaveniOdkaz';

/** Malá dlaždice volného medvídka (online, bez dítěte) s tlačítkem „Vydat“. */
export function VolnyMedvidek({ pohled, onVydat, spojeno }: { pohled: PohledZarizeni; onVydat: () => void; spojeno: boolean }) {
  const { device } = pohled;
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface-1 px-4 py-3">
      <div className="min-w-0">
        <p className="font-semibold [overflow-wrap:anywhere]">{device.nazev}</p>
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-text-muted">
          <StatusDot tone={spojeno ? 'ok' : 'offline'} text={spojeno ? 'Volný' : 'Bez spojení'} />
          <span className="[overflow-wrap:anywhere]">{device.umisteni || device.oddeleni}</span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <NastaveniOdkaz id={device.id} nazev={device.nazev} />
        <Button className="min-h-11 shrink-0" disabled={!spojeno} icon={<UserRoundPlus className="h-4 w-4" />} onClick={onVydat} aria-label={`Vydat: ${device.nazev}`}>
          Vydat
        </Button>
      </div>
    </li>
  );
}

/** Ostatní medvídci zůstávají dohledatelní včetně konkrétního důvodu nedostupnosti. */
export function OstatniRadek({ ostatni, now, onOtevrit, spojeno, rozbalit = false }: { ostatni: PohledZarizeni[]; now: number; onOtevrit: (p: PohledZarizeni) => void; spojeno: boolean; rozbalit?: boolean }) {
  const [otevreno, setOtevreno] = useState(rozbalit);
  const seznamId = useId();
  if (ostatni.length === 0) return null;
  return (
    <section aria-label="Medvídci, které zatím nelze vydat" className="rounded-lg border border-border bg-surface-1">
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
                  <span className="font-medium [overflow-wrap:anywhere]">{p.device.nazev}</span>
                  <StatusDot tone={spojeno ? stav.tone : 'offline'} text={duvodNedostupnosti(p, spojeno)} />
                  {p.device.umisteni ? <span className="text-text-muted [overflow-wrap:anywhere]">{p.device.umisteni}</span> : null}
                  {p.stav === 'offline' && p.videnoNaposled ? <span className="text-text-muted">naposledy {videnoText(p, now)}</span> : null}
                </button>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
