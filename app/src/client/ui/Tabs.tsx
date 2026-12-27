import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from './cn';
import { IconButton } from './IconButton';

export interface TabItem {
  id: string;
  label: string;
  /** např. počet nebo „2 změny" */
  badge?: ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** popis pro čtečku obrazovky, např. „Nastavení medvídka" */
  ariaLabel: string;
  className?: string;
  orientation?: 'horizontal' | 'vertical';
}

export const tabId = (id: string) => `tab-${id}`;
export const panelId = (id: string) => `panel-${id}`;

type Directions = 'none' | 'left' | 'right' | 'both';
const arrowStyle = 'mx-1 min-h-touch min-w-touch focus-visible:-outline-offset-2';

function directions(pane: HTMLDivElement): Directions {
  // Celá šířka před odečtením šipek. Jinak by šipky při zvětšení mohly samy udržovat přetečení.
  if (pane.scrollWidth <= pane.parentElement!.clientWidth) return 'none';
  if (pane.scrollLeft < 1) return 'right';
  return pane.scrollWidth - pane.clientWidth - pane.scrollLeft < 1 ? 'left' : 'both';
}

function reveal(pane: HTMLDivElement, tab: HTMLButtonElement, vertical: boolean) {
  const view = pane.getBoundingClientRect();
  const item = tab.getBoundingClientRect();
  if (vertical) {
    if (item.top < view.top) pane.scrollTop += item.top - view.top;
    else if (item.bottom > view.bottom) pane.scrollTop += item.bottom - view.bottom;
  } else if (!tab.previousElementSibling) pane.scrollLeft = 0;
  else if (!tab.nextElementSibling) pane.scrollLeft = pane.scrollWidth;
  else if (item.left < view.left) pane.scrollLeft += item.left - view.left;
  else if (item.right > view.right) pane.scrollLeft += item.right - view.right;
}

