import { useMemo } from 'react';
import { useLive } from '@client/hooks/useLive';
import { useRole } from '@client/hooks/useRole';
import { pohledZarizeni, type PohledZarizeni } from '@client/lib/zarizeni';
import type { Device } from '@shared/schema';

/** I při zobrazení všech oddělení smí výběr a počítadla vycházet jen z dostupných zařízení. */
export function useMedvidci() {
  const { snapshot, spojeni } = useLive();
  const { spravce, oddeleni } = useRole();
  const medvidci = useMemo(() => snapshot ? snapshot.zarizeni
    .filter((d) => spravce || oddeleni.includes(d.oddeleni))
    .map((d) => pohledZarizeni(d, snapshot)) : [], [snapshot, spravce, oddeleni]);
  const povolena = (snapshot?.nastaveni.oddeleni ?? []).filter((o) => spravce || oddeleni.includes(o));
  const pripojeno = spojeni === 'pripojeno' && !!snapshot && !snapshot.zamceno;
  return { snapshot, spojeni, pripojeno, medvidci, povolena };
}

const podleMista = new Intl.Collator('cs', { numeric: true });

/** Předvolený medvídek musí být první v seznamu na oddělení. */
export function porovnatMisto(a: Device, b: Device) {
  return podleMista.compare(a.umisteni, b.umisteni) || podleMista.compare(a.nazev, b.nazev);
}

export const mluvi = (p: PohledZarizeni) => p.vRozhovoru || ['mluví', 'poslouchá', 'přemýšlí'].includes(p.spojeni?.stav ?? '');

/** Stejná podmínka v seznamu, detailu i těsně před vydáním. Vydání navíc vyžaduje živé spojení s Centrem. */
export function volny(p: PohledZarizeni): boolean {
  // Po připojení je stav do první zprávy medvídka neznámý.
  return !p.vydan && p.stav === 'online' && p.spojeni?.stav === 'klid' && !p.vRozhovoru;
}

export function duvodNedostupnosti(p: PohledZarizeni, pripojeno: boolean) {
  if (!pripojeno) return 'Čekám na spojení s Centrem';
  if (p.stav === 'neznamy') return 'Nespárovaný';
  if (p.stav === 'offline') return 'Odpojený';
  if (p.stav === 'chyba') return 'Chyba medvídka';
  if (mluvi(p)) return 'Probíhá rozhovor';
  return 'Medvídek se připojuje';
}
