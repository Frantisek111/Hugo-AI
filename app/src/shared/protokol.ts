/**
 * DRÁTOVÝ PROTOKOL medvídek ↔ HUGO Centrum (fáze 3).
 * Zdroj pravdy: hugo/firmware-arduino/PROTOCOL.md (firmware je hotový, NEMĚNIT ho).
 * Referenční minimální server: hugo/firmware-arduino/tools/hugo_test_server.py.
 * Vlastník tohoto souboru: orchestrátor.
 *
 * Shrnutí:
 *  1) UDP 47800: medvídek broadcastuje text "HUGO_DISCOVER <MAC> <FW_VERSION>" (z portu 47801).
 *     Server odpoví UNICASTEM na adresu+port odesílatele: {"typ":"hugo_server","url":"ws://<IP serveru viditelná z medvídka>:3001/ws/zarizeni"}
 *     Server navíc inzeruje mDNS _hugo._tcp (port 3001).
 *  2) WebSocket ws://<server>:3001/ws/zarizeni, jen textové rámce JSON. Medvídek pinguje po 15 s; server odpovídá pongem.
 *     První zpráva medvídka = hello. Server odpoví sparovani_ceka | sparovano | vitej | odmitnuto.
 *     Po sparovano/vitej server HNED pošle celou konfiguraci (config).
 *  3) Medvídek posílá události (stav po 10 s, repliky, upozornění …); upozorneni server potvrdí upozorneni_ack (dedup podle id).
 *  4) Server posílá config (celý nebo změněná pole) a prikaz (id → medvídek odpoví ack se stejným id).
 *  5) OTA: prikaz ota {url, md5}; medvídek stáhne GET url s hlavičkou X-Hugo-Token.
 * Čas `ts` je Unix v SEKUNDÁCH. Párování potvrzuje technik v aplikaci (žádné automatické párování).
 */
import { z } from 'zod';
import { VOICE_ID_NAHRADNI, VOICE_ID_VZOR } from './hlas.js';
import type { Device, Settings } from './schema.js';

export const UDP_PORT = 47800;
export const WS_PATH = '/ws/zarizeni';
export const DISCOVER_PREFIX = 'HUGO_DISCOVER';

/** "HUGO_DISCOVER 24:58:7C:AB:12:34 28.11. 00:30 (…)" → { mac, fw } (fw může obsahovat mezery) */
export function parseDiscover(text: string): { mac: string; fw: string } | null {
  const m = /^HUGO_DISCOVER\s+([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})\s*(.*)$/.exec(text.trim());
  return m ? { mac: m[1].toUpperCase(), fw: m[2].trim() } : null;
}

export interface DiscoverReply { typ: 'hugo_server'; url: string }

/* ---------------------------------------------------------- medvídek → server */

/** Stavy, které firmware posílá v události stav (česky, s diakritikou). Neznámé hodnoty ber jako 'klid'. */
export const BEAR_STAVY = ['klid', 'poslouchá', 'přemýšlí', 'mluví', 'chyba', 'wifi', 'start'] as const;
export type BearStav = (typeof BEAR_STAVY)[number];

const int = z.number().int();
/** Úroveň upozornění; neznámou hodnotu ber jako 'dulezite' (radši víc než míň). */
const UrovenWire = z.preprocess(
  (v) => (v === 'info' || v === 'dulezite' || v === 'nalehave' ? v : 'dulezite'),
  z.enum(['info', 'dulezite', 'nalehave']),
);

export const MsgHello = z.object({
  typ: z.literal('hello'),
  mac: z.string().regex(/^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/),
  token: z.string().max(200).default(''),
  id: z.string().max(40).default(''),
  fw: z.string().max(120).default(''),
  ip: z.string().max(45).default(''),
  rssi: int.default(0),
}).passthrough();

export const MsgStav = z.object({
  typ: z.literal('stav'),
  stav: z.string().max(20),
  v_rozhovoru: z.boolean().default(false),
  hlasitost: int.min(0).max(100).optional(),
  jas: int.min(0).max(255).optional(),
  ram_kb: int.optional(),
  uptime_s: int.optional(),
  rssi: int.optional(),
  fw: z.string().max(120).optional(),
  ts: int.optional(),
  /** FÁZE 5 (PROTOCOL 7e): aktuální krok vyšetření, jazyk dítěte, strach a zda Hugo právě vede dýchání */
  faze: z.string().max(20).optional(),
  jazyk: z.string().max(8).optional(),
  strach_pred: int.min(0).max(5).optional(),
  strach_po: int.min(0).max(5).optional(),
  dychani: z.boolean().optional(),
  /** FÁZE 9 (PROTOCOL 8a): statečný plán a připravené kroky („gumicka,dezinfekce“), když jsou známé */
  plan: z.string().max(400).optional(),
  pripraveno: z.string().max(200).optional(),
}).passthrough();

