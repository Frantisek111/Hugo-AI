/**
 * KONTRAKT: účty (Správce / Sestra), přihlášení na sdíleném počítači, zámek obrazovky, záznam činností.
 * Vlastník: orchestrátor. Nahrazuje relace „sestra/technik“ s PINy z .env (STAFF_PIN/TECH_PIN se už nepoužívají).
 *
 * ÚLOŽIŠTĚ (vše v data/, gitignore):
 *   data/uzivatele.json   – Uzivatel[] vč. heslo_hash (bcrypt, cost 12) a pin_hash; nikdy se neposílá klientovi
 *   data/audit.jsonl      – ZaznamCinnosti po řádcích (jen append)
 *
 * RELACE: httpOnly cookie `hugo_relace` (SameSite=Strict, Path=/, bez Max-Age = do zavření prohlížeče + serverový limit 12 h).
 *   Server drží mapu token → { uzivatelId, posledniAktivita, zamceno }. Hlavička X-Hugo-Relace se ruší.
 *   ZÁMEK: když od poslední aktivity uběhlo 15 min, relace je zamčená. Aktivitu hlásí klient (POST /api/ucet/aktivita,
 *   max 1× za minutu při pohybu myši/klávesnici/dotyku) a každé API volání kromě /api/udalosti a /api/ucet/aktivita.
 *   Zamčená relace: REST s daty vrací 423 { chyba:'Obrazovka je zamčená.' }; SSE posílá dál, ale snapshot je „zamčený“
 *   (viz Snapshot.zamceno) – žádná jména dětí ani citace, jen přivolání: medvídek, místnost, úroveň, čas, kdo jde.
 *   DEAKTIVACE uživatele okamžitě smaže všechny jeho relace a zavře jeho SSE spojení.
 *
 * OPRÁVNĚNÍ (vždy na serveru):
 *   bez relace: jen GET /api/ucet/stav, POST /api/ucet/prvni-spravce (jen když nejsou uživatelé), POST /api/ucet/prihlasit
 *   sestra: data jen zařízení, jejichž `oddeleni` je v jejích odděleních (snapshot, SSE, REST); upozornění svých oddělení
 *           + všechna eskalovaná přivolání; vydat/vrátit/najít/hlasitost/zacit/ukoncit; Jdu tam/Vyřešeno; Dnes/Rozhovory/Historie svých oddělení
 *   spravce: vše – všechna oddělení, párování, OTA, restart, model AI a technická pole, nastavení, oddělení, uživatelé, záznam činností
 *   Jiné → 403 { chyba:'Na tuto akci nemáte oprávnění.' }. WebSocket medvídků /ws/zarizeni se NEMĚNÍ (token medvídka).
 *
 * API:
 *   GET    /api/ucet/stav                       -> UcetStav                (vždy 200)
 *   POST   /api/ucet/prvni-spravce              body PrvniSpravce -> UcetStav  (jen když 0 uživatelů, jinak 409); rovnou přihlásí
 *   POST   /api/ucet/prihlasit                  body { osobni_cislo, heslo } -> UcetStav
 *                                               5 špatných pokusů na osobní číslo → 5 min 429 { chyba:'Příliš mnoho pokusů. Zkuste to za 5 minut.' }
 *   POST   /api/ucet/odemknout                  body { pin?: string, heslo?: string } -> UcetStav  (PIN nebo heslo PŘIHLÁŠENÉHO; stejný limit pokusů)
 *   POST   /api/ucet/aktivita                   -> 204
 *   POST   /api/ucet/zamknout                   -> UcetStav  (zamkne relaci hned, menu „Zamknout obrazovku“; audit 'zamceni')
 *   POST   /api/ucet/odhlasit                   -> 204
 *   POST   /api/ucet/zmenit-heslo               body { stare, nove } -> UcetStav   (nove min. 8 znaků; po dočasném heslu povinné)
 *   POST   /api/ucet/pin                        body { pin: string | null, heslo } -> UcetStav (4 číslice; null = zrušit)
 *   GET    /api/uzivatele                       -> UzivatelVerejny[]        (spravce)
 *   POST   /api/uzivatele                       body NovyUzivatel -> { uzivatel: UzivatelVerejny, docasne_heslo: string }  (spravce)
 *   PUT    /api/uzivatele/:id                   body UpravaUzivatele -> UzivatelVerejny   (spravce)
 *   POST   /api/uzivatele/:id/reset-hesla       -> { docasne_heslo: string }              (spravce)
 *   POST   /api/uzivatele/:id/deaktivovat       -> UzivatelVerejny                        (spravce; nesmí odstranit posledního aktivního správce)
 *   POST   /api/uzivatele/:id/aktivovat         -> UzivatelVerejny                        (spravce)
 *   S X-Hugo-Pohled nebo X-Hugo-Ucet vrací správa místo UzivatelVerejny typ SpravovanyUcet,
 *   při vytvoření a resetu UcetSHeslem. Změny existujícího účtu vyžadují jeho X-Hugo-Ucet
 *   ze seznamu. Chybějící nebo stará revize účtu vrací 409 bez X-Hugo-Obnovit-Ucet.
 *   GET    /api/zaznam-cinnosti -> ZaznamCinnosti[] | text/csv (spravce, volitelné od, do, uzivatel a format)
 *          CSV vyžaduje X-Hugo-Pohled a záznam exportu. Prázdné filtry vynechte.
 *   POST   /api/upozorneni/:id/jdu              -> Upozorneni    (sestra svého oddělení nebo kdokoli u eskalovaného; jen volat:true)
 *                                               Zamčená relace: klient nejdřív odemkne (PIN/heslo), pak /jdu – „Jdu tam“ musí mít jméno.
 *   POST   /api/upozorneni/:id/vyreseno         body { revize: string, poznamka?: string } -> Upozorneni
 *   Revize je revize_vyreseni z odemčeného upozornění. Chybějící či neplatná vrací 400, změna 409.
 *   Přivolání se nejprve přebírá. Poznámku bez přivolání lze označit za přečtenou rovnou.
 *   U již převzatého přivolání vrací /jdu i starší /prevzit 409. U vyřešeného vrátí všechny tři akce 409 bez nového zápisu.
 *   Přihlášená stránka přikládá X-Hugo-Pohled. Při změně účtu nebo oprávnění vrátí server 409
 *   s X-Hugo-Obnovit-Ucet: 1. Stránka skryje data a znovu načte /api/ucet/stav bez této hlavičky.
 *   Dočasné heslo: 12 znaků bez zaměnitelných (0/O, 1/l/I), zobrazí se jen v odpovědi, nikde se neloguje.
 *   Pokud musi_zmenit_heslo: všechna API kromě /api/ucet/* vrací 403 { chyba:'Nejdřív si změňte heslo.' }.
 */
