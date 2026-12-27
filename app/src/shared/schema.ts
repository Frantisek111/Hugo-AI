/**
 * SDÍLENÉ SCHÉMA – jediný zdroj pravdy pro klienta i server.
 * Vlastník: orchestrátor. Změny jen po domluvě (post_message orchestrátorovi).
 *
 * Konvence:
 *  - metadata zařízení = malá písmena česky (id, nazev, oddeleni …)
 *  - pole firmwaru     = VELKÁ PÍSMENA přesně jako #define v config.h
 */
import { z } from 'zod';
import type { CekajiciMedvidek, SpojeniZarizeni, Upozorneni, ZivyStav } from './udalosti';
import type { Navsteva } from './vysetreni';

/* ------------------------------------------------------------------ výčty */

export const STAVY = ['online', 'offline', 'nabíjí', 'chyba', 'údržba'] as const;
export const Stav = z.enum(STAVY);
export type Stav = z.infer<typeof Stav>;

/** Co medvídek právě dělá (barva LED kruhu). Má smysl jen když stav ≠ offline/chyba. */
export const AKTIVITY = ['klid', 'poslouchá', 'přemýšlí', 'mluví'] as const;
export const Aktivita = z.enum(AKTIVITY);
export type Aktivita = z.infer<typeof Aktivita>;

/** Barva karty = barva LED. Viz ledBarva(). Názvy odpovídají tokenům --led-* v tokens.css. */
export type LedBarva = 'klid' | 'posloucha' | 'premysli' | 'mluvi' | 'chyba' | 'offline';

export const PROCEDURY = ['odber', 'ekg', 'uzv', 'jine', ''] as const;
export const Procedura = z.enum(PROCEDURY);
export type Procedura = z.infer<typeof Procedura>;

export const TTS_MODELY = ['eleven_flash_v2_5', 'eleven_multilingual_v2'] as const;
export const LLM_MODELY = ['claude-haiku-5-5', 'claude-sonnet-5-5'] as const;
const HlasIdZeSouboru = z.string().max(256).catch((ctx) => typeof ctx.input === 'string' ? ctx.input.slice(0, 256) : '');

/* --------------------------------------------------------------- pomocné */

const int = (min: number, max: number) => z.number().int('Musí být celé číslo').min(min, `Nejméně ${min}`).max(max, `Nejvýše ${max}`);
const num = (min: number, max: number) => z.number().min(min, `Nejméně ${min}`).max(max, `Nejvýše ${max}`);
const bit = z.union([z.literal(0), z.literal(1)], { errorMap: () => ({ message: 'Musí být 0 nebo 1' }) });
const text = (max = 200) => z.string().max(max, `Nejvýše ${max} znaků`);

/* ------------------------------------------------------- pole firmwaru */

/**
 * Všechny hodnoty, které jdou do config.h. Klíč = název #define.
 * Tajné hodnoty (API klíče, WIFI_PASS) sem NEPATŘÍ – jsou jen v .env.
 */
export const FirmwareConfig = z.object({
  // Dítě a vyšetření
  CHILD_NAME: text(40),
  CHILD_AGE: z.string().regex(/^(\d{1,2})?$/, 'Věk zadejte celým číslem od 0 do 18 nebo nechte pole prázdné.')
    .refine((s) => s === '' || Number(s) <= 18, 'Věk zadejte celým číslem od 0 do 18 nebo nechte pole prázdné.'),
  PROCEDURE: Procedura,

  // Hlas a osobnost
  /** Čtení starších YAML zachová neplatné ID kvůli varování; změny validuje úložiště. */
  VOICE_ID: HlasIdZeSouboru,
  TTS_MODEL: z.enum(TTS_MODELY),
  VOICE_SPEED: num(0.7, 1.2),
  LLM_MODEL: z.enum(LLM_MODELY),
  STT_MODEL: z.string().min(1, 'Zadejte název modelu.').max(64),

  // Zvuk a mikrofon
  DEFAULT_VOLUME: int(0, 100),
  MIC_GAIN_DB: int(0, 37).refine((n) => n % 3 === 0, 'Zesílení jde po 3 dB (0, 3, 6 … 36)'),
  PA_ACTIVE_LEVEL: bit,
  MIC_USE_3_4: bit,
  LED_BRIGHTNESS: int(0, 255),

  // Chování rozhovoru
  AUTO_START: bit,
  NUDGE_AFTER_MS: int(2000, 30000),
  MAX_NUDGES: int(0, 20),
  NO_SPEECH_TIMEOUT_MS: int(2000, 60000),
  SILENCE_END_MS: int(300, 5000),
  MAX_RECORD_SEC: int(5, 30),
  SHORT_UTT_EXTRA_MS: int(0, 3000),
  BARGE_IN: bit,
  BARGE_FACTOR: num(1, 10),
  BARGE_MIN_RMS: int(100, 5000),
  BARGE_MS: int(50, 2000),
  SONIOX_MODEL: z.string().min(1, 'Zadejte název modelu.').max(64),
  SONIOX_SENSITIVITY: num(-1, 1),
  SONIOX_MAX_END_MS: int(500, 3000),
});
export type FirmwareConfig = z.infer<typeof FirmwareConfig>;
export type FirmwareKey = keyof FirmwareConfig;
export const FIRMWARE_KEYS = Object.keys(FirmwareConfig.shape) as FirmwareKey[];

