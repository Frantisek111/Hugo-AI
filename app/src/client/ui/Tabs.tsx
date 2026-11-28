import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';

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
}

export const tabId = (id: string) => `tab-${id}`;
export const panelId = (id: string) => `panel-${id}`;

/**
 * Záložky s ovládáním šipkami (Home/End). Obsah vykreslí volající pomocí <TabPanel>.
 * Na úzkém displeji se řada posouvá do strany.
 */
export function Tabs({ tabs, value, onChange, ariaLabel, className }: TabsProps) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const t = tabs[next];
    onChange(t.id);
    refs.current[t.id]?.focus();
  }

  return (
    <div className={cn('-mx-4 overflow-x-auto overflow-y-hidden px-4 sm:mx-0 sm:px-0', className)}>
      <div role="tablist" aria-label={ariaLabel} className="flex min-w-max gap-1 border-b border-border">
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
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn(
                'relative inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-t px-3.5 font-medium transition-colors duration-150 coarse:min-h-11',
                active ? 'text-text' : 'text-text-muted hover:bg-surface-2 hover:text-text',
              )}
            >
              {t.label}
              {t.badge != null ? (
                <span className="rounded-sm bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent-ink">{t.badge}</span>
              ) : null}
              {active ? <span aria-hidden className="absolute inset-x-2 -bottom-px h-0.5 bg-accent" /> : null}
            </button>
          );
        })}
      </div>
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
