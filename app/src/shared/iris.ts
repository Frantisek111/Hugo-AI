/**
 * FÁZE 7 – KONTRAKT: InterSystems IRIS for Health (FHIR R4 + Vector Search) a „Profil pro HUGO“.
 * Vlastník: orchestrátor. Aplikace MUSÍ fungovat i bez IRIS (IRIS_ENABLED=0 nebo nedostupné): jen nepersonalizuje
 * a fronta FHIR čeká (nic se neztratí).
 *
 * Konfigurace (.env, nikdy do prohlížeče ani do logu): IRIS_ENABLED (1/0), IRIS_FHIR_URL (např. http://localhost:52773/fhir/r4),
 *   IRIS_USER, IRIS_PASS, IRIS_SQL_HOST, IRIS_SQL_PORT (1972), IRIS_NAMESPACE.
 *
 * ZÁPIS DO FHIR (server/iris/fhirSync): perzistentní fronta data/fhir-fronta.jsonl, opakování s backoffem, mapa
 *   naše id ↔ FHIR id v data/fhir-mapa.json (aktualizace = PUT, žádné duplikáty). CodeSystem HUGO_CS.
 *   vydat → Encounter in-progress (subject = Patient, je-li dítě propojené), vrátit → PUT finished + period.end
 *   strach pred/po → Observation survey, kód fear-before/fear-after, valueInteger
 *   upozorneni s prosbou → Communication (kategorie prosba-ditete, payload vzkaz, note citace)
 *   upozorneni volat dulezite/nalehave → Flag active; jdu/vyreseno → PUT inactive
 *   souhrn → DocumentReference „Předávací souhrn HUGO“ (base64), další souhrn téže návštěvy → PUT
 *   medvídek → Device (jeden na medvídka)
 *   Celý přepis rozhovoru do FHIR NIKDY.
 *
 * VEKTORY (server/iris/vektory + sidecar app/sidecar/iris_sql.py s oficiálním ovladačem intersystems-irispython):
 *   tabulka HUGO.Pamet (PatientRef, EncounterRef, Vysetreni, Druh souhrn|co_pomohlo|poznamka_personalu, Text, Vytvoreno,
 *   Embedding VECTOR(DOUBLE, 384)); embeddingy paraphrase-multilingual-MiniLM-L12-v2 (cs + uk), nebo IRIS EMBEDDING().
 *
 * API (cookie relace; správce = Integrace; sestra jen svá oddělení; vše do Záznamu činností):
 *   GET  /api/iris/stav                         -> IrisStav            (správce)
 *   POST /api/iris/test                         -> IrisTest            (správce, audit 'iris_test')
 *   POST /api/iris/seed                         -> { pacientu, souhrnu } (správce, audit 'iris_seed')
 *   POST /api/iris/operace/:id/znovu            -> FhirOperace         (správce, audit 'fhir_znovu')
 *   POST /api/iris/pacienti                     -> NabidkaPacientu     (prázdný dotaz ověřuje dostupnost bez seznamu jmen)
 *   POST /api/iris/historie                     -> NavstevaFhir[]      (předchozí návštěvy z FHIR)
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
  zapnuto: boolean;
  fhir_url: string;
  fhir: { ok: boolean; chyba?: string; overeno?: string };
  sql: { ok: boolean; chyba?: string };
  vektory: { ok: boolean; model: string; dimenze: number; zaznamu?: number; chyba?: string };
  fronta: { cekajici: number; chybne: number };
  /** posledních 20 operací, nejnovější první */
  operace: FhirOperace[];
}

export interface IrisTest {
  fhir: { ok: boolean; zprava: string; ms?: number };
  sql: { ok: boolean; zprava: string; ms?: number };
}

export interface PacientFhir {
  id: string;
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
