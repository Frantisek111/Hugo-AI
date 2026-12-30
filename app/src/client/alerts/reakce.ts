import { useCallback, useSyncExternalStore } from 'react';
import { RevizeVyreseni, ZMENA_UPOZORNENI, type Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { aktualniZiveUdaje, type useLive } from '../hooks/useLive';
import { revizePohledu } from '../ucty/pohled';
import { useUcet } from '../ucty/ucet';
import { jePrivolani } from './privolani';

type Akce = 'jdu' | 'vyreseno';
type Stav = { ceka: true } | { ceka: false; chyba: string };

/** Po záměně tlačítek obnovíme ochranu proti doteku. Čekání na přečtení patří jen jedné verzi. */
export function klicAkce(u: Upozorneni): string {
  return JSON.stringify([u.id, jePrivolani(u) ? 'jdu' : u.revize_vyreseni]);
}

export function stejnaRevize(u: Upozorneni, ted?: Upozorneni): boolean {
  return RevizeVyreseni.safeParse(u.revize_vyreseni).success && ted?.id === u.id
    && ted.revize_vyreseni === u.revize_vyreseni && ted.stav === u.stav;
}

/** Záznamy starší 24 hodin mohou zůstat jen v historii. Živé přivolání musí být i ve snímku. */
export function odpovidaVyreseni(u: Upozorneni, pohled: string | undefined, { snapshot, spojeni }: ReturnType<typeof useLive>): boolean {
  if (!pohled || spojeni !== 'pripojeno' || !snapshot || snapshot.zamceno || snapshot.revize_pohledu !== pohled) return false;
  const ted = snapshot.upozorneni.find((v) => v.id === u.id);
  const jenHistorie = u.stav === 'prevzato' && !(u.uroven === 'nalehave' && jePrivolani(u));
  return stejnaRevize(u, !ted && jenHistorie ? u : ted);
}

// Odemčení vymění celé okno i jeho oznámení. Výsledek patří jednomu přivolání v témže
// přihlášení. Neukládáme údaje o dítěti ani obsah poznámky, jen krátkou odezvu API.
const stavy = new Map<string, Stav>();
const odbery = new Map<string, Set<() => void>>();
const klic = (revize: string, id: string, akce: Akce, vyreseni?: string) =>
  JSON.stringify([revize, id, akce, akce === 'vyreseno' ? vyreseni : null]);

function zmenit(k: string, stav?: Stav) {
  if (stav) stavy.set(k, stav);
  else stavy.delete(k);
  odbery.get(k)?.forEach((f) => f());
}

export function useReakce(id: string | undefined, akce: Akce, vyreseni?: string) {
  const { revizePohledu: revize, zamceno } = useUcet();
  const k = !zamceno && revize && id ? klic(revize, id, akce, vyreseni) : undefined;
  const odebirat = useCallback((f: () => void) => {
    if (!k) return () => {};
    const sada = odbery.get(k) ?? new Set<() => void>();
    sada.add(f);
    odbery.set(k, sada);
    return () => {
      sada.delete(f);
      if (!sada.size) {
        odbery.delete(k);
        if (akce === 'vyreseno' && !stavy.get(k)?.ceka) stavy.delete(k);
      }
    };
  }, [k, akce]);
  return useSyncExternalStore(odebirat, () => k ? stavy.get(k) : undefined);
}

export async function odpovedet(
  revize: string | undefined, id: string, akce: Akce, poznamka?: string, vyreseni?: string,
): Promise<boolean> {
  if (!revize || revize !== revizePohledu()) return false;
  const k = klic(revize, id, akce, vyreseni);
  if (stavy.get(k)?.ceka) return false;
  const okno = odbery.get(k);
  // Staré převzetí může být jen v historii. Zmizení původně živé výzvy ale ruší i její odezvu.
  const byloZive = akce === 'vyreseno' && aktualniZiveUdaje().snapshot?.upozorneni.some((u) => u.id === id);
  const aktualni = () => {
    if (revize !== revizePohledu()) return false;
    if (akce === 'jdu') return true;
    const { snapshot, spojeni } = aktualniZiveUdaje();
    if (spojeni !== 'pripojeno' || !snapshot || snapshot.revize_pohledu !== revize || snapshot.zamceno
      || (okno && okno !== odbery.get(k))) return false;
    const ted = snapshot.upozorneni.find((u) => u.id === id);
    return ted ? ted.revize_vyreseni === vyreseni : !byloZive;
  };
  if (!aktualni()) throw new ApiChyba(409, { chyba: ZMENA_UPOZORNENI });
  zmenit(k, { ceka: true });
  try {
    if (akce === 'jdu') await api.jduTam(id);
    else await api.vyreseno(id, poznamka, vyreseni);
  } catch (e) {
    if (!aktualni()) {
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
  return aktualni();
}
