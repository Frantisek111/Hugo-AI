/** Krátký český návrh pro Huga. Před odesláním ho vždy kontroluje personál. */
import { HUGO_CS, PROFIL_MAX, type NavstevaFhir, type PacientFhir, type ProfilHugo, type ZdrojProfilu } from '../../shared/iris.js';
import { PROCEDURA_POPIS, type Procedura } from '../../shared/schema.js';
import { produkce } from '../podminky.js';
import { getSecret } from '../secrets.js';
import { StorageError } from '../storage/index.js';
import { FhirChyba, type FhirKlient, type Zdroj } from './fhir.js';
import type { Nalez, VektorovaPamet } from './vektory.js';

const JAZYK: Record<string, string> = { cs: 'česky', uk: 'ukrajinsky', en: 'anglicky', sk: 'slovensky' };
const MESIC = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];

type Kod = { coding?: { system?: string; code?: string }[]; text?: string };
export function kodHugo(k: unknown) {
  const coding = (k as Kod | undefined)?.coding;
  if (!Array.isArray(coding)) return;
  const vlastni = coding.filter((c) => c?.system === HUGO_CS);
  return vlastni.length === 1 && typeof vlastni[0].code === 'string' ? vlastni[0].code : undefined;
}
const textPrilohy = (d: Zdroj) => {
  const data = (d.content as { attachment?: { data?: string } }[] | undefined)?.[0]?.attachment?.data;
  return typeof data === 'string' ? Buffer.from(data, 'base64').toString('utf8') : '';
};

const praha = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function denVPraze(dnes: Date) {
  const casti = praha.formatToParts(dnes);
  const cast = (typ: 'year' | 'month' | 'day') => casti.find((c) => c.type === typ)!.value;
  return cast('year').padStart(4, '0') + '-' + cast('month') + '-' + cast('day');
}

/** Samotný Date přijme i některé neexistující dny a převede je do následujícího měsíce. */
function platnyDen(x: string): boolean {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const den = new Date(x + 'T00:00:00Z');
  return Number.isFinite(den.getTime()) && den.toISOString().slice(0, 10) === x;
}

export function vekZ(narozeni: string | undefined, dnes = new Date()): number | null {
  if (typeof narozeni !== 'string' || !platnyDen(narozeni) || !Number.isFinite(dnes.getTime())) return null;
  const den = denVPraze(dnes);
  if (narozeni > den) return null;
  // U narození 29. února se v nepřestupném roce věk zvýší 1. března.
  const predNarozeninami = den.slice(5) < narozeni.slice(5);
  return Number(den.slice(0, 4)) - Number(narozeni.slice(0, 4)) - Number(predNarozeninami);
}

/** Nejvyšší věk v seznamu „Vydat“ včetně dne před devatenáctými narozeninami. */
export const VEK_DITE_MAX = 18;

/** Předvýběr na serveru FHIR. Skutečnou způsobilost každého záznamu kontrolujeme i místně. */
export function filtrDeti(dnes = new Date()): string {
  const den = denVPraze(dnes);
  const rok = Number(den.slice(0, 4)) - (VEK_DITE_MAX + 1);
  const hranice = rok + den.slice(4);
  // Při dotazu 29. února nesmíme ztratit děti narozené 1. března.
  return 'gt' + (platnyDen(hranice) ? hranice : rok + '-02-28');
}

const objekt = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const CAS_SE_ZONOU = /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;

/** Obě meze FHIR Period platí včetně uvedeného dne. Přesný čas vyžaduje časové pásmo. */
function aktualniJmeno(period: unknown, dnes: Date): boolean {
  if (period === undefined) return true;
  if (!objekt(period) || (period.start === undefined && period.end === undefined)) return false;
  for (const mez of ['start', 'end'] as const) {
    const x = period[mez];
    if (x === undefined) continue;
    if (typeof x !== 'string') return false;
    if (/^(?!0000)\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(x) || platnyDen(x)) {
      const den = denVPraze(dnes).slice(0, x.length);
      if (mez === 'start' ? den < x : den > x) return false;
    } else {
      if (!platnyDen(x.slice(0, 10)) || !CAS_SE_ZONOU.test(x.slice(10))) return false;
      const cas = Date.parse(x);
      if (!Number.isFinite(cas) || (mez === 'start' ? dnes.getTime() < cas : dnes.getTime() > cas)) return false;
    }
  }
  return true;
}

