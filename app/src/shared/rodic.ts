/**
 * FÁZE 9 – KONTRAKT: „Nebojím se výkonu“ – příprava doma, návštěva založená dopředu a živé sledování pro rodiče.
 * Vlastník: orchestrátor. Medvídek: PROTOCOL.md sekce 8 (pruvodce, plan, stav.plan/pripraveno; vydat/config plan+pripraveno).
 *
 * NÁVŠTĚVA (shared/vysetreni.ts Navsteva) se rozšiřuje: jde založit DOPŘEDU bez medvídka (zarizeni ''), má stav
 *   ceka (založená, medvídek ještě ne) → probiha (vydaný medvídek) → hotovo (krok hotovo nebo strach po) → uzavreno (Vrátit / Uzavřít).
 *   priprava: kroky, které Hugo (nebo aplikace doma) dítěti vysvětlil / zkusili nanečisto; plan: „statečný plán“ + zdroj.
 *
 * SESTRA (cookie relace, sestra jen svá oddělení, vše do Záznamu činností):
 *   POST   /api/navstevy                     body NovaNavsteva            -> Navsteva (stav ceka)
 *   GET    /api/navstevy?stav=ceka|probiha|hotovo|uzavreno                -> Navsteva[]
 *   POST   /api/navstevy/:id/rodic            body { revize: string|null } -> PotvrzeniPozvanky (null pro první kód)
 *   DELETE /api/navstevy/:id/rodic            body { revize: string }      -> { ok } (kód i tokeny rodiče zneplatní)
 *   Změny přístupu patří k původní revizi. Pokud mezitím někdo vytvořil jinou pozvánku, vrátí server 409.
 *   POST   /api/navstevy/:id/uzavrit          body { revize: string|null } -> Navsteva (jen bez medvídka, jinak použít vrácení)
 *   POST   /api/zarizeni/:id/vydat  + navsteva?: string (id čekající návštěvy) → návštěva dostane medvídka (probiha);
 *                                   plan a pripraveno z návštěvy jdou medvídkovi v příkazu vydat.
 *
 * RODIČ (v produkci jen šifrovaný tunel, v místním testu i brána 3001, nikdy přes lokální API 8787):
 *   POST /api/rodic/pripojit   body { kod }         -> PripojeniRodice  (rate limit 5/min na IP, po 20 špatných zámek 15 min)
 *   GET  /api/rodic/navsteva   Authorization: Bearer <token>            -> RodicSnapshot
 *   POST /api/rodic/priprava   Bearer, body PripravaRodice              -> RodicSnapshot (medvídek online → config plan/pripraveno)
 *   WS   /ws/rodic?token=…     → nejdřív { typ:'snapshot', ...RodicSnapshot }, pak RodicUdalost; ping každých 20 s
 * FILTR NA SERVERU (rodič nikdy nevidí přepis, souhrn ani upozornění kromě prosby): viz RodicUdalost.
 *
 * SOUKROMÍ: token = náhodných 32 B, vázaný na jednu návštěvu, v souboru jen jeho hash. Kód 6 znaků z ABECEDA_KODU,
 *   platí do uzavření, nejvýš 7 dní. Po uzavření (nebo 24 h po hotovo) se smažou tokeny, kód a události pro rodiče;
 *   přepisy maže běžná retence. Zůstane anonymní statistika (vyšetření, strach před/po, počet připravených kroků, měl plán).
 *   Logy bez jmen a bez textu prosby.
 *
 * RELAY (nemocnice bez otevřených portů): lokální server se připojí VEN na RELAY_URL (wss) s RELAY_TOKEN a VPS jen přeposílá
 *   požadavky rodičů tunelem (TunelZprava). Na VPS Caddy přeposílá pouze povolené cesty na relay.
 */
import type { Krok } from './protokol';
import type { Procedura } from './schema';

/** bez 0/O/1/I, ať se kód nedá splést */
export const ABECEDA_KODU = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const KOD_DELKA = 6;
export const KOD_PLATNOST_DNI = 7;
/** Stejná pravidla pro kód návštěvy i aktivaci telefonu. Nejdřív ověřit znaky, teprve pak převést. */
export function kodRodice(vstup: string): string | null {
  if (vstup.length > 20) return null;
  const kod = vstup.replace(/[\s-]/g, '');
  return kod.length === KOD_DELKA && /^[a-zA-Z0-9]+$/.test(kod) ? kod.toUpperCase() : null;
}

