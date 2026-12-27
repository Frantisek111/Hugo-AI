import { useLayoutEffect, useRef, useState } from 'react';
import { api, ApiChyba } from '../api';
import type { PohledZarizeni } from '../lib/zarizeni';
import { stejnyCil } from '@shared/predani';
import type { Device } from '@shared/schema';
import type { VydatRequest } from '@shared/udalosti';

type Pokyn = { vydat: VydatRequest } | { vratit: string | null; revize: string };
type Stav = 'ceka' | 'potvrzeno' | 'odlozeno' | 'nejiste';
export interface PredaniMedvidka {
  predat: (vybrany: Device, pokyn: Pokyn) => Promise<void>;
  zpravy: {
    id: string;
    nazev: string;
    text: string;
    zaostava: boolean;
    stav: Stav | 'prehled';
    pokus: symbol;
    zavrit?: () => void;
  }[];
  blokovane: Set<string>;
}

type Snimek =
  | { faze: 'pred' | 'cast'; navsteva: string | null; jmeno: string; vek: string; vysetreni?: string }
  | { faze: 'po'; navsteva: string | null };
interface Predani {
  pokus: symbol;
  cil: string;
  vydani: boolean;
  snimek: Snimek;
  cekalo?: boolean;
  stav: Stav;
}

function cil(d: Pick<Device, 'id' | 'mac' | 'oddeleni'>) {
  return JSON.stringify([d.id, d.mac, d.oddeleni]);
}

// Zápis zařízení a zápis návštěvy mohou přijít ve dvou snímcích. Mezikrok nikdy
// nestačí k potvrzení. Po předání si ponecháme jen číslo návštěvy, bez údajů dítěte.
function posun({ vydani, snimek: s }: Predani, p: PohledZarizeni): Snimek | null {
  const navsteva = p.navstevaId ?? null;
  if (s.faze === 'po') return p.vydan === vydani && navsteva === s.navsteva ? s : null;
  const { CHILD_NAME: jmeno, CHILD_AGE: vek, PROCEDURE: vysetreni } = p.device;
  if (vydani) {
    if (!p.vydan) return s.faze === 'pred' ? s : null;
    if (s.jmeno !== jmeno || s.vek !== vek || s.vysetreni !== vysetreni) return null;
    if (!navsteva) return s.faze === 'cast' ? s : { ...s, faze: 'cast' };
    if (s.navsteva && s.navsteva !== navsteva) return null;
  } else if (p.vydan) {
    if (navsteva !== s.navsteva) return null;
    if (navsteva && !jmeno && !vek && s.faze === 'pred') {
      return { faze: 'cast', navsteva, jmeno: '', vek: '' };
    }
    return jmeno === s.jmeno && vek === s.vek ? s : null;
  }
  return { faze: 'po', navsteva };
}

function aktualni(pokus: Predani, p: PohledZarizeni): Predani | null {
  const snimek = posun(pokus, p);
  if (!snimek) return null;
  if (snimek !== pokus.snimek) pokus = { ...pokus, snimek };
  const ceka = p.spojeni?.nepotvrzeno;
  if (!pokus.cekalo && ceka === (pokus.vydani ? 'vydat' : 'vratit')) return { ...pokus, cekalo: true };
  // Po skutečném přechodu z čekajícího na vyřízený příkaz už staré varování neplatí.
  if (pokus.cekalo && snimek.faze === 'po' && !ceka && p.spojeni?.pripojeno && pokus.stav === 'odlozeno') return null;
  return pokus;
}

const VYDANI: Record<Stav | 'prehled', string> = {
  prehled: 'Čekáme na aktualizaci přehledu. Medvídka zatím dítěti nepředávejte.',
  ceka: 'Čekáme na potvrzení vydání. Medvídka zatím dítěti nepředávejte.',
  potvrzeno: 'Medvídek potvrdil vydání.',
  odlozeno: 'Centrum vydání uložilo. Než medvídka předáte dítěti, počkejte na jeho potvrzení.',
  nejiste: 'Centrum nepotvrdilo vydání. Zkontrolujte stav medvídka. Zatím ho dítěti nepředávejte.',
};
const VRACENI: Record<Stav | 'prehled', string> = {
  prehled: 'Čekáme na aktualizaci přehledu. Medvídka zatím nepředávejte dalšímu dítěti.',
  ceka: 'Čekáme na potvrzení smazání. Medvídka zatím nepředávejte dalšímu dítěti.',
  potvrzeno: 'Medvídek potvrdil smazání údajů. Nyní ho očistěte.',
  odlozeno: 'Centrum vrácení uložilo. Medvídek zatím nepotvrdil smazání údajů. Nepředávejte ho dalšímu dítěti.',
  nejiste: 'Centrum nepotvrdilo vrácení. Smazání údajů není potvrzené. Zkontrolujte medvídka a nepředávejte ho dalšímu dítěti.',
};

