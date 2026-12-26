/**
 * FÁZE 10 – KONTRAKT: „Hugo se učí z minulých rozhovorů“. Medvídek: PROTOCOL.md 9b – config {lekce} (≤ 1800 znaků, česky, bez jmen),
 * server ho posílá po každém připojení (medvídek si ho neukládá) a po každém schválení.
 *
 * a) VYHODNOCENÍ ROZHOVORU (server/uceni/): při „Vrátit“ (a při souhrnu po kroku hotovo) JEŠTĚ PŘED smazáním přepisu pošle Claudovi
 *    (stejný klíč a model jako souhrny) přepis, kroky s časy, strach před/po, plán, připravené kroky a zda se volala sestra.
 *    Výstup = Hodnoceni (zod, přísný JSON). BEZ jmen, míst a citací. Návštěva s naléhavým upozorněním (ubližování,
 *    sebepoškozování) → dulezite: true a nic dalšího se z ní NEPOUŽIJE (uloží se jen, že proběhla).
 *    Uloží data/hodnoceni.jsonl a do IRIS HUGO.Pamet (Druh 'hodnoceni', embedding), když IRIS běží.
 * b) LEKCE: z hodnocení (bez dulezite). Položka fungovalo/nefungovalo/chyby_huga je lekcí, až když se objeví aspoň
 *    v MIN_ROZHOVORU rozhovorech (podobné formulace se slučují). Efekt: průměrný pokles strachu s položkou vs. bez ní.
 *    Seskupeno podle vyšetření (odber/ekg/uzv/obecne). Claude z nich napíše NAVRH: max 12 odrážek, druhá osoba, krátce,
 *    stabilní (formulace lekcí, které se nezměnily, se nepřepisují). Medvídkům jde JEN schválená verze.
 *    Úložiště data/lekce.json (lekce + verze).
 * c) PRO DÍTĚ: profil (server/iris/profil.ts) přidá „co u něj minule nefungovalo“ z jeho hodnocení (patient = FHIR Patient id).
 * d) DEMO: „Naplnit demo data“ přidá ~12 anonymních hodnocení → po spuštění 4–6 lekcí ke schválení.
 *
 * API (cookie relace; čtení sestra i správce, úpravy a schválení jen SPRÁVCE; vše do Záznamu činností):
 *   GET  /api/uceni                          -> StavUceni
 *   POST /api/uceni/pregenerovat             -> StavUceni   (přepočítá lekce + nový návrh textu; nic se medvídkům neposílá)
 *   PUT  /api/uceni/lekce/:id   body { zapnuto?, text? } -> StavUceni
 *   POST /api/uceni/schvalit    body { text }            -> StavUceni   (nová verze; config lekce všem připojeným medvídkům)
 *   GET  /api/uceni/verze/:cislo             -> VerzeLekci
 */
import { z } from 'zod';

export const LEKCE_MAX = 1800;
export const MIN_ROZHOVORU = 2;
export const MAX_ODRAZEK = 12;

export const VEKOVE_SKUPINY = ['0-2', '3-4', '5-7', '8-10', '11+'] as const;

/** výstup Clauda pro jeden rozhovor (přísně validovaný) */
export const Hodnoceni = z.object({
  vysetreni: z.enum(['odber', 'ekg', 'uzv', 'jine']),
  vek: z.enum(VEKOVE_SKUPINY),
  strach_pred: z.number().int().min(0).max(5).nullable(),
  strach_po: z.number().int().min(0).max(5).nullable(),
  fungovalo: z.array(z.string().min(2).max(120)).max(8),
  nefungovalo: z.array(z.string().min(2).max(120)).max(8),
  chyby_huga: z.array(z.string().min(2).max(120)).max(8),
  dulezite: z.boolean(),
}).strict();
export type Hodnoceni = z.infer<typeof Hodnoceni>;

/** řádek data/hodnoceni.jsonl */
export interface UlozeneHodnoceni extends Hodnoceni {
  id: string;
  cas: string;
  navsteva: string;
  oddeleni?: string;
  /** FHIR Patient id, když bylo dítě z nemocnice (pro „co u něj nefungovalo“) */
  patient?: string;
  /** demo data (Naplnit demo data) */
  demo?: boolean;
}

export type DruhLekce = 'fungovalo' | 'nefungovalo' | 'chyba';
export type SkupinaLekce = 'odber' | 'ekg' | 'uzv' | 'obecne';

export interface Lekce {
  id: string;
  druh: DruhLekce;
  skupina: SkupinaLekce;
  /** krátká formulace (sloučená z podobných položek) */
  text: string;
  /** v kolika rozhovorech se ukázala */
  pocet_rozhovoru: number;
  /** průměrný pokles strachu (před − po) v rozhovorech s ní / bez ní; null = málo dat */
  efekt: { s: number | null; bez: number | null };
  zapnuto: boolean;
  /** správce text upravil ručně (návrh ho pak nepřepíše) */
  upraveno: boolean;
}

export interface VerzeLekci {
  cislo: number;
  cas: string;
  /** jméno schvalujícího */
  kdo: string;
  /** schválený text pro medvídky (≤ LEKCE_MAX) */
  text: string;
}

export interface StavUceni {
  /** Zkušební režim se v nemocničním provozu nikdy nenabízí. */
  demo?: boolean;
  hodnoceni: { celkem: number; dulezite: number; posledni: string | null };
  lekce: Lekce[];
  /** návrh textu pro medvídky z aktuálních zapnutých lekcí (Claude, nebo šablona bez klíče) */
  navrh: string;
  schvaleno: VerzeLekci | null;
  historie: Omit<VerzeLekci, 'text'>[];
}
