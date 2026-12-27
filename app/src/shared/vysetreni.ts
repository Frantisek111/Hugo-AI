/**
 * Návštěvy, hodnocení strachu před vyšetřením a po něm, předání pro sestru a výsledky.
 * Sdílené zprávy medvídka, kroky a jazyky jsou v shared/protokol.ts.
 *
 * Návštěvu lze naplánovat předem bez medvídka nebo založit při vydání. Při vrácení končí.
 * Kniha v data/navstevy.jsonl po uplynutí nastavené doby od konce při údržbě odstraní
 * jméno, věk, souhrn, propojení na pacienta v nemocnici, umístění, plánovaný termín a volný text z plánu.
 * Hodnocení, časy kroků, vyšetření, oddělení a jazyk zůstávají pro Výsledky.
 * Smazáním zařízení se jeho návštěvy nesmažou.
 *
 * Server zpracuje zprávy medvídka:
 *   faze    → aktivní návštěva: faze_aktualni, a do casova_osa přidá { krok, cas } (jen když se krok změnil)
 *   strach  → strach.pred / strach.po (poslední hodnota vyhrává), behem se připisuje
 *   souhrn  → souhrn { text, cas }; strach_pred/strach_po ze souhrnu doplní chybějící hodnoty
 *   stav    → spojeni.faze/jazyk/dychani/strach_pred/strach_po (SpojeniZarizeni níže)
 *   replika → beze změny ukládání; preklad / preklad_dite se uloží k replice (UlozenaUdalost)
 * Bez aktivní návštěvy (medvídek nevydaný) se faze/strach/souhrn uloží do návštěvy „bez vydání“ (dite_jmeno '').
 *
 * API vyžaduje cookie přihlášeného uživatele. Sestra vidí jen povolená oddělení.
 * V provozu patří do těla pokynů faze, souhrn, rict a jazyk také navsteva (UUID nebo výslovné null).
 *   POST /api/zarizeni/:id/faze      body { faze: Krok }              -> PrikazVysledek   (audit 'faze')
 *   POST /api/zarizeni/:id/souhrn                                     -> PrikazVysledek   (audit 'souhrn_vyzadan')
 *   POST /api/zarizeni/:id/rict      body { text (≤500), hlas: 'sestra'|'hugo' } -> PrikazVysledek (audit 'zprava_diteti', BEZ textu)
 *   POST /api/zarizeni/:id/jazyk     body { jazyk: Jazyk }            -> Device (uloží device.jazyk + config push; audit 'jazyk')
 *   POST /api/zarizeni/:id/vydat     body VydatRequest + jazyk?: Jazyk (výchozí 'cs') → založí Navsteva
 *   GET  /api/navstevy?stav=ceka|probiha|hotovo|uzavreno            -> Navsteva[] (nejnovější první, další filtry od, do, oddeleni, vysetreni a zarizeni)
 *   GET  /api/vysledky?obdobi=den|tyden|mesic|vse&oddeleni=&vysetreni= -> Vysledky
 *   GET  /api/vysledky?…&format=csv  -> text/csv (UTF-8 BOM, středník; řádek na návštěvu; ochrana proti vzorcům)
 *        CSV vyžaduje X-Hugo-Pohled z aktuálního účtu a úspěšný zápis export_vysledku do záznamu činností.
 * SSE „snapshot“ nese v navstevy pouze aktivní návštěvy podle oddělení, na zámku prázdný objekt.
 */
import { z } from 'zod';
import { JAZYKY, type Jazyk, type Krok } from './protokol.js';
import { Procedura } from './schema.js';

export interface KrokCas { krok: Krok; cas: string }

export interface Navsteva {
  id: string;
  zarizeni: string;
  nazev_zarizeni: string;
  oddeleni: string;
  umisteni: string;
  /** odber | ekg | uzv | jine. Prázdná hodnota znamená bez vyšetření a do Výsledků nepatří. */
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

const Skore = z.number().int().min(0).max(5).nullable();
const Radek = z.object({
  // Starší návštěvy mohou mít krátká textová ID místo UUID.
  navsteva: z.string().min(1).refine((id) => id === id.trim() && !/[\x00-\x1f\x7f]/.test(id)),
  popisek: z.string().refine((s) => !!s.trim()),
  vysetreni: Procedura.exclude(['']),
  oddeleni: z.string(),
  jazyk: z.enum(JAZYKY),
  cas: z.string().max(40).datetime({ offset: true, local: true }).refine((s) => Number.isFinite(Date.parse(s))),
  pred: Skore, po: Skore, souhrn: z.string().nullable(),
}).strict();

/** Selhání jediného řádku zneplatní i souhrn. Žádné tiché vynechání při zobrazení nebo exportu. */
export function platneRadkyVysledku(radky: unknown): radky is VysledkyRadek[] {
  if (!Array.isArray(radky)) return false;
  const ids = new Set<string>();
  for (const radek of radky) {
    if (!Radek.safeParse(radek).success || ids.has(radek.navsteva)) return false;
    ids.add(radek.navsteva);
  }
  return true;
}

const na1 = (x: number) => Math.round(x * 10) / 10;

/** Nula je měření. Do obou průměrů patří pouze návštěvy s oběma odpověďmi. */
export function souhrnVysledku(radky: readonly VysledkyRadek[]): Omit<Vysledky, 'obdobi' | 'radky'> {
  let pocet = 0, predCelkem = 0, poCelkem = 0;
  for (const { pred, po } of radky) {
    if (pred === null || po === null) continue;
    pocet++;
    predCelkem += pred;
    poCelkem += po;
  }
  const pocty = { pocet_vysetreni: radky.length, pocet_s_merenim: pocet };
  if (!pocet) return { ...pocty, prumer_pred: null, prumer_po: null, snizeni_body: null, snizeni_procent: null };
  const pred = predCelkem / pocet, po = poCelkem / pocet;
  return {
    ...pocty, prumer_pred: na1(pred), prumer_po: na1(po),
    // Rozdíl odpovídá zobrazeným číslům. Procenta vycházejí z nezaokrouhlených průměrů.
    snizeni_body: na1(na1(pred) - na1(po)),
    snizeni_procent: pred === 0 ? null : Math.round(((pred - po) / pred) * 100),
  };
}
