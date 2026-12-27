/**
 * Režim prezentace: čistá logika bez Reactu (přepis s překlady, nové přivolání, výběr upozornění).
 * Kroky vyšetření a strach počítají sdílené části z client/vysetreni/.
 */
import type { SpojeniZarizeni, UlozenaUdalost, Upozorneni } from '@shared/udalosti';
import { jeMekkaProsba, jePrivolani, jeVCesta, mimoNavstevu } from '../../alerts/privolani';
import { CEKA_NA_POTVRZENI } from '../../lib/zarizeni';

export const POCET_VET = 8;
/** bez vydaného dítěte se ukazuje jen nedávný rozhovor, ať na plátně nezůstane včerejší dítě */
export const NEDAVNE_MS = 2 * 60 * 60_000;

export interface Veta {
  id: string;
  kdo: 'dite' | 'hugo' | 'sestra';
  text: string;
  /** český překlad (dítě nemluví česky) */
  preklad?: string;
  cas: string;
}

/** Jen to, co z návštěvy potřebujeme k výběru vět. */
export interface OknoPrepisu {
  /** ISO začátek aktivní návštěvy */
  zacatek: string;
  dite_jmeno: string;
}

/**
 * Posledních několik vět rozhovoru. Hugova replika může nést `preklad` (své věty) a `preklad_dite`
 * (poslední věty dítěte před ní), ten se doplní k té dětské větě.
 * U vydaného dítěte se berou jen věty od začátku jeho návštěvy: na plátno nesmí rozhovor předchozího dítěte.
 */
export function vetyPrepisu(udalosti: UlozenaUdalost[], navsteva: OknoPrepisu | null, ted: number, pocet = POCET_VET): Veta[] {
  const od = navsteva && navsteva.dite_jmeno ? Date.parse(navsteva.zacatek) : ted - NEDAVNE_MS;
  const vety: Veta[] = [];
  let posledniDite = -1;
  for (const u of udalosti) {
    if (u.typ !== 'replika' || u.kdo === 'system') continue;
    if (Date.parse(u.cas) < od) continue;
    if (u.kdo === 'hugo' && u.preklad_dite && posledniDite >= 0) {
      vety[posledniDite] = { ...vety[posledniDite], preklad: u.preklad_dite };
      posledniDite = -1;
    }
    if (u.kdo === 'dite') posledniDite = vety.length;
    vety.push({ id: u.id, kdo: u.kdo, text: u.text, preklad: u.kdo === 'hugo' ? u.preklad : undefined, cas: u.cas });
  }
  return vety.slice(-pocet);
}

/**
 * Která přivolání jsou od posledního pohledu nová (kvůli červenému bliknutí).
 * `videne === null` = první pohled po otevření: nic nebliká, jen se zapamatuje.
 */
export function novaPrivolani(upozorneni: Upozorneni[], videne: Set<string> | null): { nova: Upozorneni[]; videne: Set<string> } {
  // prosba dítěte (deka, pití) obrazovku nečervená: má vlastní kartu a tichý zvuk
  const cekajici = upozorneni.filter((u) => u.stav === 'nove' && jePrivolani(u) && !jeMekkaProsba(u));
  const dalsi = new Set(videne ?? []);
  const nova = videne ? cekajici.filter((u) => !videne.has(u.id)) : [];
  for (const u of cekajici) dalsi.add(u.id);
  return { nova, videne: dalsi };
}

export type KartaUpozorneni =
  | { typ: 'vola'; u: Upozorneni; dalsich: number }
  | { typ: 'prosba'; u: Upozorneni; dalsich: number }
  | { typ: 'jde'; u: Upozorneni }
  | { typ: 'posledni'; u: Upozorneni }
  | { typ: 'nic' };

/**
 * Co ukázat vpravo dole. Čekající přivolání má přednost, i když je od jiného medvídka (nesmí zapadnout);
 * `cekajici` už je seřazené podle naléhavosti. Potom „někdo jde“ a poslední upozornění vybraného medvídka
 * (od začátku jeho návštěvy).
 */
export function kartaUpozorneni(
  upozorneni: Upozorneni[],
  cekajici: Upozorneni[],
  zarizeni: string,
  od: string | null,
  prosby: Upozorneni[] = [],
): KartaUpozorneni {
  // Dřívější přivolání a zápůjčky se řeší samostatně, i když jde o stejného medvídka.
  const vybrany = cekajici.find((u) => !mimoNavstevu(u) && u.zarizeni === zarizeni) ?? cekajici[0];
  if (vybrany) return { typ: 'vola', u: vybrany, dalsich: cekajici.length - 1 };
  // FÁZE 6: čekající prosba dítěte (po přivolání, před „někdo jde“)
  const cekajiciProsby = prosby.filter((u) => !mimoNavstevu(u) && u.stav === 'nove');
  const prosba = cekajiciProsby.find((u) => u.zarizeni === zarizeni) ?? cekajiciProsby[0];
  if (prosba) return { typ: 'prosba', u: prosba, dalsich: cekajiciProsby.length - 1 };
  const meze = od ? Date.parse(od) : -Infinity;
  const moje = upozorneni
    .filter((u) => !mimoNavstevu(u) && u.zarizeni === zarizeni && Date.parse(u.cas) >= meze)
    .sort((a, b) => b.cas.localeCompare(a.cas));
  const jde = moje.find((u) => jePrivolani(u) && jeVCesta(u));
  if (jde) return { typ: 'jde', u: jde };
  return moje[0] ? { typ: 'posledni', u: moje[0] } : { typ: 'nic' };
}

type StavSpojeni = Pick<SpojeniZarizeni, 'pripojeno' | 'stav' | 'v_rozhovoru' | 'nepotvrzeno'>;

/** Na plátně ukážeme klid jen po výslovném hlášení medvídka mimo rozhovor. */
export function stavMedvidka(spojeni: StavSpojeni | null | undefined): { text: string; tone: 'ok' | 'offline' | 'danger' | 'warn' } {
  if (spojeni?.nepotvrzeno) return { text: CEKA_NA_POTVRZENI[spojeni.nepotvrzeno], tone: 'warn' };
  if (!spojeni?.pripojeno) return { text: 'Odpojený', tone: 'offline' };
  switch (spojeni.stav) {
    case 'chyba': return { text: 'Chyba', tone: 'danger' };
    case 'poslouchá': return { text: 'Poslouchá', tone: 'ok' };
    case 'přemýšlí': return { text: 'Přemýšlí', tone: 'ok' };
    case 'mluví': return { text: 'Mluví', tone: 'ok' };
    case 'wifi': return { text: 'Připojuje se k Wi-Fi', tone: 'offline' };
    case 'start': return { text: 'Spouští se', tone: 'offline' };
  }
  if (spojeni.v_rozhovoru) return { text: 'V rozhovoru', tone: 'ok' };
  if (spojeni.stav === 'klid' && spojeni.v_rozhovoru === false) return { text: 'V klidu', tone: 'ok' };
  return { text: 'Připojený', tone: 'offline' };
}
