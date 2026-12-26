/**
 * Živý pohled na jedno vyšetření: co ví server (návštěva ve snapshotu) a co medvídek hlásí ve stavu.
 * Návštěva má přednost, protože je pravda serveru pro tohoto malého pacienta. Bez ní (starší server)
 * se použije jen to, co medvídek poslal ve stavu.
 */
import { PROCEDURA_POPIS, type Device, type Snapshot } from '@shared/schema';
import type { Jazyk, Krok } from '@shared/protokol';
import type { SpojeniZarizeni, UlozenaUdalost } from '@shared/udalosti';
import type { KrokCas, Navsteva } from '@shared/vysetreni';
import { useLive } from '../hooks/useLive';
import { usePrepisNavstevy } from '../hooks/usePrepisNavstevy';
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

function posledniRadky(udalosti: UlozenaUdalost[]): PosledniRadky {
  const radky: PosledniRadky = { hugo: null, dite: null };
  for (const u of udalosti) {
    if (u.typ === 'replika' && (u.kdo === 'hugo' || u.kdo === 'dite')) radky[u.kdo] = u;
  }
  return radky;
}

/**
 * Poslední věta Huga a dítěte z přepisu. Přepis se čte jen když je potřeba (zapnuto) a po každé nové replice
 * (SSE „rozhovor“). Zamčená obrazovka nebo chybějící oprávnění vrátí prázdno, nic dalšího se neukazuje.
 */
export function usePosledniRadky(id: string, zapnuto = true): PosledniRadky {
  const { data } = usePrepisNavstevy(id, posledniRadky, { zapnuto, nejkratsiProdleva: NEJKRATSI_PRODLEVA_MS });
  return data ?? { hugo: null, dite: null };
}
