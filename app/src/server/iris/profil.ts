/**
 * FÁZE 7: „Profil pro HUGO“ – krátké české pokyny pro medvídka z nemocničního systému (FHIR) a vektorové paměti.
 * Jen to, co pomáhá s komunikací: jméno, věk, jazyk, dnešní vyšetření, strach minule, co pomohlo, co má rádo,
 * čemu se vyhnout, kdo je s ním. NIKDY diagnózy, léky ani výsledky. Návrh vždy schvaluje sestra, než ho odešle.
 */
import { createRequire } from 'node:module';
import { HUGO_CS, PROFIL_MAX, type NavstevaFhir, type PacientFhir, type ProfilHugo, type ZdrojProfilu } from '../../shared/iris.js';
import { getSecret } from '../secrets.js';
import type { FhirKlient, Zdroj } from './fhir.js';
import { VYSETRENI_POPIS } from './sync.js';
import type { Nalez, VektorovaPamet } from './vektory.js';

const JAZYK: Record<string, string> = { cs: 'česky', uk: 'ukrajinsky', en: 'anglicky', sk: 'slovensky' };
const MESIC = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];

type Kod = { coding?: { system?: string; code?: string }[]; text?: string };
const kodHugo = (k: unknown) => (k as Kod | undefined)?.coding?.find((c) => c.system === HUGO_CS)?.code;
const textPrilohy = (d: Zdroj) => {
  const data = (d.content as { attachment?: { data?: string } }[] | undefined)?.[0]?.attachment?.data;
  return data ? Buffer.from(data, 'base64').toString('utf8') : '';
};

export function vekZ(narozeni: string | undefined, dnes = new Date()): number | null {
  if (!narozeni) return null;
  const n = new Date(narozeni);
  if (Number.isNaN(n.getTime())) return null;
  let v = dnes.getFullYear() - n.getFullYear();
  if (dnes.getMonth() < n.getMonth() || (dnes.getMonth() === n.getMonth() && dnes.getDate() < n.getDate())) v--;
  return Math.max(0, v);
}

/** nejvyšší věk dítěte v seznamu „Vydat“ (do 18 let včetně); dospělí pacienti nemocnice se nenabízejí */
export const VEK_DITE_MAX = 18;

/**
 * FHIR hledání `birthdate`: jen děti (narozené po dni, kdy by jim bylo VEK_DITE_MAX + 1).
 * Pacient bez data narození se tím skryje; nemocniční záznamy ho mají vždy a aplikace pacienty v IRIS nezakládá.
 */
export function filtrDeti(dnes = new Date()): string {
  const d = new Date(Date.UTC(dnes.getUTCFullYear() - (VEK_DITE_MAX + 1), dnes.getUTCMonth(), dnes.getUTCDate()));
  return `gt${d.toISOString().slice(0, 10)}`;
}