/* ------------------------------------------------------------ zařízení */

export const DeviceMeta = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,31}$/, 'ID: malá písmena, číslice a pomlčky (např. hugo-05)'),
  nazev: text(60).min(1, 'Zadejte název medvídka.'),
  oddeleni: text(80),
  umisteni: text(80),
  poznamka: text(1000),
  /** FÁZE 3: stav/aktivita/posledni_aktivita počítá server z WebSocketu (v yaml se ignorují). */
  stav: Stav,
  aktivita: Aktivita,
  /** FÁZE 3: medvídek baterii nehlásí → null = neznámá, UI ukáže „—“ */
  baterie: int(0, 100).nullable().default(null),
  /** FÁZE 3: MAC spárovaného medvídka (24:58:7C:AB:12:34); prázdné = zatím nespárován */
  mac: z.string().max(17).default(''),
  firmware_verze: text(40),
  /** ISO 8601, např. 2026-11-27T21:40:00+01:00; prázdné = nikdy */
  posledni_aktivita: z.string(),
  /** název profilu z nastaveni.wifi_profily */
  wifi_profil: text(60),
  /** fakta, která si medvídek pamatuje o aktuálním dítěti */
  pamet: z.array(text(300)),
  /** FÁZE 5: jazyk dítěte (cs výchozí); jde do medvídka v config i ve „vydat“ */
  jazyk: z.enum(['cs', 'uk', 'en', 'sk', 'auto']).default('cs'),
  /** FÁZE 10: true = hlas přepsaný u tohoto medvídka (VOICE_ID/VOICE_SPEED), false = výchozí hlas oddělení (shared/hlas.ts) */
  hlas_vlastni: z.boolean().default(false),
  /** FÁZE 11: aktuální dítě má PAS (autismus); jde medvídkovi ve „vydat“ (i opožděném), Odepnout pacienta ho vypne */
  pas: z.boolean().default(false),
});
export type DeviceMeta = z.infer<typeof DeviceMeta>;

export const Device = DeviceMeta.merge(FirmwareConfig);
export type Device = z.infer<typeof Device>;

/** Tělo PUT /api/zarizeni/:id – jen změněná pole. id měnit nejde. */
export const DevicePatch = Device.omit({ id: true }).partial();
export type DevicePatch = z.infer<typeof DevicePatch>;

/* ---------------------------------------------------------- nastavení */

export const WifiProfil = z.object({
  nazev: text(40).min(1, 'Zadejte název profilu.'),
  ssid: text(64).min(1, 'Zadejte název sítě (SSID).'),
});
export type WifiProfil = z.infer<typeof WifiProfil>;

export const Hlas = z.object({
  nazev: text(40).min(1, 'Zadejte název hlasu.'),
  id: z.string().min(1, 'Zadejte ID hlasu z ElevenLabs.').max(64),
});
export type Hlas = z.infer<typeof Hlas>;

