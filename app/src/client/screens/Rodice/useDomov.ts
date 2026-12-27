import { useCallback, useEffect, useRef, useState } from 'react';
import type { PrehledDomova, UcetRodiceSestra } from '@shared/domov';
import { api, ApiChyba } from '../../api';

/** Načítá účty i vazby na medvídky jedním požadavkem. Mimo otevřenou stránku se neukládají. */
export function useDomov(rychle: boolean) {
  const [stav, nastavit] = useState<PrehledDomova>();
  const [chyba, setChyba] = useState('');
  const [nacitam, setNacitam] = useState(true);
  const cteni = useRef<AbortController>();

  const obnovit = useCallback(async () => {
    cteni.current?.abort();
    if (document.hidden) return;
    const dotaz = new AbortController();
    cteni.current = dotaz;
    setNacitam(true);
    try {
      const data = await api.domov.prehled(dotaz.signal);
      if (cteni.current !== dotaz || dotaz.signal.aborted) return;
      nastavit(data);
      setChyba('');
    } catch (e) {
      if (cteni.current !== dotaz || dotaz.signal.aborted) return;
      setChyba(e instanceof ApiChyba ? e.message : 'Zápůjčky se nepodařilo načíst.');
    } finally {
      if (cteni.current === dotaz) {
        cteni.current = undefined;
        setNacitam(false);
      }
    }
  }, []);

  useEffect(() => {
    const zrusit = () => {
      cteni.current?.abort();
      cteni.current = undefined;
    };
    const viditelnost = () => {
      if (document.hidden) zrusit();
      else void obnovit();
    };
    void obnovit();
    window.addEventListener('online', obnovit);
    document.addEventListener('visibilitychange', viditelnost);
    return () => {
      zrusit();
      window.removeEventListener('online', obnovit);
      document.removeEventListener('visibilitychange', viditelnost);
    };
  }, [obnovit]);

  useEffect(() => {
    const t = window.setInterval(() => {
      if (!cteni.current && !document.hidden) void obnovit();
    }, rychle ? 3_000 : 12_000);
    return () => clearInterval(t);
  }, [rychle, obnovit]);

  // Přidat lze jen nově potvrzený účet. Aktivační kód nikdy nesmí přepsat revizi z přehledu.
  function pridat(ucet: UcetRodiceSestra) {
    nastavit((s) => s && !s.ucty.some((u) => u.id === ucet.id) ? { ...s, ucty: [...s.ucty, ucet] } : s);
    void obnovit();
  }
  return { stav, chyba, nacitam, obnovit, pridat };
}

export interface OknoDomova {
  stav: PrehledDomova;
  overeno: boolean;
  obnovit: () => void;
  zavrit: () => void;
  kontrola: () => void;
}

/** Zavřené okno neukáže opožděný kód. Při ztrátě odpovědi se zápis sám neopakuje. */
export function useZapis(obnovit: () => void) {
  const [chyba, setChyba] = useState('');
  const [ukladam, setUkladam] = useState(false);
  const [nejiste, setNejiste] = useState('');
  const zapis = useRef<AbortController>();
  useEffect(() => () => {
    zapis.current?.abort();
    zapis.current = undefined;
  }, []);

  async function provest<T>(akce: (signal: AbortSignal) => Promise<T>, hotovo: (data: T) => void) {
    if (zapis.current || nejiste || document.hidden) return;
    setChyba('');
    setUkladam(true);
    const dotaz = new AbortController();
    zapis.current = dotaz;
    let data: T;
    try {
      data = await akce(dotaz.signal);
    } catch (e) {
      if (zapis.current !== dotaz || dotaz.signal.aborted) return;
      if (e instanceof ApiChyba && e.status !== 0) setChyba(e.message);
      else setNejiste(e instanceof ApiChyba ? e.message : 'Centrum změnu nepotvrdilo. Před dalším pokusem zkontrolujte přehled zápůjček.');
      obnovit();
      return;
    } finally {
      if (zapis.current === dotaz) {
        zapis.current = undefined;
        setUkladam(false);
      }
    }
    if (!dotaz.signal.aborted) hotovo(data);
  }
  return { chyba, nejiste, ukladam, provest };
}