export function pacientZFhir(p: Zdroj, extra: { vysetreni?: string; doprovod?: string; vracejici?: boolean } = {}): PacientFhir {
  const jmeno = (p.name as { text?: string; given?: string[] }[] | undefined)?.[0];
  const jazyk = (p.communication as { language?: { coding?: { code?: string }[] } }[] | undefined)?.[0]?.language?.coding?.[0]?.code ?? 'cs';
  const narozeni = (p.birthDate as string | undefined) ?? null;
  return {
    id: p.id ?? '', jmeno: jmeno?.given?.[0] ?? jmeno?.text ?? 'Dítě', vek: vekZ(narozeni ?? undefined), narozeni,
    jazyk: jazyk.slice(0, 2), ...(extra.vysetreni ? { vysetreni_dnes: extra.vysetreni as PacientFhir['vysetreni_dnes'] } : {}),
    ...(extra.doprovod ? { doprovod: extra.doprovod } : {}), vracejici: Boolean(extra.vracejici),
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

/** krátké fráze „co pomohlo“ z cizího souhrnu: jen jmenné fráze, nikdy celé věty ani citace */
export function frazeZTextu(text: string): string[] {
  const t = text.replace(/^[^:]*:\s*/, '').replace(/[„“"«»]/g, '');
  const casti = [...t.matchAll(/pomohl[aoy]?\s+(?:až\s+|nejvíc\s+|hlavně\s+)?([^.;]+)/gi)].map((m) => m[1]);
  return casti.flatMap((c) => c.split(/,|\s+a\s+(?=[a-záčďéěíňóřšťúůýž])/i))
    .map((x) => x.trim())
    // jen jmenné fráze: vedlejší věty („to, že se mohl…“) a zbytky cizích vět pryč (Unicode-bezpečně: \b na „ž“ nefunguje)
    .filter((x) => x.length >= 3 && x.length <= 45 && !/\d/.test(x)
      && !/(^|\s)(to|že|když|se|bál|bála|plakal|plakala|mohl|mohla)(\s|$)/iu.test(x))
    .map((x) => x[0].toLowerCase() + x.slice(1));
}

export interface Podklady {
  pacient: PacientFhir;
  /** FÁZE 10 */
  rod?: Rod;
  /** FÁZE 10: co u dítěte minule nefungovalo (z hodnocení rozhovorů, server/uceni) */
  nefungovalo?: string[];
  /** FÁZE 10: shrnuté krátké fráze z podobných dětí (Claude nebo frazeZTextu) */
  podobneFraze?: string[];
  vysetreni: string;
  doprovod: string | null;
  poznamky: string[];
  navstevy: NavstevaFhir[];
  historie: Nalez[];
  podobne: Nalez[];
  zdroje: ZdrojProfilu[];
}

/** předchozí návštěvy dítěte: strach (Observation) a souhrn (DocumentReference) podle Encounter */
export async function historieZFhir(klient: FhirKlient, patient: string): Promise<NavstevaFhir[]> {
  const [obs, docs, encs] = await Promise.all([
    klient.hledat('Observation', { subject: `Patient/${patient}`, _count: '200' }),
    klient.hledat('DocumentReference', { subject: `Patient/${patient}`, _count: '100' }),
    klient.hledat('Encounter', { subject: `Patient/${patient}`, _count: '100' }),
  ]);
  const mapa = new Map<string, NavstevaFhir>();
  for (const e of encs) {
    mapa.set(e.id!, {
      encounter: e.id!, datum: (e.period as { start?: string } | undefined)?.start ?? '',
      vysetreni: kodHugo((e.type as unknown[] | undefined)?.[0]) ?? '', strach_pred: null, strach_po: null, souhrn: null,
    });
  }
  const encId = (z: Zdroj) => ((z.encounter as { reference?: string } | undefined)?.reference
    ?? (z.context as { encounter?: { reference?: string }[] } | undefined)?.encounter?.[0]?.reference)?.split('/')[1];
  for (const o of obs) {
    const n = mapa.get(encId(o) ?? '');
    const kod = kodHugo(o.code);
    if (!n || typeof o.valueInteger !== 'number') continue;
    if (kod === 'fear-before') n.strach_pred = o.valueInteger;
    if (kod === 'fear-after') n.strach_po = o.valueInteger;
  }
  for (const d of docs) {
    if (kodHugo(d.type) !== 'predavaci-souhrn') continue;
    const n = mapa.get(encId(d) ?? '');
    if (n) n.souhrn = textPrilohy(d);
  }
  // jen skončené návštěvy s medvídkem (něco změřeno nebo souhrn), nejnovější první
  return [...mapa.values()].filter((n) => n.souhrn || n.strach_pred !== null).sort((a, b) => b.datum.localeCompare(a.datum));
}

export async function nactiPodklady(klient: FhirKlient, pamet: VektorovaPamet | null, patient: string, vysetreniZarizeni?: string): Promise<Podklady> {
  const p = await klient.cist('Patient', patient);
  const [zadosti, doprovody, docs, navstevy] = await Promise.all([
    klient.hledat('ServiceRequest', { subject: `Patient/${patient}`, status: 'active', _count: '10' }),
    klient.hledat('RelatedPerson', { patient: `Patient/${patient}`, _count: '5' }),
    klient.hledat('DocumentReference', { subject: `Patient/${patient}`, _count: '50' }),
    historieZFhir(klient, patient),
  ]);
  const vysetreni = kodHugo(zadosti[0]?.code) ?? vysetreniZarizeni ?? 'odber';
  const doprovod = (doprovody[0]?.relationship as { text?: string }[] | undefined)?.[0]?.text ?? null;
  const pozn = docs.filter((d) => kodHugo(d.type) === 'poznamky-personalu');
  const pacient = pacientZFhir(p, { vysetreni, doprovod: doprovod ?? undefined, vracejici: navstevy.length > 0 });
  const zdroje: ZdrojProfilu[] = [{ typ: 'Patient', popis: `${pacient.jmeno}, ${pacient.vek ?? '?'} let, jazyk ${pacient.jazyk}`, id: patient }];
  if (zadosti[0]) zdroje.push({ typ: 'ServiceRequest', popis: `Dnes: ${VYSETRENI_POPIS[vysetreni] ?? vysetreni}`, id: zadosti[0].id });
  if (doprovody[0]) zdroje.push({ typ: 'RelatedPerson', popis: `Doprovod: ${doprovod}`, id: doprovody[0].id });
  for (const d of pozn) zdroje.push({ typ: 'DocumentReference', popis: 'Poznámky personálu pro HUGO', id: d.id });
  for (const n of navstevy.slice(0, 2)) {
    zdroje.push({ typ: 'Observation', popis: `Návštěva ${n.datum.slice(0, 10)}: strach ${n.strach_pred ?? '?'} → ${n.strach_po ?? '?'}`, id: n.encounter });
  }

  let historie: Nalez[] = [];
  let podobne: Nalez[] = [];
  if (pamet) {
    const strach = navstevy[0]?.strach_pred;
    const dotaz = `${VYSETRENI_POPIS[vysetreni] ?? vysetreni}, ${pacient.vek ?? ''} let${strach != null ? `, strach ${strach} z 5` : ''}. ${pozn.map(textPrilohy).join(' ')}`;
    try {
      [historie, podobne] = await Promise.all([
        pamet.hledat(`co pomohlo, ${dotaz}`, { patient, top: 3 }),
        pamet.hledat(`co pomohlo dětem: ${dotaz}`, { jinyNez: patient, druh: 'co_pomohlo', top: 3 }),
      ]);
    } catch { /* bez vektorů je profil jen z FHIR */ }
    for (const h of podobne) zdroje.push({ typ: 'vektor', popis: `Podobné dítě: ${h.text.slice(0, 90)}`, skore: Math.round(h.skore * 100) / 100 });
  }
  const rod = urcitRod(p.gender, pacient.jmeno);
  return { pacient, rod, vysetreni, doprovod, poznamky: pozn.map(textPrilohy).filter(Boolean), navstevy, historie, podobne, zdroje, nefungovalo: [] };
}

/** zkrátí na celé věty do limitu */
export function zkratit(text: string, max = PROFIL_MAX): string {
  const t = text.replace(/\s+\n/g, '\n').trim();
  if (t.length <= max) return t;
  const kus = t.slice(0, max);
  const konec = Math.max(kus.lastIndexOf('. '), kus.lastIndexOf('.\n'));
  return (konec > max * 0.5 ? kus.slice(0, konec + 1) : kus).trim();
}

/** co pomohlo minule (jen to, bez čísel strachu: ta jsou ve vlastní větě) */
function pomohloMinule(souhrn: string | null): string | null {
  if (!souhrn) return null;
  // bez štítku „2. Strach a co pomohlo:“ (jinak by se vzala čísla strachu, která už jsou ve vlastní větě)
  const radek = souhrn.split('\n').find((r) => /pomohl/i.test(r))
    ?.replace(/^\s*\d+\.\s*/, '').replace(/^Strach a co pomohlo:\s*/i, '');
  if (!radek) return null;
  // úseky bez čísel strachu („před 5, po 2“); s „pomohlo …“ vezme, co následuje, jinak první úsek po štítku
  const useky = radek.split(/[;.]/).map((x) => x.trim()).filter((x) => x && !/^před\s+\d/i.test(x));
  const kus = useky.find((x) => /pomohl/i.test(x)) ?? useky[0];
  const co = kus?.replace(/^.*?pomohl[aoy]?\s+(?:až\s+|nejvíc\s+|hlavně\s+)?/i, '').trim();
  return co && co.length > 2 ? co : null;
}

const VETA_LIBI = /\b(miluje|rád|ráda|baví|oblíben|má rád|má ráda)\b/i;
const vety = (t: string) => t.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);

/**
 * Šablona bez AI (vždy funguje). Pořadí: kdo to je → dnešní vyšetření a doprovod → minulý strach → co pomohlo jemu →
 * jak s ním mluvit a čemu se vyhnout → co má rád → co pomohlo podobným dětem → co nefungovalo. Každý údaj jednou, bez lomítek.
 */
export function profilSablonou(p: Podklady): string {
  const { pacient: d } = p;
  const rod = p.rod ?? urcitRod(undefined, d.jmeno);
  const ON = (m: string, f: string, n: string) => (rod === 'm' ? m : rod === 'f' ? f : n);
  const out: string[] = [];
  out.push(`Jmenuje se ${d.jmeno}${d.vek != null ? `, ${d.vek} let` : ''}, mluví ${JAZYK[d.jazyk] ?? d.jazyk}.`);
  const dnes = `Dnes ${(VYSETRENI_POPIS[p.vysetreni] ?? p.vysetreni).toLowerCase()}`;
  out.push(p.doprovod ? `${dnes}, je s ${ON('ním', 'ní', 'dítětem')} ${p.doprovod}.` : `${dnes}.`);
  const m = p.navstevy[0];
  if (m) {
    const datum = new Date(m.datum);
    const kdy = Number.isNaN(datum.getTime()) ? 'Minule' : `Minule (${MESIC[datum.getMonth()]})`;
    if (m.strach_pred != null) {
      const po = m.strach_po != null ? `, po vyšetření ${m.strach_po}/5` : '';
      out.push(rod ? `${kdy} se ${ON('bál', 'bála', '')} na ${m.strach_pred}/5${po}.` : `${kdy} byl strach před vyšetřením ${m.strach_pred}/5${po}.`);
    }
    const co = pomohloMinule(m.souhrn);
    if (co) out.push(`Nejvíc ${ON('mu', 'jí', 'tehdy')} pomohla ${co.replace(/[.]+$/, '')}.`);
  }
  const libi = p.poznamky.flatMap(vety).filter((v) => VETA_LIBI.test(v));
  const jak = p.poznamky.flatMap(vety).filter((v) => !VETA_LIBI.test(v));
  if (jak.length) out.push(jak.join(' '));
  if (libi.length) out.push(libi.join(' '));
  const fraze = (p.podobneFraze ?? p.podobne.flatMap((h) => frazeZTextu(h.text))).filter((f, i, a) => a.indexOf(f) === i).slice(0, 5);
  if (fraze.length) out.push(`Podobným dětem pomohlo: ${fraze.join(', ')}.`);
  if (p.nefungovalo?.length) out.push(`Minule nefungovalo: ${p.nefungovalo.slice(0, 3).join(', ')}.`);
  return zkratit(out.join(' '));
}

type Klient = { messages: { create(p: unknown): Promise<{ content: { type: string; text?: string }[] }> } };
const require = createRequire(import.meta.url);

/** Claude sestaví plynulý text; bez klíče nebo při chybě šablona */
export async function sestavitProfil(p: Podklady, volby: { model?: string; apiKey?: string } = {}): Promise<ProfilHugo> {
  const vytvoreno = new Date().toISOString();
  const apiKey = volby.apiKey ?? getSecret('ANTHROPIC_API_KEY');
  if (apiKey) {
    try {
      const { default: Anthropic } = require('@anthropic-ai/sdk') as { default: new (o: Record<string, unknown>) => Klient };
      const klient = new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000, logLevel: 'off' });
      // 1) podobné děti → krátké bezejmenné fráze (nikdy citace cizího dítěte)
      if (!p.podobneFraze && p.podobne.length) {
        const f = await klient.messages.create({
          model: 'claude-haiku-5-5', max_tokens: 200,
          system: 'Z poznámek o tom, co pomohlo jiným dětem, vypiš 3 až 5 krátkých obecných frází (2–5 slov) oddělených čárkou, česky, malým písmenem, bez jmen, bez celých vět, bez uvozovek. Jen fráze.',
          messages: [{ role: 'user', content: p.podobne.map((h) => h.text).join('\n') }],
        });
        const raw = f.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
        p.podobneFraze = raw.split(',').map((x) => x.trim().replace(/[.„“"]/g, '')).filter((x) => x.length >= 3 && x.length <= 45).slice(0, 5);
      }
      const rod = p.rod ?? null;
      const fakta = {
        jmeno: p.pacient.jmeno, vek: p.pacient.vek, rod: rod === 'm' ? 'chlapec' : rod === 'f' ? 'dívka' : 'neznámý (piš neutrálně)',
        jazyk: JAZYK[p.pacient.jazyk] ?? p.pacient.jazyk, dnes: VYSETRENI_POPIS[p.vysetreni] ?? p.vysetreni, doprovod: p.doprovod,
        poznamky_personalu: p.poznamky, minula_navsteva: p.navstevy[0] ? { strach_pred: p.navstevy[0].strach_pred, strach_po: p.navstevy[0].strach_po, co_pomohlo: pomohloMinule(p.navstevy[0].souhrn) } : null,
        co_pomohlo_podobnym_detem: p.podobneFraze ?? [], co_minule_nefungovalo: p.nefungovalo ?? [],
      };
      const r = await klient.messages.create({
        model: volby.model ?? 'claude-haiku-5-5', max_tokens: 700,
        system: 'Píšeš krátké pokyny pro mluvícího plyšového medvídka HUGO, který uklidňuje dítě před vyšetřením v nemocnici. '
          + `Napiš česky souvislý text nejvýš ${PROFIL_MAX} znaků jako pokyny pro Huga: jak dítěti říkat, věk, jazyk, dnešní vyšetření, `
          + 'v tomto pořadí: kdo to je → dnešní vyšetření a doprovod → minulý strach před/po (jednou) → co pomohlo jemu → jak s ním mluvit a čemu se vyhnout → '
          + 'co má rád → co pomohlo podobným dětem (jen dodané fráze, krátký výčet) → co minule nefungovalo. Každý údaj jen jednou. '
          + 'Tvary podle rodu (bál se / bála se, s ním / s ní); když je rod neznámý, piš neutrálně. NIKDY lomítka, uvozovky ani citace. '
          + 'NIKDY diagnózy, léky, výsledky vyšetření ani jména jiných dětí. Bez nadpisů a odrážek, bez emoji. Když něco nevíš, vynech to.',
        messages: [{ role: 'user', content: JSON.stringify(fakta) }],
      });
      const text = r.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('').trim();
      // pojistka: lomítka (bál/a) nebo uvozovky = šablona
      if (text && !/\p{L}\/\p{L}/u.test(text) && !/[„“"]/.test(text)) return { text: zkratit(text), zdroje: p.zdroje, vytvoreno, zpusob: 'claude' };
    } catch { /* bez sítě nebo klíče: šablona */ }
  }
  return { text: profilSablonou(p), zdroje: p.zdroje, vytvoreno, zpusob: 'sablona' };
}
