import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { NabidkaPacientu } from '@shared/iris';
import { api, ApiChyba } from '../api';
import { useUcet } from '../ucty/ucet';
import { ceskeDatum, vysledkyProDotaz } from './pacient';

const prazdne = { hledat: '', datum: '' };
type Pole = typeof prazdne;
type Vysledek = NabidkaPacientu & { dotaz: string };
const klic = ({ hledat, datum }: Pole) => JSON.stringify([hledat.trim(), datum.trim()]);

function zprava(v: Vysledek | null, odeslano: boolean) {
  if (v?.dalsi) return 'Záznamů je příliš mnoho. Upřesněte jméno nebo doplňte datum narození.';
  if (v?.nejednoznacne) return 'Některé děti mají stejné jméno i datum narození. Tyto záznamy nelze vybrat. Ověřte údaje v nemocničním systému.';
  if (!v || !odeslano) return '';
  return v.pacienti.length ? 'Před výběrem ověřte jméno a datum narození.' : 'Žádný odpovídající záznam. Zkontrolujte jméno a datum narození.';
}

/** Ověření dostupnosti je bez jména. Dotaz na dítě vznikne jen na pokyn personálu, nikdy z filtru čekárny. */
export function usePacienti(oddeleni: string | undefined) {
  const { uzivatel, zamceno } = useUcet();
  const rozsah = oddeleni && uzivatel && !zamceno && !uzivatel.musi_zmenit_heslo
    && (uzivatel.role === 'spravce' || uzivatel.oddeleni.includes(oddeleni))
    ? JSON.stringify([oddeleni, uzivatel.id, uzivatel.role, uzivatel.oddeleni]) : null;
  const [pole, nastavit] = useState<Pole>(prazdne);
  const [otevreno, rozbalit] = useState(false);
  const [zapnuto, povolit] = useState(false);
  const [bezi, cekat] = useState(false);
  const [vysledek, ulozit] = useState<Vysledek | null>(null);
  const [chyba, ohlasit] = useState('');
  const pozadavek = useRef<AbortController>();

  const zmenit = useCallback((hodnoty: Pole) => {
    pozadavek.current?.abort();
    nastavit(hodnoty);
    ulozit(null);
    ohlasit('');
    cekat(false);
  }, []);

  const odeslat = useCallback(async (hodnoty: Pole, overeni = false) => {
    if (!rozsah) return;
    zmenit(hodnoty);
    const hledat = hodnoty.hledat.trim();
    const narozeni = ceskeDatum(hodnoty.datum);
    if (!overeni && !/^\p{L}[\p{L}\p{M}'’‐‑-]*$/u.test(hledat)) {
      ohlasit('Zadejte pouze křestní jméno dítěte.');
      return;
    }
    if (hodnoty.datum.trim() && !narozeni) {
      ohlasit('Zadejte platné datum narození, například 7. 3. 2020.');
      return;
    }
    const p = new AbortController();
    pozadavek.current = p;
    cekat(true);
    const limit = window.setTimeout(() => {
      p.abort();
      cekat(false);
      povolit(true);
      ohlasit('Nemocniční systém neodpověděl včas. Zkuste to znovu.');
    }, 22_000);
    p.signal.addEventListener('abort', () => window.clearTimeout(limit), { once: true });
    try {
      const v = await api.iris.pacienti({ hledat, narozeni, oddeleni }, p.signal);
      if (p.signal.aborted) return;
      if (typeof v?.zapnuto !== 'boolean' || !Array.isArray(v.pacienti) || typeof v.dalsi !== 'boolean'
          || typeof v.nejednoznacne !== 'boolean') throw new Error();
      const pacienti = v.zapnuto && !v.dalsi ? v.pacienti.filter((d) => d && (!d.oddeleni || d.oddeleni === oddeleni)) : [];
      // Nekompatibilní služba bez rozlišení jednotlivých nabídek nesmí umožnit volbu jen podle ID.
      if (pacienti.some((d) => !d.fhir_vyber || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(d.fhir_vyber))) throw new Error();
      povolit(v.zapnuto);
      ulozit({ ...v, pacienti, dotaz: klic(hodnoty) });
      if (!v.zapnuto) rozbalit(false);
    } catch (e) {
      if (p.signal.aborted) return;
      if (e instanceof ApiChyba && [401, 403, 423].includes(e.status)) {
        rozbalit(false);
        povolit(false);
      } else {
        povolit(true);
        ohlasit('Údaje z nemocničního systému se nepodařilo načíst. Zkuste to znovu nebo zadejte dítě ručně.');
      }
    } finally {
      window.clearTimeout(limit);
      if (!p.signal.aborted) cekat(false);
    }
  }, [oddeleni, rozsah, zmenit]);

  useLayoutEffect(() => {
    povolit(false);
    rozbalit(false);
    zmenit(prazdne);
    let aktivni = true;
    if (rozsah) queueMicrotask(() => { if (aktivni) void odeslat(prazdne, true); });
    return () => {
      aktivni = false;
      pozadavek.current?.abort();
    };
  }, [odeslat, rozsah, zmenit]);

  const pacienti = vysledkyProDotaz(vysledek, klic(pole)) ?? [];
  return {
    ...pole, zapnuto, otevreno, bezi, chyba, pacienti, zprava: zprava(vysledek, Boolean(pole.hledat.trim())),
    otevrit: () => rozbalit(true),
    zavrit: () => { rozbalit(false); zmenit(prazdne); },
    zmenit: (p: Partial<Pole>) => zmenit({ ...pole, ...p }),
    vyhledat: () => { if (!bezi) void odeslat(pole); },
  };
}

export type HledaniDitete = ReturnType<typeof usePacienti>;
