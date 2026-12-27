/**
 * Centrum odvozuje návrh ze zapnutých lekcí a pevného slovníku. POST /api/uceni/schvalit
 * přijímá přesný { text, revize } ze StavUceni. Přepínač PUT /api/uceni/lekce/:id přijímá
 * pouze { zapnuto, revize } s UUID ze zobrazeného stavu. Po změně vrátí novou revizi.
 * Prázdný text odvolává platné rady, pouze když je celý výběr vypnutý.
 * config.lekce je požadavek bez potvrzení medvídka. Prázdný řetězec žádá o odebrání rad.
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

/** Místní statistika bez vazby na profil, oddělení a přepis. */
export const UlozeneHodnoceni = Hodnoceni.omit({ vek: true }).extend({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  cas: z.string().datetime(),
  demo: z.boolean().optional(),
}).strict();
export type UlozeneHodnoceni = z.infer<typeof UlozeneHodnoceni>;

export type DruhLekce = 'fungovalo' | 'nefungovalo' | 'chyba';
export type SkupinaLekce = 'odber' | 'ekg' | 'uzv' | 'obecne';

export interface Lekce {
  id: string;
  druh: DruhLekce;
  skupina: SkupinaLekce;
  /** položka z pevného slovníku */
  text: string;
  /** v kolika rozhovorech se ukázala */
  pocet_rozhovoru: number;
  /** průměrný pokles strachu (před − po) v rozhovorech s ní / bez ní; null = málo dat */
  efekt: { s: number | null; bez: number | null };
  zapnuto: boolean;
}

export interface VerzeLekci {
  cislo: number;
  cas: string;
  /** jméno schvalujícího */
  kdo: string;
  /** Záznam o odvolání má prázdný text. */
  odvolano?: true;
  /** schválený text pro medvídky (≤ LEKCE_MAX) */
  text: string;
}

export interface StavUceni {
  /** Zkušební režim se v nemocničním provozu nikdy nenabízí. */
  demo?: boolean;
  hodnoceni: { celkem: number; dulezite: number; posledni: string | null };
  lekce: Lekce[];
  /** Platí jen pro aktuální výběr, návrh a poslední schválení. */
  revize: string;
  /** Starší volný text nelze bezpečně převzít. */
  vynechano: boolean;
  navrh: string;
  /** Poslední platné rady. Po odvolání zůstává záznam jen v historii. */
  schvaleno: VerzeLekci | null;
  historie: Omit<VerzeLekci, 'text'>[];
}
