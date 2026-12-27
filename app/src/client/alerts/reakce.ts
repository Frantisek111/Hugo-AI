import { useCallback, useSyncExternalStore } from 'react';
import { api, ApiChyba } from '../api';
import { revizePohledu } from '../ucty/pohled';
import { useUcet } from '../ucty/ucet';

type Akce = 'jdu' | 'vyreseno';
type Stav = { ceka: true } | { ceka: false; chyba: string };

// Odemčení vymění celé okno i jeho oznámení. Výsledek patří jednomu přivolání v témže
// přihlášení. Neukládáme údaje o dítěti ani obsah poznámky, jen krátkou odezvu API.
const stavy = new Map<string, Stav>();
const odbery = new Map<string, Set<() => void>>();
const klic = (revize: string, id: string, akce: Akce) => JSON.stringify([revize, id, akce]);

function zmenit(k: string, stav?: Stav) {
  if (stav) stavy.set(k, stav);
  else stavy.delete(k);
  odbery.get(k)?.forEach((f) => f());
}

export function useReakce(id: string | undefined, akce: Akce) {
  const { revizePohledu: revize, zamceno } = useUcet();
  const k = !zamceno && revize && id ? klic(revize, id, akce) : undefined;
  const odebirat = useCallback((f: () => void) => {
    if (!k) return () => {};
    const sada = odbery.get(k) ?? new Set<() => void>();
    sada.add(f);
    odbery.set(k, sada);
    return () => {
      sada.delete(f);
      if (!sada.size) odbery.delete(k);
    };
  }, [k]);
  return useSyncExternalStore(odebirat, () => k ? stavy.get(k) : undefined);
}

export async function odpovedet(revize: string | undefined, id: string, akce: Akce, poznamka?: string): Promise<boolean> {
  if (!revize || revize !== revizePohledu()) return false;
  const k = klic(revize, id, akce);
  if (stavy.get(k)?.ceka) return false;
  zmenit(k, { ceka: true });
  try {
    if (akce === 'jdu') await api.jduTam(id);
    else await api.vyreseno(id, poznamka);
  } catch (e) {
    if (revize !== revizePohledu()) {
      zmenit(k);
      return false;
    }
    const stav: Stav = { ceka: false, chyba: e instanceof ApiChyba ? e.message : 'Centrum nepotvrdilo změnu. Zkontrolujte stav upozornění.' };
    zmenit(k, stav);
    window.setTimeout(() => { if (stavy.get(k) === stav) zmenit(k); }, 30_000);
    // Otevřené okno má vlastní hlášení pro čtečku. Jinde necháme chybu oznámit obsluze stránky.
    if (odbery.has(k)) return false;
    throw e;
  }
  zmenit(k);
  return revize === revizePohledu();
}
