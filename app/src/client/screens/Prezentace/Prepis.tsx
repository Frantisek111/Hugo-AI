import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { cn } from '../../ui';
import type { Veta } from './model';

const PRIJEZD_MS = 450;

const KDO: Record<Veta['kdo'], string> = { dite: 'Dítě', hugo: 'Hugo', sestra: 'Sestra' };
const BUBLINA: Record<Veta['kdo'], string> = {
  dite: 'mr-[1.5rem] border-border-strong bg-surface-1',
  hugo: 'ml-[1.5rem] border-border bg-surface-2',
  sestra: 'ml-[1.5rem] border-accent/40 bg-accent-soft',
};

/**
 * Posledních pár vět, nejnovější dole. Nová věta plynule přijede zdola (ne při omezeném pohybu),
 * starší, které by se vešly jen napůl, se schovají: na plátně nesmí být uříznutá věta.
 */
export function Prepis({ vety, jmenoDitete }: { vety: Veta[]; jmenoDitete: string }) {
  const okno = useRef<HTMLDivElement>(null);
  const seznam = useRef<HTMLOListElement>(null);
  const posledniId = useRef<string | null>(null);

  const schovatUriznute = useCallback(() => {
    const o = okno.current;
    const s = seznam.current;
    if (!o || !s) return;
    const horniOkraj = o.clientHeight - s.offsetHeight;
    const polozky = Array.from(s.children) as HTMLElement[];
    polozky.forEach((li, i) => {
      // nejnovější věta se ukáže vždy, i kdyby se sama nevešla
      li.style.visibility = i < polozky.length - 1 && horniOkraj + li.offsetTop < -1 ? 'hidden' : '';
    });
  }, []);

  useLayoutEffect(() => {
    schovatUriznute();
    const s = seznam.current;
    const nova = vety[vety.length - 1]?.id ?? null;
    const predchozi = posledniId.current;
    posledniId.current = nova;
    if (!s || !predchozi || !nova || nova === predchozi) return;
    const li = s.lastElementChild as HTMLElement | null;
    if (!li || typeof s.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const casovani = { duration: PRIJEZD_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' };
    s.animate([{ transform: `translateY(${li.offsetHeight}px)` }, { transform: 'none' }], casovani);
    li.animate([{ opacity: 0 }, { opacity: 1 }], casovani);
  }, [vety, schovatUriznute]);

  useEffect(() => {
    const o = okno.current;
    const s = seznam.current;
    if (!o || !s || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(schovatUriznute);
    ro.observe(o);
    ro.observe(s);
    return () => ro.disconnect();
  }, [schovatUriznute]);

  return (
    <div ref={okno} className="relative min-h-0 flex-1 overflow-hidden">
      <ol ref={seznam} role="log" aria-label="Živý přepis rozhovoru" className="absolute inset-x-0 bottom-0 m-0 flex list-none flex-col gap-[0.45rem] p-0">
        {vety.map((v) => (
          <li key={v.id} className={cn('rounded-lg border px-[0.8rem] py-[0.35rem]', BUBLINA[v.kdo])}>
            <p className="text-[1.6rem] leading-[1.3] [overflow-wrap:anywhere]">
              <span className="font-semibold text-accent-ink">{v.kdo === 'dite' && jmenoDitete ? jmenoDitete : KDO[v.kdo]}: </span>
              {v.text}
            </p>
            {v.preklad ? <p className="text-[1.4rem] leading-[1.3] text-text-muted [overflow-wrap:anywhere]">Česky: {v.preklad}</p> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