import { z } from 'zod';

export const ROLE = ['spravce', 'sestra'] as const;
export const RoleUctu = z.enum(ROLE);
export type RoleUctu = z.infer<typeof RoleUctu>;
export const ROLE_POPIS: Record<RoleUctu, string> = { spravce: 'Správce', sestra: 'Sestra' };

/** Co server o uživateli smí poslat prohlížeči (nikdy hash hesla ani PINu). */
const VerejnyUcet = z.object({
  id: z.string().min(1),
  jmeno: z.string(),
  osobni_cislo: z.string().min(1),
  role: RoleUctu,
  /** U sestry aspoň jedno oddělení, u správce prázdné pole znamená všechna. */
  oddeleni: z.array(z.string()),
  aktivni: z.boolean(),
  ma_pin: z.boolean(),
  musi_zmenit_heslo: z.boolean(),
  vytvoreno: z.string(),
  posledni_prihlaseni: z.string().nullable(),
});
export type UzivatelVerejny = z.infer<typeof VerejnyUcet>;

/** Pouze pro správu účtů. Revize vybraného záznamu je nezávislá na přihlášení správce. */
export const SpravovanyUcet = VerejnyUcet.extend({ revize_uctu: z.string().uuid() }).strict();
export type SpravovanyUcet = z.infer<typeof SpravovanyUcet>;

export const UcetSHeslem = z.object({
  uzivatel: SpravovanyUcet,
  docasne_heslo: z.string().regex(/^[A-Za-z0-9]{12}$/),
}).strict();
export type UcetSHeslem = z.infer<typeof UcetSHeslem>;

/** Neúplná odpověď nesmí otevřít ani úvodního průvodce, ani přístup bez zámku. */
export const UcetStav = z.object({
  prvniSpusteni: z.boolean(),
  uzivatel: VerejnyUcet.nullable(),
  /** Veřejné označení aktuálního pohledu. Nepřihlašuje uživatele a nenahrazuje cookie. */
  revize_pohledu: z.string().uuid().optional(),
  zamceno: z.boolean(),
}).refine((s) => s.uzivatel ? !!s.revize_pohledu && !s.prvniSpusteni && s.uzivatel.aktivni : !s.zamceno && !s.revize_pohledu);
export type UcetStav = z.infer<typeof UcetStav>;

const jmeno = z.string().trim().min(2, 'Zadejte jméno a příjmení').max(80, 'Jméno může mít nejvýše 80 znaků.');
/** Starší účty mohou mít jiný tvar čísla. Při přihlášení kontrolujeme celou hodnotu po oříznutí mezer. */
export const MAX_DELKA_PRIHLASOVACIHO_CISLA = 60;
export const PrihlasovaciCislo = z.string().trim()
  .min(1, 'Zadejte osobní číslo.')
  .max(MAX_DELKA_PRIHLASOVACIHO_CISLA, `Osobní číslo může mít nejvýše ${MAX_DELKA_PRIHLASOVACIHO_CISLA} znaků.`);

