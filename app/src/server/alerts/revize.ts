import { createHmac, randomBytes } from 'node:crypto';
import type { Upozorneni } from '../../shared/udalosti.js';

// Revize platí do restartu Centra. Soukromá slova dítěte nepatří do těla potvrzení.
const klic = randomBytes(32);

/** Stejné ID může označovat původní poznámku i pozdější přivolání. Pořadí polí nezávisí
 * na přehrání knihy. Ikona a volba „Ponechat pro hlášení“ nemění obsah ani převzetí. */
export function revizeVyreseni(u: Upozorneni): string {
  return createHmac('sha256', klic).update(JSON.stringify([
    u.id, u.cas, u.zarizeni, u.nazev_zarizeni, u.umisteni, u.oddeleni,
    u.domov, u.predchozi, u.neurcene, u.stav, u.uroven, u.volat, u.prosba,
    u.vzkaz, u.kratce, u.popis, u.citace, u.duvod, u.replika_id, u.zdroj,
    u.opakovani, u.potlaceno, u.eskalovano, u.eskalovano_cas,
    u.prevzal, u.prevzato_cas, u.jde_kdo, u.jde_cas, u.vyreseno_kdo, u.vyreseno_cas, u.poznamka,
  ])).digest('hex');
}

/** Přidá se až po ověření viditelnosti a pouze na kopii pro odemčený pohled. */
export function sReviziVyreseni(u: Upozorneni): Upozorneni {
  return { ...u, revize_vyreseni: revizeVyreseni(u) };
}
