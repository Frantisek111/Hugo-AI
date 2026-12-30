/**
 * FÁZE 2 – KONTRAKT: události z medvídka, upozornění, souhrny dne, živá konfigurace, relace personálu.
 * Vlastník: orchestrátor. Firmware (hugo_arduino.ino) posílá přesně tyto tvary.
 *
 * BRÁNA PRO MEDVÍDKY (samostatný Fastify na 0.0.0.0:<nastaveni.brana.port>, výchozí 3001):
 *   POST /api/zarizeni/:id/udalosti       hlavička X-Hugo-Token = DEVICE_TOKEN z .env
 *                                         body UdalostiDavka -> 200 { ok: true, prijato: n }
 *                                         (duplicity podle (boot, seq) se tiše přeskočí, i tak 200)
 *   GET  /api/zarizeni/:id/nastaveni-zive  -> ZivaKonfigurace
 *   GET  /api/zarizeni/:id/config          -> FirmwareConfig
 *   Špatný/chybějící token -> 401; DEVICE_TOKEN není v .env -> 503 (brána vypnutá). Jiné cesty brána nemá.
 *
 * API personálu vyžaduje odemčenou relaci. Přihlášení a hlavičku X-Hugo-Pohled popisuje ucty.ts.
 *   GET  /api/upozorneni                   -> Upozorneni[] (nevyřízená naléhavost desc, pak čas desc)
 *   POST /api/upozorneni/:id/prevzit       -> Upozorneni (starší klienti)
 *   POST /api/upozorneni/:id/jdu           -> Upozorneni
 *   POST /api/upozorneni/:id/vyreseno      body { revize: string, poznamka?: string } -> Upozorneni
 *   POST /api/upozorneni/:id/ponechat      body { ponechat: boolean } -> Upozorneni
 *   GET  /api/zarizeni/:id/rozhovory       ?jen_dulezite=1 -> UlozenaUdalost[] (repliky + start/konec, čas asc)
 *                                          každé zobrazení zapíše řádek do historie.log (kdo, kdy, které zařízení)
 *   GET  /api/dnes                         -> Dnes
 *   POST /api/dnes/:id/pregenerovat        -> SouhrnDne
 *
 * Na zámku dostane personál jen přivolání bez volného textu a revize. Pro vyřízení se použije
 * revize_vyreseni ze zkontrolovaného odemčeného snímku, události nebo seznamu.
 *
 * SSE /api/udalosti navíc posílá (vedle "snapshot"):
 *   event "upozorneni"  data { akce: 'nove' | 'zmena', upozorneni: Upozorneni }   – hned, kvůli zvuku/toastu
 *   event "rozhovor"    data { zarizeni: string }                                 – nová replika; klient si ji načte s relací
 */
import { z } from 'zod';
import { FirmwareConfig } from './schema';

/* ------------------------------------------------------------- úrovně */

export const UROVNE = ['info', 'dulezite', 'nalehave'] as const;
export const Uroven = z.enum(UROVNE);
export type Uroven = z.infer<typeof Uroven>;
export const UROVEN_PORADI: Record<Uroven, number> = { info: 1, dulezite: 2, nalehave: 3 };
export const UROVEN_POPIS: Record<Uroven, string> = { info: 'Informace', dulezite: 'Důležité', nalehave: 'Naléhavé' };
export const UPOZORNENI_Z_DOMOVA = 'Naléhavé upozornění z domova';
export const vyssiUroven = (a: Uroven, b: Uroven): Uroven => (UROVEN_PORADI[a] >= UROVEN_PORADI[b] ? a : b);

/* ------------------------------------------- události z firmwaru (POST) */

export const FW_STAVY = ['idle', 'listen', 'think', 'speak', 'error'] as const;
export const FwStav = z.enum(FW_STAVY);
export type FwStav = z.infer<typeof FwStav>;

