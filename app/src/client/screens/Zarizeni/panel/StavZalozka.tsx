import type { ReactNode } from 'react';
import { detiText, videnoText, vysetreniText, type PohledZarizeni } from '../../../lib/zarizeni';
import { sklonuj } from '../../../lib/format';

export const CHYBI = '—';

export function Radek({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-3 border-b border-border py-2 last:border-b-0">
      <dt className="text-text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** Pohled sestry: kdo medvídka má a jestli je v pořádku. Technické údaje jsou v Diagnostice. */
export function StavZalozka({ pohled, now }: { pohled: PohledZarizeni; now: number }) {
  const { device: d, spojeni } = pohled;
  return (
    <dl>
      <Radek label="Dítě">{detiText(d)}</Radek>
      <Radek label="Vyšetření">{pohled.vydan ? vysetreniText(d) : CHYBI}</Radek>
      <Radek label="Paměť">{d.pamet.length > 0 ? `${d.pamet.length} ${sklonuj(d.pamet.length, 'údaj', 'údaje', 'údajů')}` : CHYBI}</Radek>
      <Radek label="Naposledy viděn">
        <span className="num">{videnoText(pohled, now)}</span>
      </Radek>
      <Radek label="Baterie">{d.baterie === null ? CHYBI : <span className="num">{d.baterie} %</span>}</Radek>
      <Radek label="Firmware">
        <span className="num">{spojeni?.fw || CHYBI}</span>
      </Radek>
      {d.poznamka ? <Radek label="Poznámka">{d.poznamka}</Radek> : null}
    </dl>
  );
}
