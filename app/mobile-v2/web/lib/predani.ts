import { useLayoutEffect, useState } from 'react';
import { api, ApiChyba } from '@client/api';
import type { PohledZarizeni } from '@client/lib/zarizeni';
import type { Device } from '@shared/schema';
import type { VydatRequest } from '@shared/udalosti';

type Pokyn = { vydat: VydatRequest } | { vratit: string | null };
type Stav = 'ceka' | 'potvrzeno' | 'odlozeno' | 'nejiste';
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

/** Zůstává u obrazovky oddělení nebo detailu, zatímco se původní formulář zavře. */
export function usePredani(seznam: PohledZarizeni[]) {
  const [pokusy, setPokusy] = useState<Predani[]>([]);
  const platne: Predani[] = [];
  const zpravy = [];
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
    if (zaostava || (!zmena.vydani && faze === 'po' && stav !== 'potvrzeno')) blokovane.add(p.device.id);
    zpravy.push({
      id: p.device.id,
      nazev: p.device.nazev,
      text: (zmena.vydani ? VYDANI : VRACENI)[stav],
      zaostava,
      zavrit: zmena.stav === 'ceka' || zaostava ? undefined : () => setPokusy((s) => s.filter((a) => a.pokus !== zmena.pokus)),
    });
  }
  useLayoutEffect(() => {
    if (platne.length !== pokusy.length || platne.some((p, i) => p !== pokusy[i])) setPokusy(platne);
  });

  async function predat(vybrany: Device, pokyn: Pokyn) {
    const p = seznam.find((m) => cil(m.device) === cil(vybrany));
    if (!p || ('vratit' in pokyn && (p.navstevaId ?? null) !== pokyn.vratit)) {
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
    setPokusy((s) => [...s.filter((a) => a.cil !== novy.cil), novy]);
    // Opožděný výsledek nesmí obnovit zahozený pokus ani přepsat novější.
    function dokoncit(stav: Stav) {
      setPokusy((s) => s.map((a) => a.pokus === pokus ? { ...a, stav } : a));
    }
    try {
      const r = 'vydat' in pokyn ? await api.vydat(id, pokyn.vydat, p.device) : await api.vratit(id, pokyn.vratit);
      dokoncit(r.odlozeno ? 'odlozeno' : 'potvrzeno');
    } catch (e) {
      if (e instanceof ApiChyba && e.status >= 400 && e.status < 500 && e.status !== 408) {
        setPokusy((s) => s.filter((a) => a.pokus !== pokus));
        throw e;
      }
      dokoncit('nejiste');
      throw new ApiChyba(0, { chyba: (novy.vydani ? VYDANI : VRACENI).nejiste });
    }
  }

  return { zpravy, predat, blokovane };
}

export type PredaniMedvidka = ReturnType<typeof usePredani>;