const zaklad = {
  /** pořadové číslo od zapnutí (0, 1, 2 …) */
  seq: z.number().int().nonnegative(),
  /** náhodné číslo vylosované při startu medvídka – (boot, seq) je jedinečné */
  boot: z.number().int().nonnegative(),
  /** millis() v okamžiku vzniku události */
  uptime_ms: z.number().int().nonnegative(),
  /** unix ms z NTP, nebo 0 když čas ještě není synchronizovaný */
  ts: z.number().int().nonnegative(),
};

export const EvStav = z.object({ ...zaklad, typ: z.literal('stav'),
  stav: FwStav, rssi: z.number().int(), free_ram: z.number().int(), fw: z.string().max(40),
  hlasitost: z.number().int().min(0).max(100), uptime_s: z.number().int().nonnegative() });
export const EvRozhovorStart = z.object({ ...zaklad, typ: z.literal('rozhovor_start') });
export const EvRozhovorKonec = z.object({ ...zaklad, typ: z.literal('rozhovor_konec'),
  delka_s: z.number().int().nonnegative(), repliky: z.number().int().nonnegative(),
  duvod: z.enum(['ticho', 'tlacitko', 'nove_dite', 'chyba', 'jine']) });
export const EvReplika = z.object({ ...zaklad, typ: z.literal('replika'),
  kdo: z.enum(['dite', 'hugo', 'system', 'sestra']), text: z.string().max(2000),
  /** FÁZE 5: český překlad Hugovy věty / poslední věty dítěte (dítě nemluví česky) */
  preklad: z.string().max(2000).optional(),
  preklad_dite: z.string().max(2000).optional(),
  stt_ms: z.number().int().nonnegative().optional(),
  claude_ms: z.number().int().nonnegative().optional(),
  tts_first_ms: z.number().int().nonnegative().optional() });
export const EvPamet = z.object({ ...zaklad, typ: z.literal('pamet'), fakt: z.string().max(300) });
export const EvChyba = z.object({ ...zaklad, typ: z.literal('chyba'),
  faze: z.enum(['wifi', 'stt', 'llm', 'tts', 'audio', 'jine']), zprava: z.string().max(300) });
export const EvUpozorneni = z.object({ ...zaklad, typ: z.literal('upozorneni'),
  uroven: Uroven, popis: z.string().max(200), citace: z.string().max(1000),
  /** FÁZE 4: medvídek přivolává sestru (viz Upozorneni.volat) */
  volat: z.boolean().optional(),
  /** FÁZE 6: prosba dítěte + vzkaz (viz Upozorneni.prosba) */
  prosba: z.boolean().optional(),
  vzkaz: z.string().max(300).optional() });

export const FirmwareUdalost = z.discriminatedUnion('typ', [EvStav, EvRozhovorStart, EvRozhovorKonec, EvReplika, EvPamet, EvChyba, EvUpozorneni]);
export type FirmwareUdalost = z.infer<typeof FirmwareUdalost>;

export const UdalostiDavka = z.object({
  /** millis() v okamžiku odeslání – server z toho dopočítá čas událostí bez NTP */
  odeslano_uptime_ms: z.number().int().nonnegative(),
  udalosti: z.array(FirmwareUdalost).min(1).max(50),
});
export type UdalostiDavka = z.infer<typeof UdalostiDavka>;

/** Řádek v data/udalosti/YYYY-MM-DD/<id>.jsonl (jen append). */
export type UlozenaUdalost = FirmwareUdalost & {
  /** `${boot}-${seq}` */
  id: string;
  zarizeni: string;
  /** ISO čas vzniku: ts když > 0, jinak prijato − (odeslano_uptime_ms − uptime_ms) */
  cas: string;
  prijato: string;
  /** u replik dítěte: úroveň upozornění, které k ní patří (pro zvýraznění v přepisu) */
  uroven?: Uroven;
};

/* ------------------------------------------------- živá konfigurace (GET) */