/** „K7M4QX“ → „K7M-4QX“ */
export const kodProCteni = (kod: string) => `${kod.slice(0, 3)}-${kod.slice(3)}`;
export const PLAN_MAX = 200;

export type StavNavstevy = 'ceka' | 'probiha' | 'hotovo' | 'uzavreno';

export interface PripravaKrok { krok: Krok; jak: 'vysvetleno' | 'zkouska'; cas: string }
export interface PlanDitete { text: string; zdroj: 'max' | 'domov'; cas: string }

export interface NovaNavsteva {
  jmeno: string;
  vek: string;
  vysetreni: Procedura;
  oddeleni: string;
  /** ISO datum a čas výkonu, nepovinné */
  cas?: string;
  /** dítě vybrané z nemocničního systému (IRIS FHIR Patient.id); vydání k této návštěvě ho převezme */
  fhir_patient?: string;
  /** Revize nabídky je povinná při výběru dítěte z nemocnice. S návštěvou se neukládá. */
  fhir_vyber?: string;
}

export interface PozvankaRodice {
  /** Pouze pro kontrolu změn na jiné stanici. Rodiči se neposílá. */
  revize: string;
  /** 6 znaků bez pomlčky; k zobrazení kodProCteni() */
  kod: string;
  vyprsi: string;
  /** obsah QR: jen adresa a kód, žádné jméno */
  qr: { url: string; kod: string };
}

/** Jen pro personál. Číslo návštěvy se nekóduje do QR ani se neposílá telefonu. */
export interface PotvrzeniPozvanky extends PozvankaRodice {
  navsteva: string;
}

export interface PripojeniRodice {
  token: string;
  navsteva: { jmeno: string; vek: string; vysetreni: string; cas: string | null; stav: StavNavstevy };
}

export interface PripravaRodice {
  plan?: string;
  /** kroky, které dítě prošlo doma (např. ['priprava','gumicka']) */
  pripraveno?: Krok[];
}

/** co rodič vidí živě (server filtruje, aplikace rodiče nic dalšího nedostane) */
export type RodicUdalost =
  | { typ: 'krok'; krok: Krok; ts: number }
  | { typ: 'strach'; hodnota: number; kdy: 'pred' | 'po' | 'behem'; ts: number }
  | { typ: 'pruvodce'; krok: Krok; jak: 'vysvetleno' | 'zkouska'; vysetreni: string; ts: number }
  | { typ: 'plan'; text: string; ts: number }
  | { typ: 'max'; online: boolean; cinnost?: 'povida' | 'dycha' | 'ceka'; ts: number }
  | { typ: 'prosba'; text: string; vyrizeno: boolean; ts: number }
  | { typ: 'hotovo'; text: string; ts: number };

export interface RodicSnapshot {
  stav: StavNavstevy;
  jmeno: string;
  vek: string;
  vysetreni: string;
  cas: string | null;
  krok: Krok | null;
  kroky: readonly Krok[];
  strach_pred: number | null;
  strach_po: number | null;
  plan: PlanDitete | null;
  pripraveno: PripravaKrok[];
  max: { online: boolean; cinnost?: 'povida' | 'dycha' | 'ceka' } | null;
  /** posledních 50, nejstarší první */
  udalosti: RodicUdalost[];
}

/* ------------------------------------------------------------------ tunel relay (server ⇄ VPS) */

export type TunelZprava =
  /** VPS → server: požadavek rodiče */
  | { t: 'http'; id: string; metoda: 'GET' | 'POST' | 'PUT'; cesta: string; autorizace?: string; ip: string; telo?: unknown }
  /** server → VPS */
  | { t: 'odpoved'; id: string; status: number; telo: unknown }
  /** VPS → server: rodič otevřel /ws/rodic?token=… */
  | { t: 'ws-otevrit'; id: string; token: string; ip: string }
  /** obousměrně: zpráva pro rodiče (server → VPS) */
  | { t: 'ws-zprava'; id: string; data: unknown }
  /** 1011 při chybě obsluhy, jinak uzavření ze strany Centra znamená konec přístupu (4001). */
  | { t: 'ws-zavrit'; id: string; duvod?: string; kod?: 1011 }
  | { t: 'ping' } | { t: 'pong' };