export const MsgRozhovorStart = z.object({ typ: z.literal('rozhovor_start'), ts: int.optional() }).passthrough();
export const MsgRozhovorKonec = z.object({
  typ: z.literal('rozhovor_konec'),
  /** ukonceno | ticho | chyby (neznámé ponech jako text) */
  duvod: z.string().max(30).default(''),
  delka_s: int.default(0),
  kol: int.default(0),
  ts: int.optional(),
}).passthrough();

export const MsgReplika = z.object({
  typ: z.literal('replika'),
  /** 'sestra' = zpráva sestřičky přečtená medvídkem (PROTOCOL 6a) */
  kdo: z.enum(['dite', 'hugo', 'system', 'sestra']),
  text: z.string().max(4000),
  ts: int.optional(),
  stt_ms: int.optional(),
  claude_ms: int.optional(),
  tts_ms: int.optional(),
  /** FÁZE 5 (7d): u Huga, když dítě nemluví česky: český překlad jeho věty */
  preklad: z.string().max(4000).optional(),
  /** FÁZE 5 (7d): u Huga: český překlad poslední věty dítěte */
  preklad_dite: z.string().max(4000).optional(),
}).passthrough();

/* ------------------------------------------- FÁZE 5: vyšetření, strach, souhrn */

export const MsgFaze = z.object({ typ: z.literal('faze'), faze: z.string().max(20), ts: int.optional() }).passthrough();
export const MsgStrach = z.object({
  typ: z.literal('strach'),
  hodnota: int.min(0).max(5),
  kdy: z.enum(['pred', 'po', 'behem']),
  faze: z.string().max(20).optional(),
  ts: int.optional(),
}).passthrough();
export const MsgSouhrn = z.object({
  typ: z.literal('souhrn'),
  /** 3 řádky česky: 1. Dítě … 2. Strach a co pomohlo … 3. Pozor … */
  text: z.string().max(2000),
  strach_pred: int.min(0).max(5).optional(),
  strach_po: int.min(0).max(5).optional(),
  ts: int.optional(),
}).passthrough();
/* FÁZE 9 (PROTOCOL 8a): příprava na výkon */
export const MsgPruvodce = z.object({
  typ: z.literal('pruvodce'), krok: z.string().max(20), jak: z.enum(['vysvetleno', 'zkouska']), vysetreni: z.string().max(10).optional(), ts: int.optional(),
}).passthrough();
export const MsgPlan = z.object({ typ: z.literal('plan'), text: z.string().max(400), ts: int.optional() }).passthrough();
export type MsgPruvodce = z.infer<typeof MsgPruvodce>;
export type MsgPlan = z.infer<typeof MsgPlan>;
export type MsgFaze = z.infer<typeof MsgFaze>;
export type MsgStrach = z.infer<typeof MsgStrach>;
export type MsgSouhrn = z.infer<typeof MsgSouhrn>;

/** Kroky vyšetření podle `vysetreni` (PROTOCOL 7a). Bez vyšetření se kroky neposílají. */
export const KROKY_VYSETRENI = {
  odber: ['priprava', 'gumicka', 'dezinfekce', 'vpich', 'hotovo'],
  ekg: ['priprava', 'nalepky', 'lezet', 'hotovo'],
  uzv: ['priprava', 'gel', 'vysetreni', 'hotovo'],
  jine: ['priprava', 'zakrok', 'hotovo'],
} as const;
export type Krok = (typeof KROKY_VYSETRENI)[keyof typeof KROKY_VYSETRENI][number];
export const krokyPro = (vysetreni: string): readonly Krok[] =>
  Object.hasOwn(KROKY_VYSETRENI, vysetreni) ? KROKY_VYSETRENI[vysetreni as keyof typeof KROKY_VYSETRENI] : [];
export const jeKrokPro = (vysetreni: string, krok: string | null | undefined): krok is Krok =>
  typeof krok === 'string' && (krokyPro(vysetreni) as readonly string[]).includes(krok);
export const KROK_POPIS: Record<Krok, string> = {
  priprava: 'Příprava', gumicka: 'Gumička', dezinfekce: 'Dezinfekce', vpich: 'Vpich', hotovo: 'Hotovo',
  nalepky: 'Nálepky', lezet: 'Ležet bez hnutí', gel: 'Gel', vysetreni: 'Vyšetření', zakrok: 'Zákrok',
};
/** kroky, při kterých medvídek vede dýchání (stav.dychani) */
export const KROKY_DYCHANI: readonly Krok[] = ['vpich', 'zakrok'];

