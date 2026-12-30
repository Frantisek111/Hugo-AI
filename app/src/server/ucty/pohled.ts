/**
 * Co z živých dat smí jedno spojení dostat: sestra jen svá oddělení (+ eskalovaná přivolání);
 * zamčená obrazovka jen přivolání bez údajů o dítěti.
 */
import type { Device, Snapshot } from '../../shared/schema.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import type { UzivatelVerejny } from '../../shared/ucty.js';
import { sReviziVyreseni } from '../alerts/revize.js';
import { revizeNastaveni } from '../storage/revizeNastaveni.js';
import { revizePameti } from './pamet.js';
import { vidiOddeleni, vidiUpozorneni } from './pristup.js';
import { revizeVraceni } from './vraceni.js';

export interface Pohled {
  uzivatel: UzivatelVerejny;
  zamceno: boolean;
  revize_pohledu?: string;
}

/** přivolání (někdo musí jít); starší záznamy bez pole `volat`: naléhavé raději ano */
export const jePrivolani = (u: Pick<Upozorneni, 'volat' | 'uroven'>) => u.volat ?? u.uroven === 'nalehave';

/** upozornění pro daný pohled, nebo null když ho nemá vidět vůbec */
export function upozorneniProPohled(u: Upozorneni, pohled: Pohled, oddeleniZarizeni: string | undefined): Upozorneni | null {
  if (!vidiUpozorneni(pohled.uzivatel, u, oddeleniZarizeni)) return null;
  if (!pohled.zamceno) return sReviziVyreseni(u);
  if (!jePrivolani(u)) return null;
  // volný text může obsahovat slova nebo jméno dítěte
  // FÁZE 11: kratce se skládá z popisu a slov dítěte, ikona prozradí druh potíže → na zámek ani jedno
  const { duvod: _duvod, poznamka: _poznamka, replika_id: _replika, kratce: _kratce, ikona: _ikona,
    vzkaz: _vzkaz, revize_vyreseni: _revize, ...zbytek } = u;
  return { ...zbytek, popis: '', citace: '', ...(u.prosba ? { vzkaz: '' } : {}) };
}

const BEZ_DITETE = { CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '' as const };

const proZamek = (d: Device): Device => ({
  ...d, ...BEZ_DITETE, pamet: [], poznamka: '', pas: false, jazyk: 'cs', wifi_profil: '', mac: '',
});

const jenKlice = <T>(zaznam: Record<string, T> | undefined, klice: Set<string>): Record<string, T> =>
  Object.fromEntries(Object.entries(zaznam ?? {}).filter(([id]) => klice.has(id)));

export function snapshotProPohled(s: Snapshot, pohled: Pohled): Snapshot {
  const { uzivatel, zamceno } = pohled;
  const oddeleni = new Map(s.zarizeni.map((d) => [d.id, d.oddeleni]));
  const zarizeni = s.zarizeni.filter((d) => vidiOddeleni(uzivatel, d.oddeleni));
  const videna = new Set(zarizeni.map((d) => d.id));
  const spravce = uzivatel.role === 'spravce';
  const spojeni: NonNullable<Snapshot['spojeni']> = zamceno ? {} : jenKlice(s.spojeni, videna);
  if (!spravce) for (const [id, stav] of Object.entries(spojeni)) {
    const { ota_revize: _revize, ...verejny } = stav;
    spojeni[id] = verejny;
  }
  const { revize_nastaveni: _puvodniRevize, ...zaklad } = s;
  return {
    ...zaklad,
    ...(spravce && !zamceno ? { revize_nastaveni: revizeNastaveni(s.nastaveni) } : {}),
    revize_pohledu: pohled.revize_pohledu,
    revize_vraceni: zamceno ? {} : Object.fromEntries(zarizeni
      .map((d) => [d.id, revizeVraceni(d, s.navstevy?.[d.id]?.id ?? null)])),
    revize_pameti: zamceno ? {} : Object.fromEntries(zarizeni
      .filter((d) => d.pamet.length)
      .map((d) => [d.id, revizePameti(d, s.navstevy?.[d.id]?.id ?? null)])),
    zarizeni: zamceno ? zarizeni.map(proZamek) : zarizeni,
    upozorneni: s.upozorneni.flatMap((u) => upozorneniProPohled(u, pohled, oddeleni.get(u.zarizeni)) ?? []),
    // Zamčená obrazovka přijímá přivolání. Nepotřebuje návštěvy (plán, FHIR), diagnostiku ani přepisy.
    zive: zamceno ? {} : jenKlice(s.zive, videna),
    spojeni,
    navstevy: zamceno ? {} : jenKlice(s.navstevy, videna),
    chybySouboru: zamceno ? [] : s.chybySouboru,
    cekajiciNaParovani: spravce && !zamceno ? s.cekajiciNaParovani ?? [] : [],
    nastaveni: spravce && !zamceno ? s.nastaveni : {
      ...s.nastaveni,
      oddeleni: s.nastaveni.oddeleni.filter((o) => vidiOddeleni(uzivatel, o)),
      wifi_profily: [],
      hlas_oddeleni: Object.fromEntries(Object.entries(s.nastaveni.hlas_oddeleni ?? {}).filter(([o]) => vidiOddeleni(uzivatel, o))),
      firmware_slozka: '',
      brana: { ...s.nastaveni.brana, app_url: '' },
      upozorneni: { ...s.nastaveni.upozorneni, ntfy_server: '' },
      vychozi: { ...s.nastaveni.vychozi, ...BEZ_DITETE },
    },
    pinNastaven: false,
    techPinNastaven: false,
    zamceno,
  };
}
