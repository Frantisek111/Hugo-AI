import { useLayoutEffect, useState } from 'react';
import { api, ApiChyba } from '@client/api';
import { klicPredani, type PohledZarizeni } from '@client/lib/zarizeni';
import type { VydatRequest } from '@shared/udalosti';

type Pokyn = { vydat: VydatRequest } | { vratit: string | null };
type Stav = 'ceka' | 'potvrzeno' | 'odlozeno' | 'nejiste';
interface Predani {
  pokus: symbol;
  cil: string;
  pred: string;
  po?: string;
  cekalo?: boolean;
  vydani?: Pick<VydatRequest, 'navsteva' | 'jmeno' | 'vek' | 'vysetreni'>;
  stav: Stav;
}

function cil(p: PohledZarizeni) {
  return JSON.stringify([p.device.id, p.device.mac, p.device.oddeleni]);
}

// Snímek může přijít dřív než odpověď. Připustíme právě jeden očekávaný přechod.
// Při ručním vydání přidělí číslo návštěvy až Centrum. Potom už musí zůstat stejné.
function aktualni(pokus: Predani, p: PohledZarizeni): Predani | null {
  const klic = klicPredani(p);
  if (pokus.po && pokus.po !== klic) return null;
  if (!pokus.po && pokus.pred !== klic) {
    const v = pokus.vydani;
    if (v) {
      if (!p.navstevaId || (v.navsteva && p.navstevaId !== v.navsteva)
        || p.device.CHILD_NAME !== v.jmeno || p.device.CHILD_AGE !== v.vek || p.device.PROCEDURE !== v.vysetreni) return null;
    } else if (p.vydan) return null;
    pokus = { ...pokus, po: klic };
  }
  const ceka = p.spojeni?.nepotvrzeno;
  if (!pokus.cekalo && ceka === (pokus.vydani ? 'vydat' : 'vratit')) return { ...pokus, cekalo: true };
  // Po skutečném přechodu z čekajícího na vyřízený příkaz už staré varování neplatí.
  if (pokus.cekalo && pokus.po && !ceka && p.spojeni?.pripojeno && pokus.stav === 'odlozeno') return null;
  return pokus;
}

const VYDANI: Record<Stav, string> = {
  ceka: 'Čekáme na potvrzení vydání. Medvídka zatím dítěti nepředávejte.',
  potvrzeno: 'Medvídek potvrdil vydání.',
  odlozeno: 'Centrum vydání uložilo. Než medvídka předáte dítěti, počkejte na jeho potvrzení.',
  nejiste: 'Centrum nepotvrdilo vydání. Zkontrolujte stav medvídka. Zatím ho dítěti nepředávejte.',
};
const VRACENI: Record<Stav, string> = {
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
    const p = seznam.find((m) => cil(m) === puvodni.cil);
    if (!p) continue;
    const zmena = aktualni(puvodni, p);
    if (!zmena) continue;
    platne.push(zmena);
    if (zmena.stav === 'ceka' && !zmena.po) continue;
    // Odpověď může předběhnout snímek, ve kterém je medvídek ještě volný.
    const zaostava = !zmena.po && (zmena.stav === 'potvrzeno' || zmena.stav === 'odlozeno');
    if (zaostava || (!zmena.vydani && zmena.po && zmena.stav !== 'potvrzeno')) blokovane.add(p.device.id);
    zpravy.push({
      id: p.device.id,
      nazev: p.device.nazev,
      text: (zmena.vydani ? VYDANI : VRACENI)[zmena.stav],
      zavrit: zmena.stav === 'ceka' || zaostava ? undefined : () => setPokusy((s) => s.filter((a) => a.pokus !== zmena.pokus)),
    });
  }
  useLayoutEffect(() => {
    if (platne.length !== pokusy.length || platne.some((p, i) => p !== pokusy[i])) setPokusy(platne);
  });

  async function predat(id: string, pokyn: Pokyn) {
    const p = seznam.find((m) => m.device.id === id);
    if (!p) throw new ApiChyba(409, { chyba: 'Zkontrolujte výběr medvídka.' });
    const pokus = Symbol();
    const v = 'vydat' in pokyn ? pokyn.vydat : undefined;
    const novy: Predani = {
      pokus, cil: cil(p), pred: klicPredani(p), stav: 'ceka',
      vydani: v && { navsteva: v.navsteva, jmeno: v.jmeno, vek: v.vek, vysetreni: v.vysetreni },
    };
    setPokusy((s) => [...s.filter((a) => a.cil !== novy.cil), novy]);
    // Opožděný výsledek nesmí obnovit zahozený pokus ani přepsat novější.
    function dokoncit(stav: Stav) {
      setPokusy((s) => s.map((a) => a.pokus === pokus ? { ...a, stav } : a));
    }
    try {
      const r = 'vydat' in pokyn ? await api.vydat(id, pokyn.vydat) : await api.vratit(id, pokyn.vratit);
      dokoncit(r.odlozeno ? 'odlozeno' : 'potvrzeno');
    } catch (e) {
      if (e instanceof ApiChyba && e.status >= 400 && e.status < 500 && e.status !== 408) {
        setPokusy((s) => s.filter((a) => a.pokus !== pokus));
        throw e;
      }
      dokoncit('nejiste');
      throw new ApiChyba(0, { chyba: (v ? VYDANI : VRACENI).nejiste });
    }
  }

  return { zpravy, predat, blokovane };
}

export type PredaniMedvidka = ReturnType<typeof usePredani>;
