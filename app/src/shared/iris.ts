/**
 * InterSystems IRIS for Health (FHIR R4). Bez propojení může personál pracovat ručně.
 * Nemocniční připojení slouží ke čtení. Fronta průběžných zápisů, SQL, vektorová paměť a naplnění
 * smyšlených údajů běží jen v místní ukázce. Její fronta a mapa klíčů mají oddělenou složku iris-ukazka.
 * Přístupové údaje zůstanou na serveru. Požadavky vyžadují odemčenou relaci a oprávnění k oddělení.
 *   GET  /api/iris/stav                         -> IrisStav            (správce)
 *   POST /api/iris/test                         -> IrisTest            (správce, audit 'iris_test')
 *   POST /api/iris/seed                         -> { pacientu, souhrnu } (správce, audit 'iris_seed')
 *   POST /api/iris/operace/:id/znovu            -> FhirOperace         (správce, audit 'fhir_znovu')
 *   POST /api/iris/pacienti                     -> NabidkaPacientu     (prázdný dotaz ověřuje dostupnost bez seznamu jmen)
 *   POST /api/iris/historie body { patient, navsteva } nebo { patient, fhir_vyber } -> NavstevaFhir[]
 *   POST /api/iris/profil  body ProfilRequest   -> ProfilHugo          (návrh; nic se medvídkovi neposílá)
 *   POST /api/zarizeni/:id/kontext body { text ≤ 2500 } -> PrikazVysledek (config kontext; audit 'profil_odeslan', BEZ textu)
 *   POST /api/zarizeni/:id/vydat  + fhir_patient?, kontext? (≤ 2500; sestra ho schválila v UI)
 *   GET  /api/iris/ucinek                       -> UcinekHuga          (strach před/po podle vyšetření z FHIR Observation)
 * SSE snapshot: navstevy[id].fhir_patient, navstevy[id].fhir_stav (zamčeno: bez fhir_patient).
 */

export const HUGO_CS = 'https://hugo.hackjakbrno.cz/fhir/CodeSystem/hugo';
export const KONTEXT_MAX = 2500;
export const PROFIL_MAX = 1200;

export type FhirStav = 'vypnuto' | 'ceka' | 'synchronizovano' | 'chyba';

export interface FhirOperace {
  id: string;
  cas: string;
  /** POST | PUT */
  metoda: string;
  /** Encounter, Observation, … */
  typ: string;
  /** náš klíč (např. navsteva:<id>, strach:<id>:pred) */
  klic: string;
  fhir_id?: string;
  stav: 'ceka' | 'ok' | 'chyba';
  pokusy: number;
  http?: number;
  chyba?: string;
}

export interface IrisStav {
  /** Naplnění ukázkových dat je povolené jen ve výslovně zapnutém zkušebním režimu. */
  demo?: boolean;
  rezim: 'vypnuto' | 'cteni' | 'ukazka';
  oddeleni?: string;
  zapnuto: boolean;
  fhir_url: string;
  fhir: { ok: boolean; chyba?: string; overeno?: string; ms?: number };
  sql: { ok: boolean; chyba?: string };
  vektory: { ok: boolean; model: string; dimenze: number; zaznamu?: number; chyba?: string };
  fronta: { cekajici: number; chybne: number };
  /** posledních 20 operací, nejnovější první */
  operace: FhirOperace[];
}

export interface IrisTest {
  fhir: { ok: boolean; zprava: string; ms?: number };
  sql?: { ok: boolean; zprava: string; ms?: number };
}

export interface PacientFhir {
  id: string;
  /** Jednorázová volba v nabídce pro aktuální odemčení. Samotný záznam FHIR ji nemá. */
  fhir_vyber?: string;
  /** Oddělení napojené na tento nemocniční systém. V místní ukázce nemusí být omezené. */
  oddeleni?: string;
  jmeno: string;
  /** roky */
  vek: number | null;
  narozeni: string | null;
  /** cs | uk | … */
  jazyk: string;
  /** dnešní vyšetření (ServiceRequest/Appointment), je-li */
  vysetreni_dnes?: 'odber' | 'ekg' | 'uzv' | 'jine' | '';
  doprovod?: string;
  /** má předchozí návštěvy s medvídkem */
  vracejici: boolean;
}

/** Jméno a datum narození zůstávají jen v těle požadavku. Datum se neukládá s návštěvou. */
export interface HledaniPacientu {
  hledat: string;
  narozeni?: string;
  oddeleni?: string;
}

export interface NabidkaPacientu {
  zapnuto: boolean;
  pacienti: PacientFhir[];
  /** Neúplný seznam se nenabízí k výběru. */
  dalsi: boolean;
  /** Několik záznamů se stejným jménem a datem narození není možné bezpečně odlišit. */
  nejednoznacne: boolean;
}

export interface NavstevaFhir {
  encounter: string;
  datum: string;
  vysetreni: string;
  strach_pred: number | null;
  strach_po: number | null;
  souhrn: string | null;
}

export interface ProfilRequest {
  patient: string;
  /** Právě jedna možnost. Nový výběr dítěte nebo konkrétní otevřená návštěva. */
  fhir_vyber?: string;
  navsteva?: string;
  /** medvídek, kterému se profil chystá (kvůli vyšetření v jeho nastavení) */
  zarizeni?: string;
  vysetreni?: string;
}

export interface ZdrojProfilu {
  /** Patient | ServiceRequest | RelatedPerson | DocumentReference | Observation | vektor */
  typ: string;
  popis: string;
  id?: string;
  /** u vektorového hledání: podobnost 0–1 */
  skore?: number;
}

export interface ProfilHugo {
  /** ≤ PROFIL_MAX znaků, česky, pokyny pro Huga, BEZ diagnóz, léků a výsledků */
  text: string;
  zdroje: ZdrojProfilu[];
  vytvoreno: string;
  /** claude = sestaveno modelem, sablona = bez klíče / bez sítě */
  zpusob: 'claude' | 'sablona';
}

export interface UcinekHuga {
  zdroj: 'fhir' | 'sql';
  deti: number;
  vyresene_prosby: number;
  podle_vysetreni: { vysetreni: string; pocet: number; prumer_pred: number | null; prumer_po: number | null }[];
}
