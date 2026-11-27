import { useEffect, useRef } from 'react';

export type ShortcutMap = Record<string, (e: KeyboardEvent) => void>;

function jeVPoliPsani(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Klávesové zkratky na počítači. Klíč = `event.key` ('/', 'n', 'Escape').
 * Zkratky se znaky nefungují při psaní do pole ani se Ctrl/Alt/Meta; Escape funguje vždy.
 *
 *   useShortcuts({ '/': (e) => { e.preventDefault(); search.current?.focus(); }, n: () => setVydat(true) });
 */
export function useShortcuts(mapa: ShortcutMap, enabled = true): void {
  const ref = useRef(mapa);
  ref.current = mapa;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const klic = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const h = ref.current[klic];
      if (!h) return;
      if (klic !== 'Escape' && jeVPoliPsani(e.target)) return;
      h(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
