import type { Snapshot } from '@shared/schema';
import type { CekajiciMedvidek, ParovaniRequest, PuvodniZarizeniParovani } from '@shared/udalosti';
import { CEKA_NA_POTVRZENI, type PohledZarizeni } from './zarizeni';

/** Do potvrzení patří jen údaje o zařízení. Z návštěvy stačí vědět, že existuje. */
export function cilParovani(p: PohledZarizeni) {
  const { id, nazev, oddeleni, umisteni, mac } = p.device;
  const s = p.spojeni;
  return {
    id, nazev, oddeleni, umisteni, mac: mac?.toUpperCase() ?? '',
    // Po ručních úpravách může v YAML zbýt MAC i bez záznamu v knize párování.
    sparovany: !!s, pripojen: !!s?.pripojeno, ceka: s?.nepotvrzeno,
    vydan: p.vydan, rozhovor: !!s?.v_rozhovoru || ['mluví', 'přemýšlí', 'poslouchá'].includes(s?.stav ?? ''),
    vKlidu: s?.stav === 'klid',
  };
}
export type CilParovani = ReturnType<typeof cilParovani>;

/** Původní hodnoty porovnává Centrum přesně, včetně mezer. Údaje z návštěvy sem nepatří. */
export function puvodniZarizeniParovani({ nazev, oddeleni, umisteni }: PuvodniZarizeniParovani): PuvodniZarizeniParovani {
  return { nazev, oddeleni, umisteni };
}

export function zadostParovani(
  zadost: CekajiciMedvidek, cil: CilParovani | null, nove: PuvodniZarizeniParovani,
): ParovaniRequest {
  return {
    mac: zadost.mac, ceka_od: zadost.od, puvodni_mac: cil?.sparovany ? cil.mac : '',
    ...(cil && { id: cil.id, puvodni: puvodniZarizeniParovani(cil) }),
    nazev: nove.nazev.trim(), oddeleni: nove.oddeleni, umisteni: nove.umisteni.trim(),
  };
}

const platnaMac = (mac: string) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac);

export function ziveParovani(snapshot: Snapshot | null, pripojeno: boolean, spravce: boolean): boolean {
  return !!(spravce && pripojeno && snapshot && !snapshot.zamceno && snapshot.spojeni
    && snapshot.cekajiciNaParovani && snapshot.navstevy);
}

export function stejnePripojeni(a: CekajiciMedvidek, b: CekajiciMedvidek): boolean {
  return a.mac === b.mac && a.od === b.od;
}

/** Stejná MAC po novém přihlášení je nová žádost. Nikdy nevybíráme další řádek místo původního. */
export function overitZadost(zadost: CekajiciMedvidek, cekajici: readonly CekajiciMedvidek[]): string {
  const shody = cekajici.filter((c) => c.mac.toUpperCase() === zadost.mac.toUpperCase());
  if (!platnaMac(zadost.mac) || !Number.isFinite(Date.parse(zadost.od)) || shody.length !== 1 || !stejnePripojeni(shody[0], zadost)) {
    return 'Původní žádost už není platná. Zkontrolujte adresu MAC a otevřete aktuální žádost.';
  }
  return '';
}

export function puvodniZaznam(cile: readonly CilParovani[], mac: string) {
  return cile.find((c) => c.sparovany && c.mac === mac.toUpperCase());
}

/** Společné překážky pro změnu vazby i odpárování. Obnova nesmí obejít předání dítěte. */
function prekazka(cil: CilParovani, obnovit = false): string {
  if (cil.vydan) return 'Nejdřív vraťte medvídka a ověřte smazání paměti.';
  if (cil.rozhovor) return 'Počkejte na konec rozhovoru.';
  if (cil.ceka && !(obnovit && cil.ceka === 'vratit')) return CEKA_NA_POTVRZENI[cil.ceka] + '.';
  if (cil.sparovany && !platnaMac(cil.mac)) return 'Nelze ověřit adresu MAC. Zkontrolujte párování v Centru.';
  return '';
}

function cekaNaObnoveni(cil: CilParovani, cekajici: readonly CekajiciMedvidek[]) {
  return cil.sparovany && cekajici.some((m) => m.mac.toUpperCase() === cil.mac)
    ? 'Medvídek čeká na obnovení párování.' : '';
}

export function duvodOdparovani(cil: CilParovani, cekajici: readonly CekajiciMedvidek[]): string {
  if (!cil.sparovany) return 'Záznam nemá spárovaného medvídka.';
  return prekazka(cil) || cekaNaObnoveni(cil, cekajici)
    || (cil.pripojen && !cil.vKlidu ? 'Počkejte, až bude medvídek v klidu.' : '');
}

export function duvodParovani(cil: CilParovani, mac: string, cekajici: readonly CekajiciMedvidek[]): string {
  const obnova = cil.sparovany && cil.mac === mac.toUpperCase();
  return prekazka(cil, obnova) || (!obnova && cekaNaObnoveni(cil, cekajici))
    || (cil.pripojen ? 'Medvídek je právě připojený. Zkontrolujte adresu MAC.' : '');
}

/** Čas posledního kontaktu a síla signálu se mění i u stejného připojení. */
export function zmenenyCil(puvodni: CilParovani, aktualni: CilParovani | undefined): boolean {
  return !aktualni || Object.keys(puvodni).some((k) =>
    puvodni[k as keyof CilParovani] !== aktualni[k as keyof CilParovani]);
}

/** MAC s existující vazbou lze obnovit jen pro její původní id, i kdyby připojení mezitím zmizelo. */
export function overitVyber(cile: readonly CilParovani[], mac: string, vyber: CilParovani | null, cekajici: readonly CekajiciMedvidek[]): string {
  const shody = cile.filter((c) => c.sparovany && c.mac === mac.toUpperCase());
  if (shody.length > 1 || (shody.length && shody[0].id !== vyber?.id)) {
    return 'Adresa MAC už patří jinému záznamu. Zkontrolujte párování a otevřete žádost znovu.';
  }
  if (!vyber) return '';
  const aktualni = cile.filter((c) => c.id === vyber.id);
  if (aktualni.length !== 1 || zmenenyCil(vyber, aktualni[0])) {
    return 'Vybraný záznam se mezitím změnil. Zkontrolujte ho a otevřete žádost znovu.';
  }
  return duvodParovani(vyber, mac, cekajici);
}
