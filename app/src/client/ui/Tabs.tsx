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
  if (pane.scrollLeft < 1) return 'right';
  return pane.scrollWidth - pane.clientWidth - pane.scrollLeft < 1 ? 'left' : 'both';
}

function reveal(pane: HTMLDivElement, tab: HTMLButtonElement, vertical: boolean) {
  const view = pane.getBoundingClientRect();
  const item = tab.getBoundingClientRect();
  if (vertical) {
    if (item.top < view.top) pane.scrollTop += item.top - view.top;
    else if (item.bottom > view.bottom) pane.scrollTop += item.bottom - view.bottom;
  } else if (tab.style.scrollMarginLeft) {
    pane.scrollLeft += item.left - view.left - parseFloat(tab.style.scrollMarginLeft);
  }
}

function resetSpacing(tabs: HTMLButtonElement[]) {
  for (const tab of tabs) {
    tab.style.marginLeft = '';
    tab.style.marginRight = '';
    tab.style.scrollMarginLeft = '';
  }
}

/** Ve skupině jsou jen celé záložky. Volné místo patří okrajům skupiny, nikoli tlačítkům. */
function arrange(pane: HTMLDivElement, row: HTMLDivElement, tabs: HTMLButtonElement[], arrows: boolean) {
  const frame = pane.parentElement!;
  const style = getComputedStyle(row);
  const gap = parseFloat(style.columnGap) || 0;
  const left = parseFloat(style.paddingLeft);
  const right = parseFloat(style.paddingRight);
  const widths = tabs.map((tab) => tab.getBoundingClientRect().width);
  const total = widths.reduce((sum, w) => sum + w, 0) + gap * (tabs.length - 1);
  // Počítáme s celou šířkou bez šipek a bez mezer přidaných při minulém měření.
  const overflow = style.flexWrap === 'nowrap' && total + left + right > frame.clientWidth + 0.5;
  if (!overflow || !arrows) {
    resetSpacing(tabs);
    return overflow;
  }

  const width = pane.clientWidth;
  for (let first = 0; first < tabs.length;) {
    let end = first + 1;
    let used = widths[first];
    while (end < tabs.length && used + gap + widths[end] <= width) {
      used += gap + widths[end++];
    }
    const edge = Math.max(0, (width - used) / 2);
    const start = edge - (first === 0 ? left : 0);
    const finish = edge - (end === tabs.length ? right : 0);
    let offset = edge;
    for (let i = first; i < end; i++) {
      // Všechny záložky ve skupině mají společný bod přichycení i při přechodu klávesnicí.
      tabs[i].style.marginLeft = (i === first ? start : 0) + 'px';
      tabs[i].style.marginRight = (i === end - 1 ? finish : 0) + 'px';
      tabs[i].style.scrollMarginLeft = offset + 'px';
      offset += widths[i] + gap;
    }
    first = end;
  }
  return true;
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
  const browsing = useRef<HTMLButtonElement | null>(null);
  const [available, setAvailable] = useState<Directions>('none');
  const arrows = !vertical && available !== 'none';
  const ids = JSON.stringify(tabs.map((t) => t.id));

  useLayoutEffect(() => {
    const pane = track.current;
    const row = list.current;
    if (!pane || !row) return;
    const buttons = Array.from(row.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const frame = pane.parentElement!;
    let previousSize = frame.clientWidth;
    const measure = () => {
      if (frame.clientWidth !== previousSize) browsing.current = null;
      previousSize = frame.clientWidth;
      const overflow = !vertical && arrange(pane, row, buttons, arrows);
      const target = browsing.current && row.contains(browsing.current)
        ? browsing.current : row.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      if (target) reveal(pane, target, vertical);
      setAvailable(overflow ? directions(pane) : 'none');
    };
    measure();
    // Sledujeme samotná tlačítka. Přidané mezery tak nespouštějí další měření.
    let pending = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(measure);
    });
    observer.observe(frame);
    for (const tab of buttons) observer.observe(tab);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(pending);
      resetSpacing(buttons);
    };
  }, [vertical, arrows, ids]);

  useLayoutEffect(() => {
    const pane = track.current;
    const selected = refs.current[value];
    browsing.current = null;
    if (pane && selected) reveal(pane, selected, vertical);
    if (pane && arrows) setAvailable(directions(pane));
  }, [value, vertical, arrows]);

  function onScroll(pane: HTMLDivElement) {
    const view = pane.getBoundingClientRect();
    const visible = (tab: Element) => {
      const item = tab.getBoundingClientRect();
      return item.left >= view.left - 1 && item.right <= view.right + 1;
    };
    const selected = refs.current[value];
    if (selected && visible(selected)) browsing.current = null;
    else {
      const first = Array.from(pane.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(visible);
      if (first) browsing.current = first;
    }
    setAvailable(directions(pane));
  }

  function scrollTabs(right: boolean) {
    const pane = track.current;
    const row = list.current;
    if (!pane || !row) return;
    const step = pane.clientWidth + (parseFloat(getComputedStyle(row).columnGap) || 0);
    pane.scrollLeft += right ? step : -step;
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
        className={vertical ? 'overflow-y-auto p-2' : cn('min-w-0 flex-auto overflow-x-auto overflow-y-hidden max-lg:[container-type:inline-size]', arrows && 'snap-x snap-mandatory')}
        onScroll={arrows ? (e) => onScroll(e.currentTarget) : undefined}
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
                  vertical ? 'rounded text-left' : 'max-lg:max-w-[100cqi] shrink-0 snap-start rounded-t [overflow-wrap:anywhere] focus-visible:-outline-offset-2',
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