/** Stejná mez jako v server/ucty/hesla.ts. Délka řetězce nestačí ani pro běžnou češtinu. */
const MAX_BAJTU_HESLA = 72;
export const DLOUHE_HESLO = `Heslo je příliš dlouhé. Limit je ${MAX_BAJTU_HESLA} bajtů. Písmeno „ř“ zabere dva.`;
export const CHYBNY_PIN = 'Zadejte čtyřmístný PIN.';
export function prilisDlouheHeslo(hodnota: string): boolean {
  return hodnota.length > MAX_BAJTU_HESLA || new TextEncoder().encode(hodnota).byteLength > MAX_BAJTU_HESLA;
}

/** Mezery jsou součástí hesla. Minimální délku pro nové heslo nevyžadujeme u stávajícího. */
const vejdeSe = (v: string) => !prilisDlouheHeslo(v);
export const PrihlasovaciHeslo = z.string().min(1, 'Zadejte heslo.').refine(vejdeSe, DLOUHE_HESLO);
export const Heslo = z.string().min(8, 'Heslo musí mít aspoň 8 znaků').refine(vejdeSe, DLOUHE_HESLO);
export const Pin = z.string().regex(/^\d{4}$/, CHYBNY_PIN);

/** Pravidla pro založení nového účtu včetně prvního správce. */
export const OsobniCislo = z.string().trim().regex(/^[A-Za-z0-9._-]{2,30}$/, 'Osobní číslo: 2–30 znaků, písmena, číslice, tečka, pomlčka');

export const PrvniSpravce = z.object({ jmeno, osobni_cislo: OsobniCislo, heslo: Heslo, heslo2: z.string() })
  .refine((v) => v.heslo === v.heslo2, { path: ['heslo2'], message: 'Hesla se neshodují' });
export type PrvniSpravce = z.infer<typeof PrvniSpravce>;

export const NovyUzivatel = z.object({
  jmeno,
  osobni_cislo: OsobniCislo,
  role: RoleUctu.default('sestra'),
  oddeleni: z.array(z.string().min(1, 'Vyberte oddělení.')).default([]),
  pin: Pin.optional(),
}).refine((v) => v.role === 'spravce' || v.oddeleni.length > 0, { path: ['oddeleni'], message: 'Sestra musí mít aspoň jedno oddělení' });
export type NovyUzivatel = z.infer<typeof NovyUzivatel>;

export const UpravaUzivatele = z.object({
  jmeno: jmeno.optional(),
  role: RoleUctu.optional(),
  oddeleni: z.array(z.string().min(1, 'Vyberte oddělení.')).optional(),
});
export type UpravaUzivatele = z.infer<typeof UpravaUzivatele>;

/* ---------------------------------------------------------- záznam činností */

export const AKCE = [
  'prihlaseni', 'prihlaseni_neuspesne', 'odhlaseni', 'zamceni', 'odemceni',
  'vydat', 'vratit',
  'jdu_tam', 'vyreseno',
  'uzivatel_vytvoren', 'uzivatel_upraven', 'heslo_reset', 'heslo_zmeneno', 'pin_zmenen', 'uzivatel_deaktivovan', 'uzivatel_aktivovan',
  'nastaveni_zmeneno', 'parovani', 'odparovani', 'ota', 'zobrazeni_prepisu',
  /* FÁZE 5 */
  'faze', 'souhrn_vyzadan', 'zprava_diteti', 'jazyk', 'export_vysledku', 'export_zaznamu',
  /* FÁZE 7 */
  'iris_test', 'iris_seed', 'iris_hledani', 'iris_historie', 'iris_profil', 'fhir_znovu', 'profil_odeslan',
  /* FÁZE 10 */
  'hlas_zmenen', 'hlas_zkouska', 'lekce_schvaleny', 'lekce_upraveny',
  /* Hugo domů */
  'rodic_ucet', 'zapujcka',
] as const;
export type AkceCinnosti = (typeof AKCE)[number];

export const LIMIT_ZAZNAMU = 5000;

/** Z historického řádku i z odpovědi Centra čteme jen známá pole. */
export const ZaznamCinnosti = z.object({
  cas: z.string().datetime({ offset: true }).refine((s) => Number.isFinite(Date.parse(s))),
  /** id + jméno v okamžiku akce (jméno se uloží, aby historie přežila přejmenování) */
  uzivatel: z.object({ id: z.string(), jmeno: z.string() }).nullable(),
  akce: z.enum(AKCE),
  /** Česky, bez údajů dítěte, například „Medvídek Bruno vydán dítěti“ nebo „Převzato za 18 s“. */
  popis: z.string(),
  zarizeni: z.string().optional(),
  /** u přivolání: sekundy od vzniku do „Jdu tam“ / do „Vyřešeno“ */
  reakce_s: z.number().finite().nonnegative().optional(),
});
export type ZaznamCinnosti = z.infer<typeof ZaznamCinnosti>;