export const JAZYKY = ['cs', 'uk', 'en', 'sk', 'auto'] as const;
export type Jazyk = (typeof JAZYKY)[number];
export const JAZYK_POPIS: Record<Jazyk, string> = {
  cs: 'Čeština', uk: 'Ukrajinština', en: 'Angličtina', sk: 'Slovenština', auto: 'Poznat automaticky',
};
/** pro větu „Medvídek zprávu přeloží do …“ */
export const JAZYK_DO: Record<Jazyk, string> = {
  cs: 'češtiny', uk: 'ukrajinštiny', en: 'angličtiny', sk: 'slovenštiny', auto: 'jazyka dítěte',
};

export const MsgPamet = z.object({
  typ: z.literal('pamet'),
  /** pridano | smazano_vse */
  akce: z.string().max(20),
  fakt: z.string().max(400).default(''),
}).passthrough();

export const MsgChyba = z.object({
  typ: z.literal('chyba'),
  /** stt | claude | tts | soniox */
  faze: z.string().max(20).default(''),
  zprava: z.string().max(500).default(''),
  ts: int.optional(),
}).passthrough();

export const MsgUpozorneni = z.object({
  typ: z.literal('upozorneni'),
  /** id upozornění od medvídka – server ho vrátí v upozorneni_ack a deduplikuje podle (mac, id) */
  id: z.union([z.string(), z.number()]).transform(String),
  uroven: UrovenWire,
  popis: z.string().max(300).default(''),
  citace: z.string().max(2000).default(''),
  /** FÁZE 4: true = Hugo dítěti řekl „Dám vědět sestřičce, za chvilku přijde“ → někdo musí jít.
   *  Chybí (starší firmware) → server použije true u nalehave, jinak false. */
  volat: z.boolean().optional(),
  /** FW 28.11. 15:00: dítě samo o něco požádalo (deka, pití, maminka, záchod) → karta „Dítě prosí“ s tlačítkem Vyřizuji */
  prosba: z.boolean().optional(),
  /** krátký vzkaz pro sestru, např. „Je mu zima, chce deku“ (jen u prosby) */
  vzkaz: z.string().max(300).optional(),
  ts: int.optional(),
}).passthrough();

export const MsgAck = z.object({
  typ: z.literal('ack'),
  id: z.union([z.number(), z.string()]).transform(Number),
  ok: z.boolean(),
  zprava: z.string().max(300).default(''),
}).passthrough();

export const MsgOta = z.object({ typ: z.literal('ota'), ok: z.boolean(), zprava: z.string().max(300).default('') }).passthrough();

/** Všechny zprávy po spárování. Neznámý typ: zaloguj (bez obsahu) a ignoruj, spojení nezavírej. */
export const BearZprava = z.discriminatedUnion('typ', [
  MsgStav, MsgRozhovorStart, MsgRozhovorKonec, MsgReplika, MsgPamet, MsgChyba, MsgUpozorneni, MsgAck, MsgOta,
  MsgFaze, MsgStrach, MsgSouhrn, MsgPruvodce, MsgPlan,
]);
export type BearZprava = z.infer<typeof BearZprava>;
export type MsgHello = z.infer<typeof MsgHello>;
export type MsgStav = z.infer<typeof MsgStav>;
export type MsgReplika = z.infer<typeof MsgReplika>;
export type MsgUpozorneni = z.infer<typeof MsgUpozorneni>;

/* ---------------------------------------------------------- server → medvídek */

export type OdpovedHello =
  | { typ: 'sparovani_ceka' }
  | { typ: 'sparovano'; token: string; id: string }
  | { typ: 'vitej'; id: string }
  | { typ: 'odmitnuto'; duvod: string };

/** Konfigurace za běhu – celá po připojení, pak jen změněná pole. Medvídek ji uloží do flash. */
export interface ConfigZprava {
  typ: 'config';
  nazev?: string;
  jmeno?: string;
  vek?: string;
  vysetreni?: 'odber' | 'ekg' | 'uzv' | 'jine' | '';
  hlasitost?: number;      // 0–100
  jas?: number;            // 0–255
  model?: string;          // id modelu Claude
  rychlost_hlasu?: number; // 0.7–1.2
  preruseni?: boolean;
  /** FÁZE 5: jazyk dítěte */
  jazyk?: Jazyk;
  /** FÁZE 7 (FW 28.11. 15:35): co o dítěti ví nemocnice, ≤ 2500 znaků; '' = smazat */
  kontext?: string;
  /** FÁZE 9 (PROTOCOL 8b): statečný plán z aplikace rodiče (≤ 200) a připravené kroky „priprava,gumicka“ */
  plan?: string;
  pripraveno?: string;
  /** FÁZE 10 (PROTOCOL 9a): ElevenLabs voice_id (efektivní hlas, shared/hlas.ts); rychlost je rychlost_hlasu */
  hlas?: string;
  /** FÁZE 10 (PROTOCOL 9b): schválené lekce z minulých rozhovorů (≤ 1800, shared/uceni.ts) */
  lekce?: string;
}