/** Patří nad formuláře předání, ale dovnitř přihlášeného pohledu oddělení. */
export function usePredani(seznam: PohledZarizeni[]): PredaniMedvidka {
  const [pokusy, setPokusy] = useState<Predani[]>([]);
  const odesilane = useRef(new Set<string>());
  const platne: Predani[] = [];
  const zpravy: PredaniMedvidka['zpravy'] = [];
  const blokovane = new Set<string>();
  for (const puvodni of pokusy) {
    const p = seznam.find((m) => cil(m.device) === puvodni.cil);
    if (!p) continue;
    const zmena = aktualni(puvodni, p);
    if (!zmena) continue;
    platne.push(zmena);
    const faze = zmena.snimek.faze;
    if (zmena.stav === 'ceka' && faze === 'pred') continue;
    const zaostava = faze === 'cast' || (faze === 'pred' && zmena.stav !== 'nejiste');
    const stav = zaostava && zmena.stav === 'potvrzeno' ? 'prehled' : zmena.stav;
    if (zaostava || (faze === 'po' && stav !== 'potvrzeno' && (!zmena.vydani || !p.spojeni?.nepotvrzeno))) blokovane.add(p.device.id);
    zpravy.push({
      id: p.device.id,
      nazev: p.device.nazev,
      text: (zmena.vydani ? VYDANI : VRACENI)[stav],
      zaostava,
      stav,
      pokus: zmena.pokus,
      zavrit: zmena.stav === 'ceka' || zaostava ? undefined : () => setPokusy((s) => s.filter((a) => a.pokus !== zmena.pokus)),
    });
  }
  useLayoutEffect(() => {
    if (platne.length !== pokusy.length || platne.some((p, i) => p !== pokusy[i])) setPokusy(platne);
  });

  async function predat(vybrany: Device, pokyn: Pokyn) {
    const p = seznam.find((m) => cil(m.device) === cil(vybrany));
    // Po vydání se místnost může záměrně změnit. Před odesláním však musí odpovídat původnímu výběru.
    if (!p || !stejnyCil(p.device, vybrany) || ('vratit' in pokyn && (
      !p.revizeVraceni || p.revizeVraceni !== pokyn.revize || (p.navstevaId ?? null) !== pokyn.vratit
    ))) {
      throw new ApiChyba(409, { chyba: 'Zkontrolujte medvídka a návštěvu na oddělení.' });
    }
    const { id } = p.device;
    const pokus = Symbol();
    const novy: Predani = {
      pokus, cil: cil(p.device), vydani: 'vydat' in pokyn, stav: 'ceka',
      snimek: 'vydat' in pokyn
        ? { faze: 'pred', navsteva: pokyn.vydat.navsteva ?? null, jmeno: pokyn.vydat.jmeno, vek: pokyn.vydat.vek, vysetreni: pokyn.vydat.vysetreni }
        : { faze: 'pred', navsteva: pokyn.vratit, jmeno: p.device.CHILD_NAME, vek: p.device.CHILD_AGE },
    };
    // Dvojí kliknutí může předběhnout překreslení. Vrácení jiné návštěvy je samostatný pokyn.
    const klic = JSON.stringify([novy.cil, novy.vydani, 'vratit' in pokyn ? pokyn.vratit : null]);
    if (odesilane.current.has(klic)) {
      throw new ApiChyba(429, { chyba: 'Příkaz už byl odeslán. Počkejte na odpověď Centra.' });
    }
    odesilane.current.add(klic);
    setPokusy((s) => [...s.filter((a) => a.cil !== novy.cil), novy]);
    // Opožděný výsledek nesmí obnovit zahozený pokus ani přepsat novější.
    function dokoncit(stav: Stav) {
      setPokusy((s) => s.map((a) => a.pokus === pokus ? { ...a, stav } : a));
    }
    try {
      const r = 'vydat' in pokyn ? await api.vydat(id, pokyn.vydat, vybrany) : await api.vratit(id, pokyn.vratit, pokyn.revize);
      dokoncit(r.odlozeno ? 'odlozeno' : 'potvrzeno');
    } catch (e) {
      if (e instanceof ApiChyba && e.status >= 400 && e.status < 500 && e.status !== 408) {
        setPokusy((s) => s.filter((a) => a.pokus !== pokus));
        throw e;
      }
      dokoncit('nejiste');
      throw new ApiChyba(0, { chyba: (novy.vydani ? VYDANI : VRACENI).nejiste });
    } finally {
      odesilane.current.delete(klic);
    }
  }

  return { zpravy, predat, blokovane };
}
