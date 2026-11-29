import { useRef, useState } from 'react';
import {
  Bandage, BedDouble, Check, CircleAlert, Frown, GlassWater, HandHelping, Thermometer, Toilet, ToyBrick, Users, Utensils,
  type LucideIcon,
} from 'lucide-react';
import type { IkonaUpozorneni, Upozorneni } from '@shared/udalosti';
import { useAlerts } from '../../alerts/AlertsProvider';
import { jePrivolani } from '../../alerts/privolani';
import { jenCas } from '../../lib/format';
import { Button, cn } from '../../ui';
import { ikonaUpozorneni, textUpozorneni, type UpozorneniKarty } from './model';

const IKONA: Record<IkonaUpozorneni, LucideIcon> = {
  deka: BedDouble,
  piti: GlassWater,
  jidlo: Utensils,
  zachod: Toilet,
  rodic: Users,
  bolest: Bandage,
  strach: Frown,
  nevolnost: Thermometer,
  hracka: ToyBrick,
  jine: HandHelping,
};

/** Tlačítko se nestiskne omylem hned, jak se řádek objeví (stejná ochrana jako karta „Dítě prosí“). */
const OCHRANA_MS = 800;

function Radek({ u, druh, onVyresit }: { u: Upozorneni; druh: 'prosba' | 'dulezite'; onVyresit: (u: Upozorneni) => void }) {
  const { jduTam, vyresit } = useAlerts();
  const zobrazeno = useRef(Date.now());
  const [busy, setBusy] = useState(false);
  const ceka = u.stav === 'nove';
  const text = textUpozorneni(u);
  const klic = ikonaUpozorneni(u);
  const Ikona = klic ? IKONA[klic] : CircleAlert;
  const prosba = druh === 'prosba';
  const popisek = prosba ? 'Dítě prosí' : 'Důležité';

  async function akce() {
    if (busy || Date.now() - zobrazeno.current < OCHRANA_MS) return;
    setBusy(true);
    // poznámka bez přivolání se „přečte“ (vyřeší), na přivolání a prosbu se jde
    if (!prosba && !jePrivolani(u)) await vyresit(u);
    else await jduTam(u);
    setBusy(false);
  }

  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded border px-3 py-2',
        !ceka ? 'border-border bg-surface-2 text-text-muted' : prosba ? 'border-warn/50 bg-warn/10' : 'border-warn border-l-4 bg-warn/20',
      )}
    >
      <Ikona aria-hidden className={cn('h-6 w-6 shrink-0', ceka ? 'text-warn-ink' : 'text-text-muted')} />
      <p className="min-w-0 flex-1 basis-40">
        <span className={cn('block text-xs font-semibold', ceka && 'text-warn-ink')}>
          {popisek}, <time dateTime={u.cas}>{jenCas(u.cas).slice(0, 5)}</time>
        </span>
        <span className={cn('block break-words font-semibold [overflow-wrap:anywhere]', ceka ? 'text-base text-text' : 'text-sm')}>{text}</span>
        {!ceka ? <span className="block text-sm">{prosba ? 'Vyřizuje' : 'Jde'} {u.jde_kdo ?? 'někdo ze sester'}</span> : null}
      </p>
      {ceka ? (
        <Button
          className="min-h-11 border-warn"
          loading={busy}
          icon={prosba ? <HandHelping className="h-4 w-4" /> : undefined}
          onClick={() => void akce()}
          aria-label={`${prosba ? 'Vyřizuji' : jePrivolani(u) ? 'Jdu tam' : 'Přečteno'}: ${text}`}
        >
          {prosba ? 'Vyřizuji' : jePrivolani(u) ? 'Jdu tam' : 'Přečteno'}
        </Button>
      ) : (
        <Button className="min-h-11" icon={<Check className="h-4 w-4" />} onClick={() => onVyresit(u)} aria-label={`Vyřešeno: ${text}`}>
          Vyřešeno
        </Button>
      )}
    </li>
  );
}

/**
 * Prosby a důležitá upozornění medvídka nahoře na kartě. Prosba = žlutá s „Vyřizuji“ (POST /api/upozorneni/:id/jdu),
 * důležité = výraznější jantarová s pruhem. Naléhavá má celoobrazovkové přivolání, informace jen tečku v hlavičce.
 */
export function UpozorneniPruh({ upozorneni, onVyresit }: { upozorneni: UpozorneniKarty; onVyresit: (u: Upozorneni) => void }) {
  const { prosby, dulezite } = upozorneni;
  if (prosby.length === 0 && dulezite.length === 0) return null;
  return (
    <ul aria-label="Prosby a upozornění" className="m-0 flex list-none flex-col gap-2 p-0">
      {prosby.map((u) => <Radek key={u.id} u={u} druh="prosba" onVyresit={onVyresit} />)}
      {dulezite.map((u) => <Radek key={u.id} u={u} druh="dulezite" onVyresit={onVyresit} />)}
    </ul>
  );
}

/** Nepřečtené informace: jen malá tečka s počtem, žádná karta. */
export function InfoTecka({ pocet }: { pocet: number }) {
  if (pocet === 0) return null;
  const text = `${pocet} ${pocet === 1 ? 'informace' : pocet <= 4 ? 'informace' : 'informací'}`;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-text-muted" title={`Nepřečtené: ${text}`}>
      <span aria-hidden className="h-2 w-2 rounded-full bg-info" />
      <span className="num">{text}</span>
    </span>
  );
}
