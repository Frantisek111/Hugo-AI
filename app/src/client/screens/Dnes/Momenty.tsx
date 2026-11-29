/** Důležité momenty: každý je odkaz na přesný řádek přepisu. Hlavní je věta dítěte. */
import { Link } from 'react-router-dom';
import { ChevronRight, Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { UROVEN_POPIS, type Uroven } from '@shared/udalosti';
import { ikonaKomponenta } from '../../alerts/text';
import { cn } from '../../ui';
import { cestaDoPrepisu, hlavniUpozorneni, kratkyCas, textMomentu, type Moment } from './model';

/* Vlastní podbarvení: čím závažnější, tím výraznější (naléhavé má plný rámeček). */
export const UROVEN_VZHLED: Record<Uroven, { blok: string; Ikona: LucideIcon; barvaIkony: string; najeti: string }> = {
  nalehave: { blok: 'border-danger bg-danger/15 text-danger-ink', Ikona: OctagonAlert, barvaIkony: 'text-danger', najeti: 'hover:bg-danger/20' },
  dulezite: { blok: 'border-warn/35 bg-warn/15 text-warn-ink', Ikona: TriangleAlert, barvaIkony: 'text-warn', najeti: 'hover:border-warn' },
  info: { blok: 'border-info/30 bg-info/10 text-info-ink', Ikona: Info, barvaIkony: 'text-info', najeti: 'hover:border-info' },
};

/** Stav převzetí jen u naléhavých – tam na něm záleží. */
function Prevzeti({ moment }: { moment: Moment }) {
  if (moment.uroven !== 'nalehave' || moment.upozorneni.length === 0) return null;
  if (moment.upozorneni.some((u) => u.stav === 'nove'))
    return <span className="block font-semibold text-danger-ink">Zatím nikdo nepřevzal.</span>;
  const u = moment.upozorneni.find((x) => x.prevzal);
  if (!u) return null;
  return (
    <span className="block text-text">
      Převzato: {u.prevzal}
      {u.prevzato_cas ? `, ${kratkyCas(u.prevzato_cas)}` : ''}
    </span>
  );
}

export function Momenty({ momenty, zarizeni }: { momenty: Moment[]; zarizeni: string }) {
  return (
    <ul className="flex flex-col gap-3">
      {momenty.map((m) => {
        const { blok, Ikona, najeti } = UROVEN_VZHLED[m.uroven];
        const upozorneni = hlavniUpozorneni(m);
        const IkonaPotreby = upozorneni ? ikonaKomponenta(upozorneni) : null;
        return (
          <li key={m.klic}>
            <Link
              to={cestaDoPrepisu(zarizeni, m.replika_id)}
              className={cn(
                'group flex min-h-11 items-stretch gap-2 rounded border py-3 pl-4 pr-2 transition-colors duration-150',
                blok,
                najeti,
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                  <Ikona className="h-4 w-4 shrink-0" aria-hidden />
                  <span>{UROVEN_POPIS[m.uroven]}</span>
                  <time className="font-normal tabular-nums text-text">{kratkyCas(m.cas)}</time>
                </span>
                {upozorneni ? (
                  <span className="mt-1.5 flex items-start gap-2 break-words text-[0.95rem] font-semibold text-text">
                    {IkonaPotreby ? <IkonaPotreby className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : null}
                    <span>{textMomentu(m)}</span>
                  </span>
                ) : (
                  <>
                    {m.citace ? (
                      <q className="mt-1.5 block break-words font-display text-lg leading-snug text-text [quotes:'„'_'“']">{m.citace}</q>
                    ) : null}
                    {m.text ? <span className="mt-1 block break-words text-[0.95rem] text-text">{m.text}</span> : null}
                  </>
                )}
                <span className="text-sm">
                  <Prevzeti moment={m} />
                </span>
                <span className="sr-only">{m.replika_id ? 'Zobrazit v přepisu' : 'Otevřít přepis'}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 self-center text-text-muted group-hover:text-text" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