/** Co si medvídek stahuje po startu a každých 60 s. Mění se bez nahrávání firmwaru. */
export const ZivaKonfigurace = FirmwareConfig.pick({
  CHILD_NAME: true, CHILD_AGE: true, PROCEDURE: true, DEFAULT_VOLUME: true,
  LED_BRIGHTNESS: true, LLM_MODEL: true, VOICE_SPEED: true,
}).extend({
  /** zvýší se při každém „Nové dítě". Medvídek si při startu číslo jen zapamatuje; když se později změní,
   *  smaže historii rozhovoru i paměť. Server ho drží v data/zive.json, aby přežil restart. */
  nove_dite_seq: z.number().int().nonnegative(),
});
export type ZivaKonfigurace = z.infer<typeof ZivaKonfigurace>;

/** Poslední heartbeat medvídka (snapshot.zive[id]). Starší než 30 s = offline. */
export interface ZivyStav {
  posledni_heartbeat: string;
  stav: FwStav;
  rssi: number;
  free_ram: number;
  fw: string;
  hlasitost: number;
  uptime_s: number;
}
/** idle→klid, listen→poslouchá, think→přemýšlí, speak→mluví; error → stav 'chyba' */
export const FW_NA_AKTIVITU = { idle: 'klid', listen: 'poslouchá', think: 'přemýšlí', speak: 'mluví', error: 'klid' } as const;

/* ------------------------------------------------------- upozornění */

/** FÁZE 11: krátký text upozornění pro sestru */
export const KRATCE_MAX = 60;
/** FÁZE 11: druh prosby / upozornění → ikona na kartě */
export const IKONY_UPOZORNENI = ['deka', 'piti', 'jidlo', 'zachod', 'rodic', 'bolest', 'strach', 'nevolnost', 'hracka', 'jine'] as const;
export type IkonaUpozorneni = (typeof IKONY_UPOZORNENI)[number];

export const RevizeVyreseni = z.string().regex(/^[a-f0-9]{64}$/);
export const ZMENA_UPOZORNENI = 'Upozornění se změnilo. Zkontrolujte aktuální znění a stav.';
export const NEPREVZATE_PRIVOLANI = 'Než přivolání označíte jako vyřešené, převezměte ho.';