export const PRIKAZY = ['vydat', 'vratit', 'najit', 'zacit', 'ukoncit', 'hlasitost', 'restart', 'odparovat', 'ota', 'faze', 'souhrn', 'rict'] as const;
export type PrikazNazev = (typeof PRIKAZY)[number];

export type PrikazZprava = { typ: 'prikaz'; id: number } & (
  | { prikaz: 'vydat'; jmeno: string; vek: string; vysetreni: 'odber' | 'ekg' | 'uzv' | 'jine' | ''; zacit: boolean; jazyk?: Jazyk; kontext?: string; plan?: string; pripraveno?: string; pas?: boolean }
  | { prikaz: 'faze'; faze: Krok }
  | { prikaz: 'souhrn' }
  | { prikaz: 'rict'; text: string; hlas: 'sestra' | 'hugo' }
  | { prikaz: 'vratit' | 'najit' | 'zacit' | 'ukoncit' | 'restart' | 'odparovat' }
  | { prikaz: 'hlasitost'; hodnota: number }
  | { prikaz: 'ota'; url: string; md5?: string }
);

export interface UpozorneniAck { typ: 'upozorneni_ack'; id: string }

export interface EfektivniHlas {
  hlas: string;
  rychlost_hlasu: number;
  zdroj: 'vlastni' | 'oddeleni' | 'vychozi';
}

/** Jeden výpočet hlasu pro UI, přístupová pravidla ukázek i config medvídka. */
export function efektivniHlas(d: Pick<Device, 'hlas_vlastni' | 'oddeleni' | 'VOICE_ID' | 'VOICE_SPEED'>, settings?: Pick<Settings, 'hlas_oddeleni' | 'vychozi'>): EfektivniHlas {
  if (d.hlas_vlastni) return { hlas: d.VOICE_ID, rychlost_hlasu: d.VOICE_SPEED, zdroj: 'vlastni' };
  const oddeleni = settings?.hlas_oddeleni[d.oddeleni];
  if (oddeleni) return { hlas: oddeleni.voice_id, rychlost_hlasu: oddeleni.rychlost, zdroj: 'oddeleni' };
  return {
    hlas: settings?.vychozi.VOICE_ID ?? d.VOICE_ID,
    rychlost_hlasu: settings?.vychozi.VOICE_SPEED ?? d.VOICE_SPEED,
    zdroj: 'vychozi',
  };
}

/** Mapování pole zařízení (zarizeni.yaml) → klíče config zprávy. Jiná pole firmware za běhu neumí (jen config.h). */
export function deviceToConfig(d: {
  nazev: string; CHILD_NAME: string; CHILD_AGE: string; PROCEDURE: ConfigZprava['vysetreni'];
  DEFAULT_VOLUME: number; LED_BRIGHTNESS: number; LLM_MODEL: string; VOICE_ID: string; VOICE_SPEED: number; BARGE_IN: 0 | 1;
  hlas_vlastni: boolean; oddeleni: string;
  jazyk?: Jazyk;
}, settings?: Pick<Settings, 'hlas_oddeleni' | 'vychozi'>): ConfigZprava {
  const hlas = efektivniHlas(d, settings);
  const hlasProMedvidka = VOICE_ID_VZOR.test(hlas.hlas)
    ? hlas.hlas
    : settings?.vychozi.VOICE_ID && VOICE_ID_VZOR.test(settings.vychozi.VOICE_ID)
      ? settings.vychozi.VOICE_ID
      : VOICE_ID_NAHRADNI;
  return {
    typ: 'config', nazev: d.nazev, jmeno: d.CHILD_NAME, vek: d.CHILD_AGE, vysetreni: d.PROCEDURE,
    hlasitost: d.DEFAULT_VOLUME, jas: d.LED_BRIGHTNESS, model: d.LLM_MODEL, hlas: hlasProMedvidka,
    rychlost_hlasu: VOICE_ID_VZOR.test(hlas.hlas) ? hlas.rychlost_hlasu : settings?.vychozi.VOICE_SPEED ?? d.VOICE_SPEED,
    preruseni: d.BARGE_IN === 1,
    jazyk: d.jazyk ?? 'cs',
  };
}

/** Pole zařízení, která jdou do medvídka za běhu (změna = config zpráva hned). Ostatní = jen export config.h. */
export const ZIVA_POLE = ['nazev', 'CHILD_NAME', 'CHILD_AGE', 'PROCEDURE', 'DEFAULT_VOLUME', 'LED_BRIGHTNESS', 'LLM_MODEL', 'VOICE_SPEED', 'BARGE_IN', 'jazyk'] as const;
