/**
 * FÁZE 5 – KONTRAKT: režim vyšetření, strach před/po, předání pro sestru, jazyk dítěte, výsledky, prezentace.
 * Vlastník: orchestrátor. Drát: shared/protokol.ts (MsgFaze, MsgStrach, MsgSouhrn, KROKY_VYSETRENI, JAZYKY).
 *
 * NÁVŠTĚVA = jedno dítě u jednoho medvídka: vzniká při „Vydat dítěti“, končí „Vrátit“.
 *   Úložiště data/navstevy.jsonl (append; stav se skládá přehráním), gitignore.
 *   SOUKROMÍ: jméno, věk a text souhrnu se po retenci (nastaveni.upozorneni.retence_hodin, výchozí 24 h od konce)
 *   ANONYMIZUJÍ (dite_jmeno '', dite_vek '', souhrn null, anonymizovano true). Čísla (strach, časy kroků,
 *   vyšetření, oddělení, jazyk) zůstávají pro Výsledky navždy. Smazání zařízení návštěvy nesmaže.
 *
 * Server zpracuje zprávy medvídka:
 *   faze    → aktivní návštěva: faze_aktualni, a do casova_osa přidá { krok, cas } (jen když se krok změnil)
 *   strach  → strach.pred / strach.po (poslední hodnota vyhrává), behem se připisuje
 *   souhrn  → souhrn { text, cas }; strach_pred/strach_po ze souhrnu doplní chybějící hodnoty
 *   stav    → spojeni.faze/jazyk/dychani/strach_pred/strach_po (SpojeniZarizeni níže)
 *   replika → beze změny ukládání; preklad / preklad_dite se uloží k replice (UlozenaUdalost)
 * Bez aktivní návštěvy (medvídek nevydaný) se faze/strach/souhrn uloží do návštěvy „bez vydání“ (dite_jmeno '').
 *
 * API (cookie relace; sestra jen svá oddělení, jinak 403; vše do Záznamu činností):
 *   POST /api/zarizeni/:id/faze      body { faze: Krok }              -> PrikazVysledek   (audit 'faze')
 *   POST /api/zarizeni/:id/souhrn                                     -> PrikazVysledek   (audit 'souhrn_vyzadan')
 *   POST /api/zarizeni/:id/rict      body { text (≤500), hlas: 'sestra'|'hugo' } -> PrikazVysledek (audit 'zprava_diteti', BEZ textu)
 *   POST /api/zarizeni/:id/jazyk     body { jazyk: Jazyk }            -> Device (uloží device.jazyk + config push; audit 'jazyk')
 *   POST /api/zarizeni/:id/vydat     body VydatRequest + jazyk?: Jazyk (výchozí 'cs') → založí Navsteva
 *   GET  /api/navstevy?od=&do=&oddeleni=&vysetreni=&zarizeni=       -> Navsteva[] (nejnovější první)
 *   GET  /api/vysledky?obdobi=den|tyden|mesic|vse&oddeleni=&vysetreni= -> Vysledky
 *   GET  /api/vysledky?…&format=csv  -> text/csv (UTF-8 BOM, středník; řádek na návštěvu; ochrana proti vzorcům)
 * SSE „snapshot“ navíc: navstevy: Record<zarizeniId, Navsteva> (jen AKTIVNÍ návštěvy, filtrováno podle oddělení;
 *   zamčená relace: bez dite_jmeno/dite_vek/souhrn).
 */
import type { Jazyk, Krok } from './protokol';

export interface KrokCas { krok: Krok; cas: string }

export interface Navsteva {
  id: string;
  zarizeni: string;
  nazev_zarizeni: string;
  oddeleni: string;
  umisteni: string;
  /** odber | ekg | uzv | jine ('' = odber) */
  vysetreni: string;
  jazyk: Jazyk;
  dite_jmeno: string;
  dite_vek: string;
  zacatek: string;
  /** „Vrátit“, nebo null = probíhá */
  konec: string | null;
  /** První dokončení vyšetření bez ohledu na pozdější příchod souhrnu či vrácení medvídka. */
  dokonceno?: string;
  faze_aktualni: Krok | null;
  /** časová osa kroků: „Vpich 10:42:15, Hotovo 10:43:02“ */
  casova_osa: KrokCas[];
  strach: { pred: number | null; po: number | null; behem: { hodnota: number; cas: string }[] };
  /** předání pro sestru (3 řádky) */
  /** FÁZE 6: souhrn může přijít i během rozhovoru (hned po strachu „po“); nový nahradí starý a aktualizovano = true
   *  (UI: „aktualizováno HH:MM“ podle cas) */
  souhrn: { text: string; cas: string; aktualizovano?: boolean } | null;
  anonymizovano: boolean;
  /** FÁZE 9 (shared/rodic.ts): stav návštěvy, plánovaný čas, příprava a statečný plán, pozvánka rodiče (bez kódu) */
  stav?: import('./rodic').StavNavstevy;
  planovano?: string | null;
  priprava?: import('./rodic').PripravaKrok[];
  plan?: import('./rodic').PlanDitete | null;
  rodic?: { pozvan: boolean; pripojen: boolean; vyprsi: string | null; revize?: string };
  /** FÁZE 7: propojené dítě v IRIS (FHIR Patient id) a stav zápisu do FHIR */
  fhir_patient?: string;
  fhir_stav?: import('./iris').FhirStav;
  /** poslední věta Huga (pro řádek „co Hugo právě dělá“ bez čtení přepisu); preklad = česky, když dítě nemluví česky.
   *  Jen v paměti/snapshotu aktivní návštěvy, neukládá se do navstevy.jsonl; zamčená relace ho nedostane. */
  posledni_hugo?: { text: string; preklad?: string; cas: string } | null;
}

export interface VysledkyRadek {
  navsteva: string;
  /** „Ema, 6 let“ nebo po anonymizaci „Dítě 28.11. 10:42“ */
  popisek: string;
  vysetreni: string;
  oddeleni: string;
  jazyk: Jazyk;
  cas: string;
  pred: number | null;
  po: number | null;
  souhrn: string | null;
}

export interface Vysledky {
  obdobi: 'den' | 'tyden' | 'mesic' | 'vse';
  /** návštěvy s medvídkem v období (i bez změřeného strachu) */
  pocet_vysetreni: number;
  /** jen návštěvy, kde je známé „před“ i „po“ */
  pocet_s_merenim: number;
  prumer_pred: number | null;
  prumer_po: number | null;
  /** prumer_pred − prumer_po */
  snizeni_body: number | null;
  /** (pred − po) / pred × 100, zaokrouhleno; null když pred = 0 nebo chybí data */
  snizeni_procent: number | null;
  radky: VysledkyRadek[];
}