export const Settings = z.object({
  /** ZRUŠENO ve fázi 3 (žádná simulovaná data v aplikaci). Ponecháno jen kvůli starým souborům, ignoruje se. */
  demo_rezim: z.boolean().default(false),
  oddeleni: z.array(text(80)),
  wifi_profily: z.array(WifiProfil),
  hlasy: z.array(Hlas),
  /** FÁZE 10: výchozí hlas oddělení (shared/hlas.ts); klíč = název oddělení */
  hlas_oddeleni: z.record(z.string(), z.object({ voice_id: HlasIdZeSouboru, rychlost: z.number().min(0.7).max(1.2) })).default({}),
  /** výchozí hodnoty pro nová zařízení a pro tlačítko „Výchozí" */
  vychozi: FirmwareConfig,
  /** složka sketche, relativně ke složce app (nebo absolutní). Přebíjí ji FIRMWARE_DIR v .env */
  firmware_slozka: z.string().min(1),
  /** FÁZE 2: upozornění a soukromí */
  upozorneni: z.object({
    /** po kolika hodinách se mažou přepisy a souhrny (nevyřízená naléhavá a „ponechat" nikdy) */
    retence_hodin: z.number().int().min(1).max(720).default(24),
    /** po kolika sekundách bez převzetí se naléhavé upozornění eskaluje */
    eskalace_s: z.number().int().min(30).max(1800).default(120),
    /** push na telefon přes ntfy (téma je tajné, v .env NTFY_TOPIC) */
    ntfy_zapnuto: z.boolean().default(false),
    ntfy_server: z.string().url('Zadejte celou adresu serveru (např. https://ntfy.sh).').default('https://ntfy.sh'),
    zvuk: z.boolean().default(true),
  }).default({}),
  /** FÁZE 2: brána, přes kterou medvídci posílají události (0.0.0.0:port, token DEVICE_TOKEN v .env) */
  brana: z.object({
    port: z.number().int().min(1024).max(65535).default(3001),
    /** APP_URL, kterou dostane medvídek v config.h, např. http://192.168.1.50:3001; prázdné = medvídek nic neposílá */
    app_url: z.string().default(''),
  }).default({}),
});
export type Settings = z.infer<typeof Settings>;

export const SettingsPatch = Settings.partial();
export type SettingsPatch = z.infer<typeof SettingsPatch>;

/* ------------------------------------------------------ tajné hodnoty */

export const PEVNE_TAJNE = ['ANTHROPIC_API_KEY', 'SONIOX_API_KEY', 'ELEVENLABS_API_KEY', 'NTFY_TOPIC'] as const;
export const TajnyKlic = z.string().regex(/^(ANTHROPIC_API_KEY|SONIOX_API_KEY|ELEVENLABS_API_KEY|DEVICE_TOKEN|NTFY_TOPIC|WIFI_PASS_[A-Z0-9_]+)$/, 'Neznámý klíč');

/** Co server o tajemství prozradí prohlížeči – nikdy celou hodnotu. */
export const TajnaHodnota = z.object({
  klic: z.string(),
  nastaveno: z.boolean(),
  /** např. "sk-ant-…gAA"; prázdné když není nastaveno */
  maska: z.string(),
});
export type TajnaHodnota = z.infer<typeof TajnaHodnota>;

/** Stav pro správce neobsahuje ani část uložené hodnoty. Profil je součástí ověřované volby. */
export const StavTajne = z.object({
  klic: TajnyKlic,
  nastaveno: z.boolean(),
  maska: z.string(),
  revize: z.string().regex(/^[a-f0-9]{64}$/),
  profil: WifiProfil.strict().nullable(),
}).strict()
  .refine((t) => t.maska === (t.nastaveno ? '•••••' : ''), 'Neplatný stav uložené hodnoty.')
  .refine(({ klic, profil }) => {
    if (profil === null) return PEVNE_TAJNE.some((k) => k === klic);
    return !!profil.nazev.trim() && !!profil.ssid.trim() && wifiPassEnvKey(profil.nazev) === klic;
  }, 'Zkontrolujte vybraný profil Wi-Fi.');
export type StavTajne = z.infer<typeof StavTajne>;

/* ------------------------------------------------------------ historie */