export const Upozorneni = z.object({
  id: z.string(),
  /** Jen pro odemčené rozhraní personálu. Není součástí knihy upozornění. */
  revize_vyreseni: RevizeVyreseni.optional(),
  zarizeni: z.string(),
  /** Upozornění ze zápůjčky domů. Patří k původní zápůjčce, nikdy k aktuální návštěvě zařízení. */
  domov: z.boolean().optional(),
  /** Ponechané nebo opožděné hlášení z doby před posledním předáním medvídka. */
  predchozi: z.boolean().optional(),
  /** Přivolání nelze spolehlivě přiřadit k návštěvě. Nikdy nedoplňovat dítě ani pokoj. */
  neurcene: z.boolean().optional(),
  nazev_zarizeni: z.string(),
  umisteni: z.string(),
  cas: z.string(),
  uroven: Uroven,
  /** krátký popis od medvídka nebo klasifikátoru */
  popis: z.string(),
  /** přesná poslední věta dítěte */
  citace: z.string(),
  /** id repliky dítěte v přepisu (UlozenaUdalost.id), když je známá */
  replika_id: z.string().optional(),
  zdroj: z.enum(['medvidek', 'klasifikator', 'oba']),
  /** zdůvodnění klasifikátoru */
  duvod: z.string().optional(),
  /**
   * nove → (jen volat) jde → vyreseno. 'prevzato' je stará hodnota z fáze 2 (čte se jako 'jde').
   */
  stav: z.enum(['nove', 'prevzato', 'jde', 'vyreseno']),
  prevzal: z.string().optional(),
  prevzato_cas: z.string().optional(),
  /** FÁZE 4: medvídek dítěti řekl, že přijde sestřička → někdo MUSÍ jít (celoobrazovkové přivolání, zvuk do „Jdu tam“).
   *  false = jen poznámka do seznamu, bez zvuku a banneru. Chybí-li ve zprávě medvídka: true u nalehave, jinak false.
   *  Upozornění jen od klasifikátoru (medvídek nic neřekl): true u nalehave, jinak false. */
  volat: z.boolean().optional(),
  /** oddělení zařízení v okamžiku vzniku (pro filtrování sester) */
  oddeleni: z.string().optional(),
  /** Převzetí upozornění („Jdu tam“ na oddělení, „Přebírám“ u zápůjčky domů). */
  jde_kdo: z.string().optional(),
  jde_cas: z.string().optional(),
  /** „Vyřešeno“ (+ volitelná poznámka) */
  vyreseno_kdo: z.string().optional(),
  vyreseno_cas: z.string().optional(),
  poznamka: z.string().max(300).optional(),
  /** FÁZE 6: dítě samo o něco požádalo (deka, pití, maminka, záchod). UI: karta „Dítě prosí“ (vzkaz velkým písmem,
   *  citace menším), měkký zvuk místo zvonění přivolání, tlačítko „Vyřizuji“ = POST /api/upozorneni/:id/jdu (stav 'jde',
   *  karta zešedne „vyřizuje <jde_kdo>“), pak „Vyřešeno“. Naléhavé (uroven nalehave) zůstává červené a hlasité i s prosbou.
   *  Bez „Vyřizuji“ eskaluje jako každé přivolání (60 s). */
  prosba: z.boolean().optional(),
  /** vzkaz pro sestru, např. „Je mu zima, chce deku“ */
  vzkaz: z.string().max(300).optional(),
  /** FÁZE 11: krátký text pro sestru, nejvýš KRATCE_MAX znaků, tvar „co chce / co se děje“ („Chce deku, je mu zima“).
   *  Bez vysvětlování. Server ho doplní při vzniku (pravidla, jinak Claude Haiku); UI ukazuje kratce ?? vzkaz ?? popis. */
  kratce: z.string().max(60).optional(),
  /** FÁZE 11: ikona na kartě (Lucide v UI, ne emoji) */
  ikona: z.enum(IKONY_UPOZORNENI).optional(),
  /** FÁZE 8: poznámka velmi podobná jiné od stejného medvídka do 3 minut: v seznamu ano, notifikace (zvuk, okno) ne */
  potlaceno: z.boolean().optional(),
  /** FÁZE 9: kolikrát přišlo stejné / skoro stejné upozornění od stejného medvídka do 3 minut (sloučené; UI „×2“) */
  opakovani: z.number().int().min(1).optional(),
  /** FÁZE 4 eskalace přivolání: bez „Jdu tam“ do 60 s (dulezite) / 20 s (nalehave) → vidí ho správce i všechna oddělení, banner zčervená, zvuk zesílí */
  eskalovano_cas: z.string().optional(),
  /** naléhavé bez převzetí déle než nastaveni.upozorneni.eskalace_s */
  eskalovano: z.boolean(),
  /** „Ponechat pro hlášení" – retence ho nesmaže */
  ponechat: z.boolean(),
});
export type Upozorneni = z.infer<typeof Upozorneni>;

/** data/upozorneni.jsonl – jen append; stav se skládá přehráním řádků. */
export type UpozorneniZaznam =
  | { typ: 'nove'; upozorneni: Upozorneni; predani?: number; prijate?: string[] }
  | { typ: 'zmena'; id: string; cas: string; zmena: Partial<Upozorneni>; prijata?: string }
  | { typ: 'smazano'; id: string; cas: string };

/** Výsledek klasifikátoru (Claude Haiku, deterministicky: effort low + JSON schema; Haiku 5.5 nepřijímá temperature). 'zadne' = nic. */
export const Klasifikace = z.object({
  uroven: z.enum(['zadne', ...UROVNE]),
  duvod: z.string(),
});
export type Klasifikace = z.infer<typeof Klasifikace>;

