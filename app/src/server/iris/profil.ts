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

export interface Podklady {
  pacient: PacientFhir;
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
  return { pacient, vysetreni, doprovod, poznamky: pozn.map(textPrilohy).filter(Boolean), navstevy, historie, podobne, zdroje };
}

/** zkrátí na celé věty do limitu */
export function zkratit(text: string, max = PROFIL_MAX): string {
  const t = text.replace(/\s+\n/g, '\n').trim();
  if (t.length <= max) return t;
  const kus = t.slice(0, max);
  const konec = Math.max(kus.lastIndexOf('. '), kus.lastIndexOf('.\n'));
  return (konec > max * 0.5 ? kus.slice(0, konec + 1) : kus).trim();
}

/** šablona bez AI: vždy funguje */
export function profilSablonou(p: Podklady): string {
  const { pacient: d } = p;
  const vety: string[] = [];
  vety.push(`Jmenuje se ${d.jmeno}${d.vek != null ? `, ${d.vek} let` : ''}, mluví ${JAZYK[d.jazyk] ?? d.jazyk}.`);
  vety.push(`Dnes ${(VYSETRENI_POPIS[p.vysetreni] ?? p.vysetreni).toLowerCase()}.`);
  const m = p.navstevy[0];
  if (m) {
    const datum = new Date(m.datum);
    const kdy = Number.isNaN(datum.getTime()) ? 'minule' : `minule (${MESIC[datum.getMonth()]})`;
    if (m.strach_pred != null) vety.push(`${kdy[0].toUpperCase()}${kdy.slice(1)} se bál/a na ${m.strach_pred}/5${m.strach_po != null ? `, po vyšetření ${m.strach_po}/5` : ''}.`);
    const pomohlo = m.souhrn?.split('\n').find((r) => /pomohl/i.test(r))?.replace(/^\s*\d+\.\s*/, '').replace(/^Strach a co pomohlo:\s*/i, '');
    if (pomohlo) vety.push(`Minule: ${pomohlo.trim()}`);
  }
  for (const poz of p.poznamky) vety.push(poz.trim());
  if (p.doprovod) vety.push(`Je s ním/ní ${p.doprovod}.`);
  const podobne = p.podobne.slice(0, 2).map((h) => h.text.replace(/^[^:]*:\s*/, '')).filter(Boolean);
  if (podobne.length) vety.push(`Podobným dětem pomohlo: ${podobne.join(' ')}`);
  return zkratit(vety.join(' '));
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
      const fakta = {
        jmeno: p.pacient.jmeno, vek: p.pacient.vek, jazyk: JAZYK[p.pacient.jazyk] ?? p.pacient.jazyk,
        dnes: VYSETRENI_POPIS[p.vysetreni] ?? p.vysetreni, doprovod: p.doprovod,
        poznamky_personalu: p.poznamky, predchozi_navstevy: p.navstevy.slice(0, 2),
        co_pomohlo_tomuto_diteti: p.historie.map((h) => h.text), co_pomohlo_podobnym_detem: p.podobne.map((h) => h.text),
      };
      const r = await klient.messages.create({
        model: volby.model ?? 'claude-haiku-5-5', max_tokens: 700,
        system: 'Píšeš krátké pokyny pro mluvícího plyšového medvídka HUGO, který uklidňuje dítě před vyšetřením v nemocnici. '
          + `Napiš česky souvislý text nejvýš ${PROFIL_MAX} znaků jako pokyny pro HUGA: jak dítěti říkat, věk, jazyk, dnešní vyšetření, `
          + 'čeho se bojí a jak moc (minule před/po), co mu minule pomohlo a co pomáhá podobným dětem, co má rádo (témata her a pohádek), '
          + 'čemu se vyhnout (témata, slova, chování) a kdo je s ním. NIKDY neuváděj diagnózy, léky, výsledky vyšetření ani jména jiných dětí. '
          + 'Bez nadpisů a odrážek, bez emoji. Když něco nevíš, vynech to.',
        messages: [{ role: 'user', content: JSON.stringify(fakta) }],
      });
      const text = r.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('').trim();
      if (text) return { text: zkratit(text), zdroje: p.zdroje, vytvoreno, zpusob: 'claude' };
    } catch { /* bez sítě nebo klíče: šablona */ }
  }
  return { text: profilSablonou(p), zdroje: p.zdroje, vytvoreno, zpusob: 'sablona' };
}
