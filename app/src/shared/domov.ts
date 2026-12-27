/**
 * HUGO DOMŮ – KONTRAKT: medvídek zapůjčený domů, rodič ho ovládá v aplikaci „HUGO – Nebojím se“.
 *
 * SESTRA / SPRÁVCE (místní API, cookie relace, vše do Záznamu činností):
 *   GET    /api/domov                              -> PrehledDomova (oddělení relace, bez kódů)
 *   GET    /api/domov/ucty                         -> UcetRodiceSestra[]
 *   POST   /api/domov/ucty           NovyUcetRodice -> UcetRodiceSestra
 *   POST   /api/domov/ucty/:id/aktivace { revize } -> PotvrzeniAktivaceRodice (nový jednorázový kód na 72 h)
 *   POST   /api/domov/ucty/:id/odhlasit { revize } -> { ok } (telefon musí znovu aktivovat)
 *   DELETE /api/domov/ucty/:id          { revize } -> { ok } (až po vrácení medvídka)
 *   GET    /api/domov/zapujcky                     -> Record<idZarizeni, Zapujcka>
 *   POST   /api/zarizeni/:id/domov   { ucet, revize, do, cil } -> PotvrzeniZapujcky
 *   POST   /api/zarizeni/:id/domov/konec { ucet, od } -> { ok } (až po potvrzení smazání paměti medvídkem)
 *
 * RODIČ (veřejně jen přes bránu 3001 / relay, Authorization: Bearer <token>):
 *   POST /api/rodic/aktivovat           { kod, pin }  -> PrihlaseniDomov   (pokusy omezené na IP)
 *   POST /api/rodic/prihlasit           { ucet, pin } -> PrihlaseniDomov   (stejný telefon; 5 špatných PINů = zámek 15 min)
 *   GET  /api/rodic/ja                                -> JaRodic
 *   GET  /api/rodic/medvidek                          -> StavMedvidkaDomov | { zapujcka: null }
 *   GET  /api/rodic/medvidek/nastaveni                -> NastaveniDomov
 *   PUT  /api/rodic/medvidek/nastaveni  { od, ...Partial<ZmenaNastaveni> } -> NastaveniDomov
 *   POST /api/rodic/medvidek/najit      { od }          -> { ok, online }
 *   od je přesná hodnota zapujcka.od načtená pro daného medvídka. Po změně zápůjčky server vrátí 409.
 *   GET  /api/rodic/upozorneni                        -> PolozkaDomov[] (nejnovější první, max 100)
 *   POST /api/rodic/upozorneni/precteno { id: UUID }  -> { ok: true }
 *   POST /api/rodic/upozorneni/precteno { zpravy: UUID[] } -> { ok: true, zpravy: UUID[] } ve stejném pořadí.
 *   Hromadně lze označit 1–100 různých zpráv rodiče.
 *   Bez výběru 400. Pokud některá zpráva ve schránce chybí, 409 a žádná změna.
 *   WS   /ws/rodic?token=…  → { typ:'stav', medvidek } hned a při změně; { typ:'upozorneni'|'souhrn'|'strach', polozka }
 *
 * SMĚROVÁNÍ: medvídek v režimu domov posílá prosby, upozornění, souhrn a strach RODIČI (schránka + WS), ne na obrazovku sester.
 *   Naléhavé (uroven nalehave) jde oběma. Rodič NIKDY nedostane přepis ani doslovnou citaci dítěte.
 * SOUKROMÍ: kód, PIN (bcrypt) a token jen jako hash v data/domov.json.
 */

export const AKTIVACE_PLATNOST_H = 72;
export const ZAPUJCKA_VYCHOZI_DNI = 14;
export const PIN_DELKA = 6;
export const PIN_POKUSU = 5;
export const PIN_ZAMEK_MIN = 15;

export interface NovyUcetRodice {
  oddeleni: string;
  /** jméno rodiče, např. „Jana Nováková“ */
  jmeno: string;
  /** dítě: křestní jméno (z návštěvy / IRIS nebo volně) */
  dite: string;
}

/** Původní označení a umístění medvídka, párování a oddělení v Centru. */
export type CilZapujcky = import('./predani.js').CilPredani;