/* ---------------------------------------------------------- souhrn dne */

export const NALADY = ['klidná', 'nervózní', 'vystrašená', 'veselá'] as const;

export const SouhrnDne = z.object({
  zarizeni: z.string(),
  den: z.string(),
  vygenerovano: z.string(),
  model: z.string(),
  souhrn: z.string(),
  nalada: z.enum(NALADY),
  co_pomohlo: z.array(z.string()),
  temata: z.array(z.string()),
  dulezite_momenty: z.array(z.object({
    cas: z.string(), uroven: Uroven, text: z.string(), citace: z.string(),
    /** UlozenaUdalost.id – klik skočí na řádek v přepisu */
    replika_id: z.string().optional(),
  })),
  doporuceni_pro_personal: z.string().optional(),
});
export type SouhrnDne = z.infer<typeof SouhrnDne>;

/** Pás oddělení nahoře na obrazovce Dnes. Počítá se z anonymních denních statistik (data/statistiky/YYYY-MM-DD.json). */
export interface PasOddeleni {
  deti: number;
  celkovy_cas_s: number;
  upozorneni: Record<Uroven, number>;
  /** průměr (stt_ms + claude_ms + tts_first_ms) přes repliky Huga, null když nejsou data */
  prumerna_odezva_ms: number | null;
}

export interface DnesKarta {
  zarizeni: string;
  /** Návštěva ze stejného snímku jako dítě. null znamená medvídka bez návštěvy. */
  navsteva?: string | null;
  nazev: string;
  umisteni: string;
  oddeleni: string;
  dite: { jmeno: string; vek: string; procedura: string };
  souhrn: SouhrnDne | null;
  /** souhrn se právě generuje */
  generuje_se: boolean;
  /** Zohledňuje i vypnutou službu v produkci. */
  generovani_dostupne?: boolean;
  /** česká chyba poslední generace (např. chybí ANTHROPIC_API_KEY); UI ji ukáže s akcí */
  chyba?: string;
  /** počet replik dnes */
  repliky: number;
  upozorneni: Upozorneni[];
}

export interface Dnes {
  den: string;
  pas: PasOddeleni;
  karty: DnesKarta[];
}

/* -------------------------------------------------------- relace personálu */

export type Role = 'sestra' | 'technik';

export interface Relace {
  token: string;
  jmeno: string;
  /** FÁZE 3: technik smí navíc Wi-Fi, klíče, ladění zvuku, firmware, párování (TECH_PIN). Chybí = sestra. */
  role?: Role;
  /** ISO; relace platí 8 h */
  plati_do: string;
}

/* ================================================================ FÁZE 3 */

/** Živé spojení spárovaného medvídka (z WebSocketu, události stav). Nic z toho se nevymýšlí: neznámé = null. */
export interface SpojeniZarizeni {
  pripojeno: boolean;
  /** Do potvrzení změny nesmí medvídek dostat další dítě ani zprávu určenou jiné návštěvě. */
  nepotvrzeno?: 'vydat' | 'vratit' | 'odparovat' | 'ota';
  /** Revize pro aktualizaci právě připojeného medvídka. */
  ota_revize?: string;
  /** ISO čas poslední zprávy od medvídka; null = od startu serveru se neozval */
  posledni_kontakt: string | null;
  /** stav z firmwaru: klid | poslouchá | přemýšlí | mluví | chyba | wifi | start */
  stav: string | null;
  v_rozhovoru: boolean;
  hlasitost: number | null;
  jas: number | null;
  ram_kb: number | null;
  uptime_s: number | null;
  rssi: number | null;
  fw: string | null;
  ip: string | null;
  /** Poslední hlášení zařízení o aktualizaci. Spuštěnou verzi ověřte po připojení. */
  ota: { ok: boolean; zprava: string; cas: string } | null;
  /** Ověřená kategorie a český popis ze společného slovníku. Štítek po minutě zmizí. */
  posledni_chyba?: { faze: string; zprava: string; cas: string } | null;
  /** FÁZE 5 (ze stav): krok vyšetření, jazyk, Hugo vede dýchání, strach (když je známý) */
  faze?: string | null;
  jazyk?: string | null;
  dychani?: boolean;
  strach_pred?: number | null;
  strach_po?: number | null;
}