/** Posuneme pouze řadu. První neúplná záložka bude na začátku další skupiny. */
function shift(pane: HTMLDivElement, right: boolean) {
  const view = pane.getBoundingClientRect();
  const tabs = Array.from(pane.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const next = right
    ? tabs.find((tab) => tab.getBoundingClientRect().right > view.right + 1)
    : tabs.reverse().find((tab) => tab.getBoundingClientRect().left < view.left - 1);
  if (!next || !(right ? next.nextElementSibling : next.previousElementSibling)) {
    pane.scrollLeft = right ? pane.scrollWidth : 0;
    return;
  }
  const item = next.getBoundingClientRect();
  pane.scrollLeft += right ? Math.floor(item.left - view.left) : Math.ceil(item.right - view.right);
}

/**
 * Záložky s ovládáním šipkami (Home/End). Obsah vykreslí volající pomocí <TabPanel>.
 * Na úzkém displeji se řada posouvá do strany.
 */
export function Tabs({ tabs, value, onChange, ariaLabel, className, orientation = 'horizontal' }: TabsProps) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const vertical = orientation === 'vertical';
  const track = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const browsing = useRef(false);
  const [available, setAvailable] = useState<Directions>('none');
  const arrows = !vertical && available !== 'none';

  useLayoutEffect(() => {
    const pane = track.current;
    if (!pane) return;
    browsing.current = false;
    const selected = refs.current[value];
    if (selected) reveal(pane, selected, vertical);
    if (!vertical) setAvailable(directions(pane));
  }, [value, vertical, arrows]);

  useLayoutEffect(() => {
    const pane = track.current;
    const row = list.current;
    if (!pane || !row) return;
    // Počet změn nebo nový popisek může změnit délku řady i bez změny šířky okna.
    const frame = pane.parentElement!;
    const size = () => vertical ? frame.clientHeight : frame.clientWidth;
    let previousSize = size();
    let pending = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        const nextSize = size();
        // Při ručním procházení nesmí aktualizace počtu odsunout právě čtené popisky.
        if (nextSize !== previousSize) browsing.current = false;
        previousSize = nextSize;
        if (!browsing.current) {
          const selected = row.querySelector<HTMLButtonElement>('[aria-selected="true"]');
          if (selected) reveal(pane, selected, vertical);
        }
        if (!vertical) setAvailable(directions(pane));
      });
    });
    observer.observe(frame);
    observer.observe(row);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(pending);
    };
  }, [vertical]);

  function onScroll(pane: HTMLDivElement) {
    const selected = refs.current[value]?.getBoundingClientRect();
    const view = pane.getBoundingClientRect();
    browsing.current = !!selected && (selected.left < view.left - 1 || selected.right > view.right + 1);
    setAvailable(directions(pane));
  }

  function scrollTabs(right: boolean) {
    const pane = track.current;
    if (!pane) return;
    shift(pane, right);
    onScroll(pane);
  }

  function onKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight')) next = (index + 1) % tabs.length;
    else if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const t = tabs[next];
    onChange(t.id);
    const target = refs.current[t.id];
    target?.focus({ preventScroll: true });
    // Home a End mohou znovu zvolit tutéž záložku po ručním posunu.
    if (target && track.current) reveal(track.current, target, vertical);
  }

  return (
    <div className={cn(vertical ? 'flex min-h-0 flex-col' : '-mx-4 flex min-w-0 items-center sm:mx-0', className)}>
      {arrows && (
        <IconButton
          label="Posunout záložky doleva" icon={<ChevronLeft size={18} />} variant="secondary"
          className={arrowStyle}
          disabled={available === 'right'} onClick={() => scrollTabs(false)}
        />
      )}
      <div
        ref={track}
        className={vertical ? 'overflow-y-auto p-2' : 'min-w-0 flex-auto overflow-x-auto overflow-y-hidden max-lg:[container-type:inline-size]'}
        onScroll={vertical ? undefined : (e) => onScroll(e.currentTarget)}
      >
        <div ref={list} role="tablist" aria-label={ariaLabel} aria-orientation={orientation} className={cn('flex gap-1', vertical ? 'flex-col' : 'min-w-max border-b border-border px-4 sm:px-0')}>
          {tabs.map((t, i) => {
            const active = t.id === value;
            return (
              <button
                key={t.id}
                ref={(el) => { refs.current[t.id] = el; }}
                id={tabId(t.id)}
                role="tab"
                type="button"
                aria-selected={active}
                aria-controls={panelId(t.id)}
                tabIndex={active ? 0 : -1}
                onClick={(e) => {
                  if (active && track.current) reveal(track.current, e.currentTarget, vertical);
                  onChange(t.id);
                }}
                onKeyDown={(e) => onKey(e, i)}
                className={cn(
                  'relative inline-flex min-h-9 items-center gap-2 px-3.5 font-medium transition-colors duration-150 coarse:min-h-11',
                  vertical ? 'rounded text-left' : 'max-lg:max-w-[100cqi] shrink-0 rounded-t [overflow-wrap:anywhere] focus-visible:-outline-offset-2',
                  active ? (vertical ? 'bg-accent-soft text-accent-ink' : 'text-text') : 'text-text-muted hover:bg-surface-2 hover:text-text',
                )}
              >
                {t.label}
                {t.badge != null ? (
                  <span className="rounded-sm bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent-ink">{t.badge}</span>
                ) : null}
                {active ? <span aria-hidden className={cn('absolute bg-accent', vertical ? 'inset-y-1 start-0 w-0.5' : 'inset-x-2 -bottom-px h-0.5')} /> : null}
              </button>
            );
          })}
        </div>
      </div>
      {arrows && (
        <IconButton
          label="Posunout záložky doprava" icon={<ChevronRight size={18} />} variant="secondary"
          className={arrowStyle}
          disabled={available === 'left'} onClick={() => scrollTabs(true)}
        />
      )}
    </div>
  );
}

export interface TabPanelProps {
  id: string;
  value: string;
  children: ReactNode;
  className?: string;
}

/** Vykreslí obsah jen u aktivní záložky. */
export function TabPanel({ id, value, children, className }: TabPanelProps) {
  if (id !== value) return null;
  return (
    <div role="tabpanel" id={panelId(id)} aria-labelledby={tabId(id)} tabIndex={0} className={cn('pt-5 focus-visible:outline-offset-4', className)}>
      {children}
    </div>
  );
}
