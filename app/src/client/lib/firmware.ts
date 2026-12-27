import type { Snapshot } from '@shared/schema';
import type { FirmwareSoubor } from '@shared/udalosti';
import { CEKA_NA_POTVRZENI, probihaRozhovor, type PohledZarizeni } from './zarizeni';

export type Verze = FirmwareSoubor & { sha256: string };
export const VYPNUTO = 'Aktualizace firmwaru jsou na serveru vypnuté. O zapnutí požádejte správce Centra.';
export const BEZ_SPOJENI = 'Čekáme na aktuální údaje z Centra. Po obnovení spojení zkontrolujte výběr znovu.';
export const ZMENA = 'Výběr medvídků se mezitím změnil. Zkontrolujte jejich stav a vyberte je znovu.';

export function platnaVerze(s: FirmwareSoubor): s is Verze {
  return typeof s.sha256 === 'string' && /^[a-f0-9]{64}$/.test(s.sha256);
}

/** Při obnovení přehledu nestačí shoda názvu. Nikdy automaticky nenabídneme náhradní obraz. */
export function najitVerzi(soubory: FirmwareSoubor[], vyber: FirmwareSoubor | null): Verze | null {
  if (!vyber || !platnaVerze(vyber)) return null;
  const shody = soubory.filter((s) => s.soubor === vyber.soubor);
  return shody.length === 1 && shody[0].sha256 === vyber.sha256 ? vyber : null;
}

export function zivyPrehled(snapshot: Snapshot | null, pripojeno: boolean, spravce: boolean): boolean {
  return !!(spravce && pripojeno && snapshot && !snapshot.zamceno && snapshot.spojeni && snapshot.navstevy);
}

export function duvodBezAktualizace(p: PohledZarizeni): string | null {
  const s = p.spojeni;
  if (s?.nepotvrzeno) return CEKA_NA_POTVRZENI[s.nepotvrzeno] ?? 'Čeká na potvrzení příkazu';
  if (!/^([a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(p.device.mac)) return 'Zkontrolujte párování';
  if (p.vydan || p.navstevaId) return 'Nejdřív vraťte medvídka';
  if (s?.pripojeno !== true) return 'Medvídek je odpojený';
  if (p.stav === 'chyba' || s.stav === 'chyba') return 'Chyba medvídka';
  if (probihaRozhovor(p) || s.v_rozhovoru) return 'Medvídek je v rozhovoru';
  if (p.stav !== 'online' || s.stav !== 'klid' || s.v_rozhovoru !== false) return 'Čeká na klidový stav';
  if (typeof s.ota_revize !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(s.ota_revize)) {
    return 'Chybí platná revize pro aktualizaci';
  }
  return null;
}

/** Do potvrzení přeneseme údaje o zařízení, nikdy údaje o dítěti ani proměnlivý čas kontaktu. */
export function cilAktualizace(p: PohledZarizeni) {
  if (duvodBezAktualizace(p) || !p.spojeni?.ota_revize) return null;
  const { id, mac, nazev, oddeleni, umisteni } = p.device;
  const { ota_revize, fw } = p.spojeni;
  return { id, mac, nazev, oddeleni, umisteni, ota_revize, fw };
}
export type Cil = NonNullable<ReturnType<typeof cilAktualizace>>;
export type Vyber =
  | { druh: 'smazat'; soubor: Verze; cile: [] }
  | { druh: 'jeden'; soubor: Verze | null; cile: [Cil] }
  | { druh: 'davka'; soubor: Verze; cile: Cil[] };

/** Už oslovený medvídek běžně čeká na restart. U dalších vyžadujeme celý původní výběr. */
export function platiCile(vyber: Vyber, pohledy: PohledZarizeni[], odeslano: number): boolean {
  if (vyber.druh === 'smazat') return true;
  if (!vyber.cile.length) return false;
  const zbyva = new Map(vyber.cile.map((c) => [c.id, c]));
  if (zbyva.size !== vyber.cile.length) return false;
  const odeslane = new Set(vyber.cile.slice(0, odeslano).map((c) => c.id));
  const adresy = new Set(vyber.cile.map((c) => c.mac.toUpperCase()));
  if (adresy.size !== vyber.cile.length) return false;
  for (const p of pohledy) {
    const { id, mac, nazev, oddeleni, umisteni } = p.device;
    const puvodni = zbyva.get(id);
    if (!puvodni) {
      if (adresy.has(mac?.toUpperCase()) || (vyber.druh === 'davka' && cilAktualizace(p))) return false;
      continue;
    }
    if (puvodni.mac !== mac || puvodni.nazev !== nazev || puvodni.oddeleni !== oddeleni
      || puvodni.umisteni !== umisteni || p.vydan || p.navstevaId) return false;
    if (!odeslane.has(id)) {
      const ted = cilAktualizace(p);
      if (!ted || puvodni.ota_revize !== ted.ota_revize || puvodni.fw !== ted.fw) return false;
    }
    zbyva.delete(id);
  }
  return zbyva.size === 0;
}