/** Medvídek připojený přes WS, kterého technik ještě nespároval. */
export interface CekajiciMedvidek {
  mac: string;
  fw: string;
  ip: string;
  rssi: number;
  /** ISO čas prvního hello */
  od: string;
}

/** Původní popis ve výběru správce. Neobsahuje údaje dítěte ani nové hodnoty z formuláře. */
export interface PuvodniZarizeniParovani {
  nazev: string;
  umisteni: string;
  oddeleni: string;
}

/** POST /api/parovani (technik) */
export interface ParovaniRequest {
  mac: string;
  /** Identita připojení. Stejná MAC po novém přihlášení vyžaduje novou kontrolu. */
  ceka_od: string;
  /** Původní vazba v knize párování, prázdná pro nový nebo dosud nespárovaný záznam. */
  puvodni_mac: string;
  /** spárovat s existujícím zařízením (např. hugo-01); bez něj vznikne nové */
  id?: string;
  /** V provozu povinné pro existující ID. Při založení se neposílá. */
  puvodni?: PuvodniZarizeniParovani;
  nazev: string;
  oddeleni: string;
  umisteni: string;
}

/** Údaje z formuláře „Vydat dítěti“. Při odeslání API přidá cil: { mac, oddeleni } z původního výběru. */
export interface VydatRequest {
  jmeno: string;
  vek: string;
  vysetreni: 'odber' | 'ekg' | 'uzv' | 'jine' | '';
  umisteni?: string;
  /** medvídek rovnou pozdraví */
  zacit: boolean;
  /** FÁZE 5: jazyk dítěte (výchozí 'cs') */
  jazyk?: 'cs' | 'uk' | 'en' | 'sk' | 'auto';
  /** FÁZE 7: dítě z nemocničního systému (FHIR Patient id) */
  fhir_patient?: string;
  /** Nová volba z nemocničního systému. Při převzetí návštěvy se používá pouze její původní vazba. */
  fhir_vyber?: string;
  /** FÁZE 7: Profil pro HUGO schválený sestrou (≤ 2500 znaků), jde medvídkovi jako kontext */
  kontext?: string;
  /** FÁZE 9: id čekající návštěvy (založené dopředu), ke které se medvídek vydává */
  navsteva?: string;
  /** FÁZE 11: dítě s poruchou autistického spektra (PAS) → medvídek mluví přesně, doslova, bez překvapení (PROTOCOL: "pas") */
  pas?: boolean;
}

/** POST /api/zarizeni/:id/prikaz – jednoduché příkazy */
export type PrikazRequest =
  | { prikaz: 'najit' | 'zacit' | 'ukoncit' | 'restart' }
  | { prikaz: 'hlasitost'; hodnota: number };

/** Výsledek příkazu: server čeká na ack medvídka max 8 s. */
export interface PrikazVysledek {
  /** true = medvídek potvrdil (nebo je změna uložená a odložená); false = odmítl (zprava) */
  ok: boolean;
  zprava: string;
  /** Vydání a vrácení vždy obsahují tento příznak. True znamená uložené v Centru, dosud bez potvrzení medvídka. */
  odlozeno?: boolean;
}

/** Nahraný firmware (.bin) pro OTA. */
export interface FirmwareSoubor {
  soubor: string;
  velikost: number;
  /** Bez otisku konkrétní verze nelze obraz smazat ani odeslat. */
  sha256: string;
  md5: string;
  nahrano: string;
}