function krestniJmeno(hodnota: unknown): string | undefined {
  if (typeof hodnota !== 'string') return;
  const jmeno = hodnota.normalize('NFC');
  if (jmeno.length > 40 || jmeno.toLocaleLowerCase('cs') === 'dítě') return;
  if (/^\p{L}[\p{L}\p{M}]*(?:['’‐‑-]\p{L}[\p{L}\p{M}]*)*$/u.test(jmeno)) return jmeno;
}

/** Nikdy neodvozovat křestní jméno z celého jména, příjmení ani pořadí různých platných záznamů. */
function jmenoPacienta(p: Zdroj, dnes: Date): string | undefined {
  if (!Array.isArray(p.name)) return;
  let jmeno: string | undefined;
  for (const n of p.name) {
    if (!objekt(n) || !Array.isArray(n.given) || !aktualniJmeno(n.period, dnes)) continue;
    if (n.use !== undefined && n.use !== 'usual' && n.use !== 'official') continue;
    const prvni = krestniJmeno(n.given[0]);
    if (!prvni) continue;
    if (jmeno && jmeno !== prvni) return;
    jmeno = prvni;
  }
  return jmeno;
}

export function lzeNabidnoutPacienta(p: Zdroj, dnes = new Date()): boolean {
  if (p?.resourceType !== 'Patient' || !idFhir(p.id)
    || (Object.hasOwn(p, 'active') && p.active !== true)
    || (Object.hasOwn(p, 'deceasedBoolean') && p.deceasedBoolean !== false)
    || Object.hasOwn(p, 'deceasedDateTime') || Object.hasOwn(p, 'deceased')) return false;
  const vek = vekZ(typeof p.birthDate === 'string' ? p.birthDate : undefined, dnes);
  return vek !== null && vek <= VEK_DITE_MAX && !!jmenoPacienta(p, dnes);
}

export function pacientZFhir(
  p: Zdroj, extra: { vysetreni?: string; doprovod?: string; vracejici?: boolean } = {}, dnes = new Date(),
): PacientFhir {
  const rec = Array.isArray(p.communication) ? p.communication : [];
  const vybrane = rec.length === 1 ? rec : rec.filter((r) => r?.preferred === true);
  const kody = vybrane.length === 1 ? vybrane[0]?.language?.coding : undefined;
  const kod: unknown = Array.isArray(kody) && kody.length === 1 ? kody[0]?.code : undefined;
  const jazyk = typeof kod === 'string' && /^[a-z]{2}(?:-[a-z0-9]{2,8})*$/i.test(kod) ? kod.slice(0, 2).toLowerCase() : '';
  const vek = vekZ(typeof p.birthDate === 'string' ? p.birthDate : undefined, dnes);
  const vysetreni = vysetreniHugo(extra.vysetreni);
  return {
    id: idFhir(p.id) ? p.id : '', jmeno: jmenoPacienta(p, dnes) ?? 'Dítě', vek,
    narozeni: vek !== null && typeof p.birthDate === 'string' ? p.birthDate : null,
    jazyk: Object.hasOwn(JAZYK, jazyk) ? jazyk : '', ...(vysetreni ? { vysetreni_dnes: vysetreni } : {}),
    ...(extra.doprovod && DOPROVOD.has(extra.doprovod) ? { doprovod: extra.doprovod } : {}), vracejici: extra.vracejici === true,
  };
}

/** rod dítěte pro správné tvary („bál se“ / „bála se“); null = neznámý → neutrální věty, nikdy lomítka */
export type Rod = 'm' | 'f' | null;

const MUZSKA_NA_A = new Set(['kuba', 'honza', 'jirka', 'pepa', 'vojta', 'ondra', 'míra', 'láďa', 'péťa', 'franta', 'tonda', 'jarda', 'luca', 'nikita', 'ilja', 'saša', 'nikola', 'míla']);
const NEJASNA = new Set(['saša', 'nikola', 'míla', 'andrea', 'nikita']);

/** rod z FHIR Patient.gender, jinak z českého křestního jména (spolehlivě), jinak null */
export function urcitRod(gender: unknown, jmeno: string): Rod {
  if (gender === 'male') return 'm';
  if (gender === 'female') return 'f';
  const j = jmeno.trim().toLowerCase().split(/\s+/)[0] ?? '';
  if (!j || NEJASNA.has(j)) return null;
  if (MUZSKA_NA_A.has(j)) return 'm';
  if (/(a|ie|e)$/.test(j) && !/é$/.test(j)) return 'f';
  if (/[bcčdďfghjklmnňprřsštťvzžy]$/.test(j) || /o$/.test(j)) return 'm';
  return null;
}

/** Na společném účtu IRIS může být i cizí záznam. Filtr dotazu sám vlastnictví nedokládá. */
const idFhir = (id: unknown): id is string => typeof id === 'string' && /^(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(id);
const reference = (r: unknown) => (r as { reference?: unknown } | undefined)?.reference;
const patri = (z: Zdroj, typ: string, patient: string) => z.resourceType === typ
  && reference(typ === 'RelatedPerson' ? z.patient : z.subject) === 'Patient/' + patient;
const stupen = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 5;

function overId(patient: string) {
  if (!idFhir(patient)) throw new StorageError(400, 'Neplatný identifikátor pacienta.');
}

function vysetreniHugo(kod: unknown): Procedura | undefined {
  return typeof kod === 'string' && Object.hasOwn(PROCEDURA_POPIS, kod) ? kod as Procedura : undefined;
}

const DOPROVOD = new Set(['maminka', 'tatínek', 'babička', 'dědeček', 'rodič', 'maminka a tatínek']);
function kdo(r: Zdroj) {
  const text = (r.relationship as { text?: string }[] | undefined)?.[0]?.text;
  return typeof text === 'string' && DOPROVOD.has(text) ? text : null;
}

export interface Podklady {
  pacient: PacientFhir;
  rod?: Rod;
  /** Výslovně označený ukázkový pacient mimo produkci. */
  demo?: boolean;
  nefungovalo?: string[];
  vysetreni: string;
  doprovod: string | null;
  poznamky: string[];
  navstevy: NavstevaFhir[];
  /** Starší podklady mohou mít vektorové nálezy. Do nového návrhu nikdy nepatří. */
  historie: Nalez[];
  podobne: Nalez[];
  podobneFraze?: string[];
  zdroje: ZdrojProfilu[];
}

/** Vyšetření lze nabídnout jen pro jednoznačně naplánovaný dnešní výkon. */
export function dnesniZadost(o: Zdroj, den: string) {
  if (o.status !== 'active' || o.intent !== 'order' || (o.doNotPerform !== undefined && o.doNotPerform !== false)) return false;
  const kdy = o.occurrenceDateTime;
  if (typeof kdy !== 'string' || Object.hasOwn(o, 'occurrencePeriod') || Object.hasOwn(o, 'occurrenceTiming')) return false;
  if (kdy === den) return true;
  if (!platnyDen(kdy.slice(0, 10)) || !CAS_SE_ZONOU.test(kdy.slice(10))) return false;
  const cas = new Date(kdy);
  return Number.isFinite(cas.getTime()) && denVPraze(cas) === den;
}

/** Žádné identifikátory pacienta v adrese. Částečný přehled by mohl vynechat nejnovější návštěvu. */
async function podkladyZFhir(klient: FhirKlient, typ: string, dotaz: Record<string, string>) {
  const { zaznamy, dalsi } = await klient.hledatSoukrome(typ, dotaz);
  if (dalsi) throw new FhirChyba('Nemocniční systém nevrátil úplné podklady.', 502);
  return zaznamy;
}

/** Od výběru se záznam mohl změnit. Před dotazy na související údaje dítě ověříme znovu. */
async function overitDite(klient: FhirKlient, patient: string, overit?: (pacient: PacientFhir | null) => void) {
  overId(patient);
  const { zaznamy, dalsi } = await klient.hledatSoukrome('Patient', {
    _id: patient, _count: '2', _elements: 'active,name,birthDate,deceased,communication,gender',
  }).catch((chyba) => {
    // I vadná nebo neúplná odpověď brání pozdějšímu vydání ze staré nabídky.
    overit?.(null);
    throw chyba;
  });
  const p = !dalsi && zaznamy.length === 1 ? zaznamy[0] : undefined;
  const dnes = new Date();
  if (p?.id !== patient || !lzeNabidnoutPacienta(p, dnes)) {
    overit?.(null);
    throw new StorageError(409, 'Vybrané dítě se nepodařilo ověřit. Vyberte je znovu.');
  }
  overit?.(pacientZFhir(p, {}, dnes));
  return { p, dnes };
}

/** Detail pro personál může ukázat vlastní souhrny. Pro běžný návrh je vůbec nečteme. */
export async function historieZFhir(klient: FhirKlient, patient: string, overit?: (pacient: PacientFhir | null) => void): Promise<NavstevaFhir[]> {
  await overitDite(klient, patient, overit);
  return historieNavstev(klient, patient, true);
}

async function historieNavstev(klient: FhirKlient, patient: string, souhrny: boolean): Promise<NavstevaFhir[]> {
  const subject = 'Patient/' + patient;
  const [obs, docs, encs] = await Promise.all([
    podkladyZFhir(klient, 'Observation', {
      subject, code: HUGO_CS + '|fear-before,' + HUGO_CS + '|fear-after', _count: '200',
      _elements: 'subject,encounter,code,status,valueInteger',
    }),
    souhrny ? podkladyZFhir(klient, 'DocumentReference', { subject, type: HUGO_CS + '|predavaci-souhrn', _count: '100' }) : [],
    podkladyZFhir(klient, 'Encounter', { subject, status: 'finished', _count: '100', _elements: 'id,subject,type,status,period' }),
  ]);
  const mapa = new Map<string, NavstevaFhir>();
  for (const e of encs) {
    if (!patri(e, 'Encounter', patient) || !idFhir(e.id) || e.status !== 'finished') continue;
    const start = (e.period as { start?: string } | undefined)?.start;
    mapa.set('Encounter/' + e.id, {
      encounter: e.id, datum: typeof start === 'string' && Number.isFinite(Date.parse(start)) ? start : '',
      vysetreni: vysetreniHugo(kodHugo((e.type as unknown[] | undefined)?.[0])) ?? '',
      strach_pred: null, strach_po: null, souhrn: null,
    });
  }
  for (const o of obs) {
    if (!patri(o, 'Observation', patient) || !['final', 'amended', 'corrected'].includes(String(o.status))) continue;
    const ref = reference(o.encounter);
    const n = typeof ref === 'string' && mapa.get(ref);
    if (!n || !stupen(o.valueInteger)) continue;
    const kod = kodHugo(o.code);
    if (kod === 'fear-before') n.strach_pred = o.valueInteger;
    if (kod === 'fear-after') n.strach_po = o.valueInteger;
  }
  for (const d of docs) {
    if (!patri(d, 'DocumentReference', patient) || d.status !== 'current' || kodHugo(d.type) !== 'predavaci-souhrn') continue;
    const odkazy = (d.context as { encounter?: unknown[] } | undefined)?.encounter;
    if (!Array.isArray(odkazy) || odkazy.length !== 1) continue;
    const ref = reference(odkazy[0]);
    const n = typeof ref === 'string' && mapa.get(ref);
    if (n) n.souhrn = textPrilohy(d);
  }
  return [...mapa.values()].filter((n) => n.souhrn || n.strach_pred !== null).sort((a, b) => b.datum.localeCompare(a.datum));
}

const POPIS_ZDROJE = new Map([
  ['Patient', 'Údaje dítěte'], ['ServiceRequest', 'Žádanka k vybranému vyšetření'],
  ['RelatedPerson', 'Doprovod dítěte'], ['Observation', 'Hodnocení strachu při minulé návštěvě'],
  ['DocumentReference', 'Ukázkové pokyny pro Huga'],
]);

/** Nikdy nevracíme úryvky, identifikátory ani popisky z dřívějšího vektorového hledání. */
function zdrojeProfilu(typy: string[], demo: boolean): ZdrojProfilu[] {
  return [...new Set(typy)].flatMap((typ) => {
    const popis = POPIS_ZDROJE.get(typ);
    return popis && (demo || (typ !== 'DocumentReference' && typ !== 'RelatedPerson')) ? [{ typ, popis }] : [];
  });
}

export async function nactiPodklady(
  klient: FhirKlient, _pamet: VektorovaPamet | null, patient: string, vysetreniZarizeni?: string,
  overit?: (pacient: PacientFhir | null) => void,
): Promise<Podklady> {
  const vybrane = vysetreniHugo(vysetreniZarizeni);
  if (vysetreniZarizeni !== undefined && vybrane === undefined) {
    throw new StorageError(400, 'Vyberte vyšetření ze seznamu.');
  }
  const { p, dnes } = await overitDite(klient, patient, overit);
  const tagy = (p.meta as { tag?: Kod['coding'] } | undefined)?.tag;
  const demo = !produkce() && kodHugo({ coding: tagy }) === 'demo';
  const subject = 'Patient/' + patient;
  const [zadosti, doprovody, docs, navstevy] = await Promise.all([
    vybrane === undefined ? podkladyZFhir(klient, 'ServiceRequest', {
      subject, status: 'active', _count: '10', _elements: 'subject,status,code,occurrence,intent,doNotPerform',
    }) : [],
    // Vztah k dítěti nedokládá, kdo s ním dnes přišel.
    demo ? podkladyZFhir(klient, 'RelatedPerson', { patient: subject, _count: '5', _elements: 'patient,active,relationship' }) : [],
    demo ? podkladyZFhir(klient, 'DocumentReference', { subject, type: HUGO_CS + '|poznamky-personalu', _count: '50' }) : [],
    historieNavstev(klient, patient, demo),
  ]);
  const den = denVPraze(dnes);
  const objednano = zadosti.filter((s) => patri(s, 'ServiceRequest', patient) && dnesniZadost(s, den))
    .map((s) => vysetreniHugo(kodHugo(s.code)));
  // I prázdný výběr znamená rozhodnutí personálu. Při více žádankách nehádáme podle pořadí.
  const vysetreni = vybrane ?? (objednano.length === 1 ? objednano[0] : undefined) ?? '';
  const vztahy = new Set(doprovody.filter((r) => patri(r, 'RelatedPerson', patient) && r.active === true).map(kdo).filter(Boolean));
  const doprovod = vztahy.size === 1 ? [...vztahy][0] : null;
  const poznamky = docs.filter((d) => patri(d, 'DocumentReference', patient) && d.status === 'current'
    && kodHugo(d.type) === 'poznamky-personalu' && !d.context).map(textPrilohy).filter(Boolean);
  const pacient = pacientZFhir(p, { vysetreni, doprovod: doprovod ?? undefined, vracejici: navstevy.length > 0 }, dnes);
  pacient.narozeni = null;
  const typy = ['Patient'];
  if (vysetreni && objednano.includes(vysetreni)) typy.push('ServiceRequest');
  if (doprovod) typy.push('RelatedPerson');
  if (poznamky.length || navstevy[0]?.souhrn) typy.push('DocumentReference');
  if (navstevy[0]?.strach_pred != null) typy.push('Observation');
  const rod = urcitRod(p.gender, demo ? pacient.jmeno : '');
  return {
    pacient, demo, rod, vysetreni, doprovod, poznamky, navstevy: navstevy.slice(0, 1),
    historie: [], podobne: [], zdroje: zdrojeProfilu(typy, demo),
  };
}

/** zkrátí na celé věty do limitu */
export function zkratit(text: string, max = PROFIL_MAX): string {
  const t = text.replace(/\s+\n/g, '\n').trim();
  if (t.length <= max) return t;
  const kus = t.slice(0, max);
  const konec = Math.max(kus.lastIndexOf('. '), kus.lastIndexOf('.\n'));
  return (konec > max * 0.5 ? kus.slice(0, konec + 1) : kus).trim();
}

/** V ukázce lze rozpoznat pomůcku v souhrnu. Do návrhu vždy vložíme vlastní pevnou frázi. */
const POMUCKY = [
  'pohádka o hasičích', 'počítání do deseti', 'foukání do dlaně', 'počítání do pěti s medvídkem',
  'pohádka', 'písnička', 'počítání', 'dýchání', 'hádanka o zvířátkách',
];
export function frazeZTextu(text: string): string[] {
  const radek = text.split('\n').find((r) => /(?:^|\s)pomohl/iu.test(r) && !/nepomohl/iu.test(r));
  if (!radek) return [];
  const cast = radek.replace(/^.*(?:pomohl[aoy]?\s+|co pomohlo:\s*)(?:až\s+|nejvíc\s+|hlavně\s+)?/iu, '');
  return cast.split(/[.;]/)[0].toLocaleLowerCase('cs').split(/,|\s+a\s+/)
    .map((x) => x.trim()).filter((x) => POMUCKY.includes(x));
}

const NABIDKY = [
  'Nabídni dítěti krátkou pohádku. Nech ho rozhodnout, jestli ji chce slyšet.',
  'Zeptej se, jestli chce dítě společně počítat do pěti.',
  'Nabídni hádanku o zvířátkách. Pokud dítě nechce, dej mu čas.',
];

/** Profil používá jen vybrané údaje. Žádné volné poznámky, citace ani texty od jiných dětí. */
export function profilSablonou(p: Podklady, nabidka = 0): string {
  const { pacient: d } = p;
  const jmeno = krestniJmeno(d.jmeno) ?? 'Dítě';
  const rod = p.rod === undefined && !produkce() ? urcitRod(undefined, jmeno) : p.rod;
  const ON = (m: string, f: string, n: string) => (rod === 'm' ? m : rod === 'f' ? f : n);
  const vek = d.vek != null && Number.isInteger(d.vek) && d.vek >= 0 && d.vek <= VEK_DITE_MAX ? d.vek : null;
  const jazyk = Object.hasOwn(JAZYK, d.jazyk) ? JAZYK[d.jazyk] : null;
  const out: string[] = [];
  const stari = vek === null ? '' : vek === 0 ? 'méně než rok' : vek === 1 ? '1 rok' : vek + (vek < 5 ? ' roky' : ' let');
  const udaje = [jmeno !== 'Dítě' && 'Jmenuje se ' + jmeno, stari, jazyk && 'mluví ' + jazyk].filter(Boolean).join(', ');
  if (udaje) out.push(udaje[0].toUpperCase() + udaje.slice(1) + '.');
  const vysetreni = vysetreniHugo(p.vysetreni);
  const dnes = vysetreni && 'Dnes ' + (vysetreni === 'ekg' ? 'EKG' : PROCEDURA_POPIS[vysetreni].toLowerCase());
  const sKym = !produkce() && p.doprovod && DOPROVOD.has(p.doprovod) ? 's ' + ON('ním', 'ní', 'dítětem') + ' ' + p.doprovod : null;
  if (dnes) out.push(dnes + (sKym ? ', je ' + sKym : '') + '.');
  else if (sKym) out.push('Je ' + sKym + '.');
  const m = p.navstevy[0];
  if (m && stupen(m.strach_pred)) {
    const datum = new Date(m.datum);
    const kdy = Number.isNaN(datum.getTime()) ? 'Minule' : `Minule (${MESIC[datum.getMonth()]})`;
    const po = stupen(m.strach_po) ? `, po vyšetření ${m.strach_po}/5` : '';
    out.push(rod ? `${kdy} se ${ON('bál', 'bála', '')} na ${m.strach_pred}/5${po}.` : `${kdy} byl strach před vyšetřením ${m.strach_pred}/5${po}.`);
  }
  if (!produkce()) {
    const co = frazeZTextu(m?.souhrn ?? '');
    const pomohlo = co.length > 1 ? 'pomohly' : /^(počítání|foukání|dýchání)/.test(co[0]) ? 'pomohlo' : 'pomohla';
    if (co.length) out.push('Minule ' + pomohlo + ' ' + co.join(' a ') + '.');
    const vety = p.poznamky.flatMap((t) => t.split(/(?<=[.!?])\s+/));
    if (vety.some((v) => /^(?:Velmi )?[Ss]tydliv[áý], nenaléhat/.test(v))) out.push('Mluv tiše a dej dítěti čas na odpověď.');
    for (const zajem of ['Miluje dinosaury a hasičská auta.', 'Ráda kreslí koně.', 'Miluje kočky.']) {
      if (vety.includes(zajem)) out.push(zajem);
    }
    if (p.nefungovalo?.includes('dlouhé vysvětlování')) out.push('Vysvětluj krátce.');
  }
  out.push(NABIDKY[nabidka] ?? NABIDKY[0]);
  return zkratit(out.join(' '));
}

/** V produkci se nečte ani klíč. U ukázkového dítěte smí model jen vybrat jednu z českých nabídek. */
export async function sestavitProfil(p: Podklady, volby: { model?: string; apiKey?: string } = {}): Promise<ProfilHugo> {
  const vytvoreno = new Date().toISOString();
  const demo = !produkce() && p.demo === true;
  const zdroje = zdrojeProfilu(p.zdroje.map((z) => z.typ), demo);
  const apiKey = demo && (volby.apiKey ?? getSecret('ANTHROPIC_API_KEY'));
  if (apiKey) {
    try {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      const klient = new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000, logLevel: 'off' });
      const r = await klient.messages.create({
        model: volby.model ?? 'claude-haiku-5-5', max_tokens: 32,
        system: 'Vyber pro ukázku jednu nabídku podle věku dítěte. Odpověz pouze číslem nabídky od 1.',
        messages: [{ role: 'user', content: JSON.stringify({ vek: p.pacient.vek, nabidky: NABIDKY }) }],
      });
      const volba = Number(r.content.find((c) => c.type === 'text')?.text.trim());
      if (Number.isInteger(volba) && volba >= 1 && volba <= NABIDKY.length) {
        return { text: profilSablonou(p, volba - 1), zdroje, vytvoreno, zpusob: 'claude' };
      }
    } catch { /* Bez připojení zůstane místní nabídka. */ }
  }
  return { text: profilSablonou(p), zdroje, vytvoreno, zpusob: 'sablona' };
}
