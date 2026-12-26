import type { ReactNode } from 'react';
import { detiText, lzeVydat, stavVeVete, videnoText, vysetreniText, type PohledZarizeni } from '../../lib/zarizeni';
import { Card, StatusDot, cn } from '../../ui';
import { ChybaMedvidka } from '../../components/ChybaMedvidka';

export interface MrizkaProps {
  pohledy: PohledZarizeni[];
  pripojeno: boolean;
  now: number;
  vybraneId: string | null;
  onOtevrit: (p: PohledZarizeni) => void;
  akce: (p: PohledZarizeni) => ReactNode;
}

/** Kompaktní mřížka: totéž co řádek tabulky. Název otevře panel, akce jsou na jedno kliknutí. */
export function Mrizka({ pohledy, pripojeno, now, vybraneId, onOtevrit, akce }: MrizkaProps) {
  return (
    <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {pohledy.map((p) => (
        <li key={p.device.id} data-karta className="flex">
          <Card padding="none" className={cn('flex w-full flex-col', vybraneId === p.device.id && 'border-accent')}>
            <button
              type="button"
              data-zarizeni={p.device.id}
              onClick={() => onOtevrit(p)}
              className="flex flex-1 flex-col items-start gap-0.5 rounded-t-lg px-3 py-2.5 text-left transition-colors duration-150 hover:bg-surface-2"
            >
              <span className="flex w-full flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{p.device.nazev}</span>
                <span className="text-text-muted">{p.device.umisteni || '—'}</span>
              </span>
              <span><StatusDot tone={p.tone} text={stavVeVete(p, now)} /><ChybaMedvidka id={p.device.id} /></span>
              {p.vydan ? <span>{detiText(p.device)}, {vysetreniText(p.device)}</span>
                : pripojeno && lzeVydat(p) ? <span>Volný</span> : null}
              <span className="text-text-muted">
                Naposledy viděno: <time>{videnoText(p, now)}</time>. Baterie: <span className="num">{p.device.baterie === null ? '—' : `${p.device.baterie} %`}</span>
              </span>
            </button>
            <div className="border-t border-border px-3 py-2">{akce(p)}</div>
          </Card>
        </li>
      ))}
    </ul>
  );
}
