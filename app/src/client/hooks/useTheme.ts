import { useCallback, useSyncExternalStore } from 'react';

export type Tema = 'light' | 'dark';
const KEY = 'hugo-tema';

function systemTema(): Tema {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function ulozene(): Tema | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'dark' || v === 'light' ? v : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let current: Tema = ulozene() ?? systemTema();

function apply(t: Tema) {
  document.documentElement.setAttribute('data-theme', t);
}
if (typeof document !== 'undefined') apply(current);

export function useTheme(): { tema: Tema; prepnout: () => void } {
  const tema = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  const prepnout = useCallback(() => {
    current = current === 'dark' ? 'light' : 'dark';
    apply(current);
    try {
      localStorage.setItem(KEY, current);
    } catch {
      /* soukromé okno – volba platí jen do zavření */
    }
    listeners.forEach((l) => l());
  }, []);
  return { tema, prepnout };
}
