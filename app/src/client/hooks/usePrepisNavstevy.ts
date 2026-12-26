import { useLayoutEffect, useRef, useState } from 'react';
import type { UlozenaUdalost } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { useUcet } from '../ucty/ucet';
import { useLive, useSseEvent } from './useLive';

interface Volby {
  zapnuto?: boolean;
  jenDulezite?: boolean;
  nejkratsiProdleva?: number;
  opakovatPoChybe?: boolean;
}

interface Vysledek<T> {
  klic: string;
  data: T | null;
  chyba: string;
}

/** Čtení pro ověřenou dvojici přihlášení a návštěvy. Stabilní funkce vybrat ponechá v paměti
 * jen data pro daný pohled (např. na kartě dvě věty místo celého přepisu). */
export function usePrepisNavstevy<T>(id: string, vybrat: (udalosti: UlozenaUdalost[]) => T, {
  zapnuto = true, jenDulezite = false, nejkratsiProdleva = 0, opakovatPoChybe = false,
}: Volby = {}) {
  const { snapshot, spojeni } = useLive();
  const { uzivatel, zamceno } = useUcet();
  const device = snapshot?.zarizeni.find((d) => d.id === id);
  const navsteva = snapshot?.navstevy?.[id]?.id ?? null;
  const klic = zapnuto && spojeni === 'pripojeno' && !snapshot?.zamceno && device && uzivatel && !zamceno && !uzivatel.musi_zmenit_heslo
    && (uzivatel.role === 'spravce' || (device.oddeleni && uzivatel.oddeleni.includes(device.oddeleni)))
    ? JSON.stringify([id, navsteva, device.oddeleni, device.CHILD_NAME, device.CHILD_AGE,
      uzivatel.id, uzivatel.role, uzivatel.oddeleni, jenDulezite])
    : null;
  const [vysledek, nastavit] = useState<Vysledek<T>>();
  const obnovit = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    nastavit(undefined);
    if (!klic) return;
    const dotaz = new AbortController();
    let bezi = false;
    let znovu = false;
    let naposledy = 0;
    let casovac: number | undefined;

    const nacist = async () => {
      casovac = undefined;
      bezi = true;
      naposledy = Date.now();
      try {
        const udalosti = await api.rozhovory(id, navsteva, jenDulezite, dotaz.signal);
        if (!dotaz.signal.aborted) nastavit({ klic, data: vybrat(udalosti), chyba: '' });
      } catch (e) {
        if (dotaz.signal.aborted) return;
        const chyba = e instanceof ApiChyba ? e.message : 'Přepis se nepodařilo načíst.';
        nastavit({ klic, data: null, chyba });
        if (opakovatPoChybe && !(e instanceof ApiChyba && [401, 403, 404, 409, 423].includes(e.status))) {
          casovac = window.setTimeout(nacist, 4000);
        }
      } finally {
        bezi = false;
        if (znovu && !dotaz.signal.aborted) naplanovat();
      }
    };

    function naplanovat() {
      if (bezi) { znovu = true; return; }
      znovu = false;
      if (casovac !== undefined) return;
      const za = Math.max(150, nejkratsiProdleva - (Date.now() - naposledy));
      casovac = window.setTimeout(nacist, za);
    }
    obnovit.current = naplanovat;
    naplanovat();
    return () => {
      obnovit.current = () => {};
      window.clearTimeout(casovac);
      dotaz.abort();
    };
  }, [id, navsteva, klic, jenDulezite, nejkratsiProdleva, opakovatPoChybe, vybrat]);

  useSseEvent<{ zarizeni: string }>('rozhovor', ({ zarizeni }) => {
    if (zarizeni === id) obnovit.current();
  });

  // Už první vykreslení po předání musí být bez původního textu i chyby.
  const platny = vysledek?.klic === klic ? vysledek : undefined;
  return { data: platny?.data ?? null, chyba: platny?.chyba ?? '', obnovit: () => obnovit.current() };
}