export interface Zapujcka {
  nazev: string;
  oddeleni: string;
  online: boolean;
  /** Připojení a výslovný klid. Při samotném vrácení server stav znovu ověří. */
  pripraven: boolean;
  vyprsela: boolean;
  /** Datum vrácení podle místního času Centra (YYYY-MM-DD). */
  den: string;
  ucet: string;
  jmeno: string;
  dite: string;
  /** ISO, kdy začala */
  od: string;
  /** ISO, do kdy (konec dne) */
  do: string;
}

/** Pouze odpověď na předání. V přehledu je ID klíčem seznamu zápůjček. */
export interface PotvrzeniZapujcky extends Zapujcka {
  zarizeni: string;
}

export interface UcetRodiceSestra extends NovyUcetRodice {
  id: string;
  /** Změní se při nové aktivaci, odhlášení nebo předání medvídka. */
  revize: string;
  vytvoreno: string;
  /** telefon aktivovaný (má PIN a token) */
  pripojen: boolean;
  /** Přístup je přes aktivovaný telefon dočasně zablokovaný po chybném PINu. */
  zamceno_do?: string;
  /** platný nepoužitý aktivační kód do … */
  aktivace_do: string | null;
  /** id zapůjčeného medvídka */
  zarizeni: string | null;
}

export interface PrehledDomova {
  pristup: 'vypnuto' | 'odpojeno' | 'pripojeno' | 'zkouska';
  dnes: string;
  vychoziDo: string;
  ucty: UcetRodiceSestra[];
  zapujcky: Record<string, Zapujcka>;
}

export interface AktivaceRodice {
  revize: string;
  kod: string;
  vyprsi: string;
  /** obsah QR: adresa centra, kód a typ (aplikace pozná aktivaci od pozvánky k návštěvě) */
  qr: { url: string; kod: string; typ: 'domov' };
}

/** ID potvrzuje sestře vybraný účet. Do QR pro rodiče nepatří. */
export interface PotvrzeniAktivaceRodice extends AktivaceRodice {
  ucet: string;
}

export interface PrihlaseniDomov {
  token: string;
  ucet: { id: string; jmeno: string; dite: string };
}

export interface JaRodic {
  id: string;
  jmeno: string;
  dite: string;
  neprectene: number;
}

export interface StavMedvidkaDomov {
  /** den je datum vrácení v Centru (YYYY-MM-DD). Starší Centrum posílalo jen oba okamžiky. */
  zapujcka: { do: string; od: string; den?: string };
  nazev: string;
  online: boolean;
  /** null = medvídek baterii nehlásí */
  baterie: number | null;
  mluvi: boolean;
  /** ISO čas posledního rozhovoru během této zápůjčky, null = zatím nic */
  posledni_rozhovor: string | null;
}

export interface ZmenaNastaveni {
  /** 0–100 */
  hlasitost: number;
  /** 0–100 % (medvídek dostane 0–255) */
  jas: number;
  /** '' = výchozí hlas nemocnice, jinak voice_id z nabídky */
  hlas: string;
  jazyk: 'cs' | 'uk' | 'en' | 'sk';
}

export interface NastaveniDomov extends ZmenaNastaveni {
  hlasy: { id: string; nazev: string }[];
  online: boolean;
}

export type TypPolozky = 'prosba' | 'upozorneni' | 'souhrn' | 'strach' | 'zapujcka';

export interface PolozkaDomov {
  id: string;
  typ: TypPolozky;
  cas: string;
  nadpis: string;
  text: string;
  nalehave: boolean;
  precteno: boolean;
  /** jen typ strach: před → po */
  strach?: { pred: number | null; po: number | null };
}

export type DomovUdalost =
  | { typ: 'stav'; medvidek: StavMedvidkaDomov | null }
  | { typ: 'upozorneni' | 'souhrn' | 'strach'; polozka: PolozkaDomov };

/** jas v % pro rodiče ↔ 0–255 pro medvídka: shared/jas.ts (procentaNaJas, jasNaProcenta) */
export { jasNaProcenta, procentaNaJas } from './jas';
