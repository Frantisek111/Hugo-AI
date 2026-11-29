/**
 * Co z živých dat smí jedno spojení dostat: sestra jen svá oddělení (+ eskalovaná přivolání);
 * zamčená obrazovka jen přivolání bez údajů o dítěti.
 */
import type { Device, Snapshot } from '../../shared/schema.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import type { UzivatelVerejny } from '../../shared/ucty.js';
import { vidiOddeleni, vidiUpozorneni } from './pristup.js';
import { skrytSestre } from '../domov/smerovani.js';

export interface Pohled {
  uzivatel: UzivatelVerejny;
  zamceno: boolean;
}

/** přivolání (někdo musí jít); starší záznamy bez pole `volat`: naléhavé raději ano */
export const jePrivolani = (u: Pick<Upozorneni, 'volat' | 'uroven'>) => u.volat ?? u.uroven === 'nalehave';

/** upozornění pro daný pohled, nebo null když ho nemá vidět vůbec */
export function upozorneniProPohled(u: Upozorneni, pohled: Pohled, oddeleniZarizeni: string | undefined): Upozorneni | null {
  if (!vidiUpozorneni(pohled.uzivatel, u, oddeleniZarizeni)) return null;
  // Hugo domů: upozornění medvídka doma jde rodiči (naléhavé i sestrám)
  if (skrytSestre(u)) return null;
  if (!pohled.zamceno) return u;
  if (!jePrivolani(u)) return null;
  // volný text může obsahovat slova nebo jméno dítěte
  // FÁZE 11: kratce se skládá z popisu a slov dítěte, ikona prozradí druh potíže → na zámek ani jedno
  const { duvod: _duvod, poznamka: _poznamka, replika_id: _replika, kratce: _kratce, ikona: _ikona, ...zbytek } = u;
  return { ...zbytek, popis: '', citace: '', ...(u.prosba ? { vzkaz: '' } : {}) };
}

const BEZ_DITETE = { CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '' as const };

const proZamek = (d: Device): Device => ({ ...d, ...BEZ_DITETE, pamet: [], poznamka: '' });

/** zamčená obrazovka: krok a čísla ano, nic o tom, o které dítě jde */
const navstevaProZamek = (n: Navsteva): Navsteva => ({ ...n, dite_jmeno: '', dite_vek: '', souhrn: null, posledni_hugo: null });

const jenKlice = <T>(zaznam: Record<string, T> | undefined, klice: Set<string>): Record<string, T> =>
  Object.fromEntries(Object.entries(zaznam ?? {}).filter(([id]) => klice.has(id)));

export function snapshotProPohled(s: Snapshot, pohled: Pohled): Snapshot {
  const { uzivatel, zamceno } = pohled;
  const oddeleni = new Map(s.zarizeni.map((d) => [d.id, d.oddeleni]));
  const zarizeni = s.zarizeni.filter((d) => vidiOddeleni(uzivatel, d.oddeleni));
  const videna = new Set(zarizeni.map((d) => d.id));
  const spravce = uzivatel.role === 'spravce';
  const navstevy = Object.entries(jenKlice(s.navstevy, videna));
  return {
    ...s,
    zarizeni: zamceno ? zarizeni.map(proZamek) : zarizeni,
    upozorneni: s.upozorneni.flatMap((u) => upozorneniProPohled(u, pohled, oddeleni.get(u.zarizeni)) ?? []),
    zive: jenKlice(s.zive, videna),
    spojeni: jenKlice(s.spojeni, videna),
    navstevy: Object.fromEntries(zamceno ? navstevy.map(([id, n]) => [id, navstevaProZamek(n)]) : navstevy),
    cekajiciNaParovani: spravce && !zamceno ? s.cekajiciNaParovani ?? [] : [],
    nastaveni: spravce && !zamceno ? s.nastaveni : {
      ...s.nastaveni,
      oddeleni: s.nastaveni.oddeleni.filter((o) => vidiOddeleni(uzivatel, o)),
      wifi_profily: [],
      vychozi: { ...s.nastaveni.vychozi, ...BEZ_DITETE },
    },
    pinNastaven: false,
    techPinNastaven: false,
    zamceno,
  };
}