export const HistoryEntry = z.object({
  /** ISO čas */
  cas: z.string(),
  /** id zařízení, nebo "nastaveni" pro globální změny */
  zarizeni: z.string(),
  pole: z.string(),
  /** tajemství jsou vždy "***" */
  stara: z.string(),
  nova: z.string(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

/* ------------------------------------------------- chyba ručně upraveného souboru */

export const FileError = z.object({
  soubor: z.enum(['zarizeni.yaml', 'nastaveni.yaml']),
  /** česky, srozumitelně, např. "Řádek 14: hodnota DEFAULT_VOLUME musí být nejvýše 100" */
  zprava: z.string(),
  radek: z.number().int().optional(),
  sloupec: z.number().int().optional(),
});
export type FileError = z.infer<typeof FileError>;

/* ----------------------------------------------------------- snapshot */

/** Celý stav aplikace. GET /api/stav a každá SSE událost "snapshot" posílá přesně tohle. */
export interface Snapshot {
  /** V prohlížeči se musí shodovat s posledním ověřeným stavem účtu. */
  revize_pohledu?: string;
  /** Verze neprázdných seznamů vzpomínek podle id viditelného medvídka. Při zamčení vždy prázdné. */
  revize_pameti?: Record<string, string>;
  /** Verze údajů pro vrácení každého viditelného medvídka. Při zamčení vždy prázdné. */
  revize_vraceni?: Record<string, string>;
  /** Verze jednotlivých částí nastavení, jen pro odemčeného správce. */
  revize_nastaveni?: Partial<Record<keyof Settings, string>>;
  zarizeni: Device[];
  nastaveni: Settings;
  /** prázdné pole = soubory jsou v pořádku */
  chybySouboru: FileError[];
  /** zrcadlí nastaveni.demo_rezim; hodnoty stav/aktivita/baterie/posledni_aktivita jsou pak simulované */
  demo: boolean;
  /** ISO čas vytvoření snapshotu */
  cas: string;
  /** FÁZE 2: nevyřízená upozornění + převzatá za posledních 24 h (banner, zvonek, toasty) */
  upozorneni: Upozorneni[];
  /** FÁZE 2: poslední heartbeat skutečných medvídků podle id (jen ti, co se ozvali) */
  zive: Record<string, ZivyStav>;
  /** FÁZE 2: true když je v .env STAFF_PIN */
  pinNastaven: boolean;
  /** FÁZE 3: živé spojení medvídků podle id (jen spárovaní). Povinné po úkolu „spojení s medvídky“. */
  spojeni?: Record<string, SpojeniZarizeni>;
  /** FÁZE 3: medvídci připojení přes WebSocket, kteří čekají na spárování technikem */
  cekajiciNaParovani?: CekajiciMedvidek[];
  /** FÁZE 3: true když je v .env TECH_PIN (FÁZE 4: nepoužívá se, účty mají vlastní PINy) */
  techPinNastaven?: boolean;
  /** FÁZE 4: snapshot pro zamčenou relaci – zarizeni bez údajů o dítěti, upozornění jen volat:true bez citace a popisu */
  zamceno?: boolean;
  /** FÁZE 5: aktivní návštěvy (vyšetření) podle id zařízení – viz shared/vysetreni.ts */
  navstevy?: Record<string, Navsteva>;
}

/* ----------------------------------------------------------- pomocníci */

export function ledBarva(d: Pick<Device, 'stav' | 'aktivita'>): LedBarva {
  if (d.stav === 'offline') return 'offline';
  if (d.stav === 'chyba') return 'chyba';
  switch (d.aktivita) {
    case 'poslouchá': return 'posloucha';
    case 'přemýšlí': return 'premysli';
    case 'mluví': return 'mluvi';
    default: return 'klid';
  }
}

export const LED_POPIS: Record<LedBarva, string> = {
  klid: 'V klidu',
  posloucha: 'Poslouchá',
  premysli: 'Přemýšlí',
  mluvi: 'Mluví',
  chyba: 'Chyba',
  offline: 'Odpojený',
};

export const PROCEDURA_POPIS: Record<Procedura, string> = {
  odber: 'Odběr krve',
  ekg: 'EKG',
  uzv: 'Ultrazvuk',
  jine: 'Jiné vyšetření',
  '': 'Bez vyšetření',
};

/** Název proměnné v .env s heslem k Wi-Fi profilu: "Dětské odd." -> "WIFI_PASS_DETSKE_ODD" */
export function wifiPassEnvKey(nazevProfilu: string): string {
  const slug = nazevProfilu
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `WIFI_PASS_${slug || 'PROFIL'}`;
}

/** "sk-ant-api03-…xyzgAA" -> "sk-ant-…gAA". Krátké hodnoty se nezobrazí vůbec. */
export function maskSecret(value: string): string {
  if (!value) return '';
  if (value.length < 12) return '•••••';
  return `${value.slice(0, 7)}…${value.slice(-3)}`;
}

/** Další volné id: hugo-01, hugo-02 … */
export function nextDeviceId(existing: string[]): string {
  let n = 1;
  const set = new Set(existing);
  while (set.has(`hugo-${String(n).padStart(2, '0')}`)) n++;
  return `hugo-${String(n).padStart(2, '0')}`;
}
