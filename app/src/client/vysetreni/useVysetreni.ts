/**
 * Živý pohled na jedno vyšetření: co ví server (návštěva ve snapshotu) a co medvídek hlásí ve stavu.
 * Návštěva má přednost, protože je pravda serveru pro tohoto malého pacienta. Bez ní (starší server)
 * se použije jen to, co medvídek poslal ve stavu.
 */
import { useEffect, useRef, useState } from 'react';
import { PROCEDURA_POPIS, type Device, type Snapshot } from '@shared/schema';
import type { Jazyk, Krok } from '@shared/protokol';
import type { SpojeniZarizeni, UlozenaUdalost } from '@shared/udalosti';
import type { KrokCas, Navsteva } from '@shared/vysetreni';
import { api } from '../api';
import { useLive, useSseEvent } from '../hooks/useLive';
import { dychaniBezi, jeJazyk, krokyVysetreni, platnyKrok } from './model';

export interface PohledVysetreni {
  device: Device;
  spojeni: SpojeniZarizeni | null;
  navsteva: Navsteva | null;
  /** klíč vyšetření (vždy platný: prázdné = odber) */
  vysetreni: 'odber' | 'ekg' | 'uzv' | 'jine';
  vysetreniText: string;
  kroky: readonly Krok[];
  /** aktuální krok, nebo null, dokud nic nezačalo */
  faze: Krok | null;
  dychani: boolean;
  osa: readonly KrokCas[];
  jazyk: Jazyk;
  pred: number | null;
  po: number | null;
  souhrn: { text: string; cas: string; aktualizovano?: boolean } | null;
  /** medvídek je připojený a smí dostat příkaz */
  dostupny: boolean;
  /** medvídek je u dítěte */
  vydan: boolean;
}

const cislo = (n: number | null | undefined) => (typeof n === 'number' ? n : null);
const KLICE = ['odber', 'ekg', 'uzv', 'jine'] as const;

/** Čistá část: složí pohled ze snapshotu. Vrací null, když zařízení neexistuje. */
export function slozitVysetreni(snapshot: Pick<Snapshot, 'zarizeni' | 'spojeni' | 'navstevy'> | null, id: string): PohledVysetreni | null {
  const device = snapshot?.zarizeni.find((d) => d.id === id);
  if (!snapshot || !device) return null;
  const spojeni = snapshot.spojeni?.[id] ?? null;
  const navsteva = snapshot.navstevy?.[id] ?? null;
  const surove = navsteva?.vysetreni || device.PROCEDURE || 'odber';
  const vysetreni = (KLICE as readonly string[]).includes(surove) ? (surove as PohledVysetreni['vysetreni']) : 'odber';
  const kroky = krokyVysetreni(vysetreni);
  const faze = platnyKrok(kroky, navsteva ? navsteva.faze_aktualni : spojeni?.faze);
  const jazyk = [navsteva?.jazyk, spojeni?.jazyk, device.jazyk].find(jeJazyk) ?? 'cs';
  return {
    device,
    spojeni,
    navsteva,
    vysetreni,
    vysetreniText: PROCEDURA_POPIS[vysetreni],
    kroky,
    faze,
    dychani: dychaniBezi(spojeni?.dychani, faze),
    osa: navsteva?.casova_osa ?? [],
    jazyk,
    pred: cislo(navsteva ? navsteva.strach.pred : spojeni?.strach_pred),
    po: cislo(navsteva ? navsteva.strach.po : spojeni?.strach_po),
    souhrn: navsteva?.souhrn ?? null,
    dostupny: Boolean(spojeni?.pripojeno && !spojeni.nepotvrzeno),
    vydan: Boolean(navsteva || device.CHILD_NAME || device.CHILD_AGE || device.pamet?.length || device.pas),
  };
}

export function useVysetreni(id: string): PohledVysetreni | null {
  const { snapshot, spojeni } = useLive();
  const pohled = slozitVysetreni(snapshot, id);
  return pohled && spojeni !== 'pripojeno' ? { ...pohled, dostupny: false } : pohled;
}

/**
 * Čtení přepisu se zapisuje do historie.log (kdo, kdy, které zařízení). Proto se přepis při živém sledování
 * nenačítá po každé větě, ale nejvýš jednou za tuto dobu.
 */
const NEJKRATSI_PRODLEVA_MS = 8000;

type Replika = Extract<UlozenaUdalost, { typ: 'replika' }>;
export interface PosledniRadky { hugo: Replika | null; dite: Replika | null }

/**
 * Poslední věta Huga a dítěte z přepisu. Přepis se čte jen když je potřeba (zapnuto) a po každé nové replice
 * (SSE „rozhovor“). Zamčená obrazovka nebo chybějící oprávnění vrátí prázdno, nic dalšího se neukazuje.
 */
export function usePosledniRadky(id: string, zapnuto = true): PosledniRadky {
  const [radky, setRadky] = useState<{ id: string; hodnota: PosledniRadky }>();
  const obnovit = useRef<() => void>(() => {});

  useEffect(() => {
    if (!zapnuto) return;
    let aktivni = true;
    let bezi = false;
    let znovu = false;
    let casovac: ReturnType<typeof setTimeout> | undefined;
    let naposledy = 0;
    async function nacist() {
      bezi = true;
      naposledy = Date.now();
      znovu = false;
      try {
        const udalosti = await api.rozhovory(id);
        if (!aktivni) return;
        const repliky = udalosti.filter((u): u is Replika => u.typ === 'replika');
        const posledni = (kdo: Replika['kdo']) => [...repliky].reverse().find((r) => r.kdo === kdo) ?? null;
        setRadky({ id, hodnota: { hugo: posledni('hugo'), dite: posledni('dite') } });
      } catch {
        /* bez oprávnění nebo při výpadku zůstane poslední známá hodnota; chybu hlásí ostatní části obrazovky */
      } finally {
        bezi = false;
        if (znovu && aktivni) naplanovat();
      }
    }
    function naplanovat() {
      if (!aktivni) return;
      if (bezi) { znovu = true; return; }
      if (casovac !== undefined) return;
      const cekat = naposledy === 0 ? 250 : Math.max(250, NEJKRATSI_PRODLEVA_MS - (Date.now() - naposledy));
      casovac = setTimeout(() => { casovac = undefined; void nacist(); }, cekat);
    }
    obnovit.current = naplanovat;
    naplanovat();
    return () => { aktivni = false; clearTimeout(casovac); };
  }, [id, zapnuto]);

  useSseEvent<{ zarizeni: string }>('rozhovor', ({ zarizeni }) => {
    if (zarizeni === id) obnovit.current();
  });

  return radky?.id === id ? radky.hodnota : { hugo: null, dite: null };
}
