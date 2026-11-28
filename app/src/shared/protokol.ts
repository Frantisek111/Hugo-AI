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
  kdo: z.enum(['dite', 'hugo', 'system']),
  text: z.string().max(4000),
  ts: int.optional(),
  stt_ms: int.optional(),
  claude_ms: int.optional(),
  tts_ms: int.optional(),
}).passthrough();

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
}

export const PRIKAZY = ['vydat', 'vratit', 'najit', 'zacit', 'ukoncit', 'hlasitost', 'restart', 'odparovat', 'ota'] as const;
export type PrikazNazev = (typeof PRIKAZY)[number];

export type PrikazZprava = { typ: 'prikaz'; id: number } & (
  | { prikaz: 'vydat'; jmeno: string; vek: string; vysetreni: 'odber' | 'ekg' | 'uzv' | 'jine' | ''; zacit: boolean }
  | { prikaz: 'vratit' | 'najit' | 'zacit' | 'ukoncit' | 'restart' | 'odparovat' }
  | { prikaz: 'hlasitost'; hodnota: number }
  | { prikaz: 'ota'; url: string; md5?: string }
);

export interface UpozorneniAck { typ: 'upozorneni_ack'; id: string }

/** Mapování pole zařízení (zarizeni.yaml) → klíče config zprávy. Jiná pole firmware za běhu neumí (jen config.h). */
export function deviceToConfig(d: {
  nazev: string; CHILD_NAME: string; CHILD_AGE: string; PROCEDURE: ConfigZprava['vysetreni'];
  DEFAULT_VOLUME: number; LED_BRIGHTNESS: number; LLM_MODEL: string; VOICE_SPEED: number; BARGE_IN: 0 | 1;
}): ConfigZprava {
  return {
    typ: 'config', nazev: d.nazev, jmeno: d.CHILD_NAME, vek: d.CHILD_AGE, vysetreni: d.PROCEDURE,
    hlasitost: d.DEFAULT_VOLUME, jas: d.LED_BRIGHTNESS, model: d.LLM_MODEL, rychlost_hlasu: d.VOICE_SPEED,
    preruseni: d.BARGE_IN === 1,
  };
}

/** Pole zařízení, která jdou do medvídka za běhu (změna = config zpráva hned). Ostatní = jen export config.h. */
export const ZIVA_POLE = ['nazev', 'CHILD_NAME', 'CHILD_AGE', 'PROCEDURE', 'DEFAULT_VOLUME', 'LED_BRIGHTNESS', 'LLM_MODEL', 'VOICE_SPEED', 'BARGE_IN'] as const;
