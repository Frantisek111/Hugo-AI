import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Settings, SettingsPatch } from '@shared/schema';
import type { HlasOddeleni } from '@shared/hlas';
import { api, ApiChyba } from '../api';
import {
  odpovidaZmenam, revizeSekce, stejnaRevize, ZMENA_NASTAVENI, type RevizeNastaveni,
} from '../lib/potvrzeniNastaveni';
import { useToast } from '../ui';
import { aktualniZiveUdaje, useLive } from './useLive';

type Uprava<T> = { pred: T; draft: T; verze: RevizeNastaveni | null };
type Zapis = { zmena: SettingsPatch; zprava: string };
type Chyba = { text: string; pole?: Record<string, string> };

const NEPOTVRZENO = 'Centrum nepotvrdilo uložení. Zkontrolujte změny, než budete pokračovat.';
const ZMENENO = 'Nastavení se mezitím změnilo. Vaše úpravy zůstaly ve formuláři. Po zahození změn uvidíte aktuální hodnoty.';

/** Zdroj sledujeme jen do první úpravy. Verzi bereme ze stejného snímku jako hodnoty ve formuláři. */
export function useDraft<T>(source: T, klice: readonly (keyof Settings)[], zmeneno = ZMENENO) {
  const { snapshot, spojeni } = useLive();
  const toast = useToast();
  const [uprava, upravit] = useState<Uprava<T> | null>(null);
  const [chyba, nastavitChybu] = useState<Chyba | null>(null);
  const [konflikt, zastavit] = useState(false);
  const [prace, nastavitPraci] = useState<'zapis' | 'kontrola' | null>(null);
  const [cekani, cekat] = useState<Zapis | null>(null);
  const [nejiste, overit] = useState<SettingsPatch | null>(null);
  const [ulozeno, potvrdit] = useState<SettingsPatch | null>(null);
  const probiha = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => probiha.current?.abort(), []);

  const verze = revizeSekce(snapshot?.revize_nastaveni, klice);
  const zive = !!verze && spojeni === 'pripojeno' && !snapshot?.zamceno;
  const saving = !!prace || !!cekani;
  const jinaVerze = !!uprava && zive && !stejnaRevize(uprava.verze, verze);
  const zastarale = konflikt || (jinaVerze && !saving && !nejiste);
  useLayoutEffect(() => {
    if (zastarale) zastavit(true);
  }, [zastarale]);

  function setDraft(next: T | ((prev: T) => T)) {
    if (saving || nejiste) return;
    nastavitChybu(null);
    potvrdit(null);
    upravit((predchozi) => {
      const puvodni = predchozi ?? { pred: source, draft: source, verze };
      const draft = typeof next === 'function' ? (next as (prev: T) => T)(puvodni.draft) : next;
      return { ...puvodni, draft };
    });
  }

  function reset() {
    if (saving) return;
    upravit(null);
    nastavitChybu(null);
    zastavit(false);
    overit(null);
    potvrdit(null);
  }

  // I po platném potvrzení čekáme na nové hodnoty v živém přehledu. Starý snímek nesmí přepsat formulář.
  useEffect(() => {
    if (cekani && zive && snapshot && odpovidaZmenam(snapshot.nastaveni, cekani.zmena)) {
      cekat(null);
      upravit(null);
      nastavitChybu(null);
      overit(null);
      potvrdit(cekani.zmena);
      toast.show({ tone: 'ok', text: cekani.zprava });
    }
  }, [cekani, zive, snapshot, toast]);
  useEffect(() => {
    if (!cekani) return;
    const casovac = window.setTimeout(() => {
      cekat(null);
      overit(cekani.zmena);
      nastavitChybu({ text: 'Uložené hodnoty se v přehledu zatím neobjevily. Zkontrolujte změny.' });
    }, 6_000);
    return () => window.clearTimeout(casovac);
  }, [cekani]);

  async function save(zmena: SettingsPatch, zprava: string, hlas?: HlasOddeleni) {
    if (!uprava?.verze || !zive || zastarale || saving || nejiste || probiha.current) return;
    const rizeni = new AbortController();
    probiha.current = rizeni;
    nastavitPraci('zapis');
    nastavitChybu(null);
    try {
      await api.ulozitNastaveni(zmena, uprava.verze, rizeni.signal, hlas);
      if (!rizeni.signal.aborted) cekat({ zmena, zprava });
    } catch (e) {
      if (rizeni.signal.aborted) return;
      if (!(e instanceof ApiChyba) || e.status === 0) {
        overit(zmena);
        nastavitChybu({ text: NEPOTVRZENO });
      } else if (e.status === 409 && e.message === ZMENA_NASTAVENI) {
        zastavit(true);
      } else {
        const text = zmena.oddeleni && e.status === 409
          ? `Oddělení se nepodařilo uložit. ${e.message} Rozpracované změny zůstaly ve formuláři.`
          : e.message;
        nastavitChybu({ text, pole: e.data.pole });
      }
    } finally {
      probiha.current = null;
      if (!rizeni.signal.aborted) nastavitPraci(null);
    }
  }

  /** Po ztrátě odpovědi je další akcí čtení. Žádný časovač ani obnovení spojení zápis nezopakuje. */
  async function zkontrolovat() {
    if (!nejiste || !uprava || probiha.current || saving) return;
    const rizeni = new AbortController();
    probiha.current = rizeni;
    nastavitPraci('kontrola');
    try {
      const stav = await api.zkontrolovatNastaveni(klice, rizeni.signal);
      if (rizeni.signal.aborted) return;
      const zivy = aktualniZiveUdaje();
      if (zivy.spojeni !== 'pripojeno' || !stejnaRevize(stav.verze, revizeSekce(zivy.snapshot?.revize_nastaveni, klice))) {
        nastavitChybu({ text: 'Čekáme na aktuální přehled. Po obnovení spojení zkontrolujte změny znovu.' });
        return;
      }
      overit(null);
      if (odpovidaZmenam(stav.nastaveni, nejiste)) {
        cekat({ zmena: nejiste, zprava: 'Centrum používá zadané hodnoty.' });
      } else if (!stejnaRevize(stav.verze, uprava.verze)) {
        zastavit(true);
      } else {
        nastavitChybu({ text: 'V Centru jsou původní hodnoty. Zkontrolujte své úpravy a případně je uložte znovu.' });
      }
    } catch {
      if (!rizeni.signal.aborted) nastavitChybu({ text: 'Nastavení se nepodařilo ověřit. Zkuste kontrolu znovu.' });
    } finally {
      probiha.current = null;
      if (!rizeni.signal.aborted) nastavitPraci(null);
    }
  }

  const chybaSpojeni = !zive && !!uprava && !saving && !nejiste;
  return {
    draft: uprava ? uprava.draft : source, pred: uprava ? uprava.pred : source,
    dirty: !!uprava, setDraft, reset, save, saving, zastarale,
    ulozeno: !!ulozeno && !!snapshot && zive && odpovidaZmenam(snapshot.nastaveni, ulozeno),
    invalid: !zive || zastarale || !!nejiste,
    error: zastarale ? zmeneno : chybaSpojeni ? 'Chybí aktuální přehled z Centra. Vaše úpravy zůstaly ve formuláři.' : chyba?.text,
    pole: chyba?.pole,
    onCheck: nejiste ? zkontrolovat : undefined,
  };
}
