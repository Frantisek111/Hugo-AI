/**
 * FÁZE 7: „Naplnit demo data“ – realistické děti v nemocničním systému (FHIR) a starší anonymní souhrny pro vektorové
 * hledání. Všechno nese meta.tag hugo|demo; podruhé se nic nepřidá. Žádné diagnózy, léky ani výsledky.
 */
import { HUGO_CS } from '../../shared/iris.js';
import type { FhirKlient, Zdroj } from './fhir.js';
import { VYSETRENI_POPIS } from './sync.js';
import { coPomohlo, type VektorovaPamet } from './vektory.js';

const DEMO = { system: HUGO_CS, code: 'demo' };
const meta = { tag: [DEMO] };

const narozeni = (let_: number, dnes: Date) => {
  const d = new Date(dnes);
  d.setFullYear(d.getFullYear() - let_);
  d.setMonth(d.getMonth() - 3);
  return d.toISOString().slice(0, 10);
};
const den = (dnes: Date, posun: number) => { const d = new Date(dnes); d.setDate(d.getDate() + posun); return d; };
const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64');

interface Dite {
  jmeno: string; vek: number; pohlavi: 'male' | 'female'; jazyk: 'cs' | 'uk'; vysetreni: 'odber' | 'ekg' | 'uzv';
  doprovod: { kdo: string; kod: string }; poznamka?: string;
  minule?: { posunDni: number; pred: number; po: number; souhrn: string };
}

const DETI: Dite[] = [
  {
    jmeno: 'Tomáš', vek: 6, pohlavi: 'male', jazyk: 'cs', vysetreni: 'odber', doprovod: { kdo: 'maminka', kod: 'MTH' },
    poznamka: 'Stydlivý, nenaléhat, nechat ho mluvit, až bude chtít. Miluje dinosaury a hasičská auta. Nemluvit o krvi, říkat „malé píchnutí“.',
    minule: {
      posunDni: -45, pred: 5, po: 2,
      souhrn: '1. Dítě: Tomáš, 6 let, zpočátku plakal, po chvilce spolupracoval.\n2. Strach a co pomohlo: před 5, po 2; nejvíc pomohla pohádka o hasičích a počítání do deseti.\n3. Pozor: bojí se pohledu na jehlu, ocení pochvalu a nálepku.',
    },
  },
  {
    jmeno: 'Olena', vek: 7, pohlavi: 'female', jazyk: 'uk', vysetreni: 'ekg', doprovod: { kdo: 'babička', kod: 'GRMTH' },
    poznamka: 'Mluví jen ukrajinsky. Ráda kreslí koně. Babička je s ní, česky rozumí jen trochu.',
  },
  {
    jmeno: 'Ema', vek: 5, pohlavi: 'female', jazyk: 'cs', vysetreni: 'uzv', doprovod: { kdo: 'tatínek', kod: 'FTH' },
    poznamka: 'Velmi stydlivá, nenaléhat, mluvit potichu. Miluje kočky. Vadí jí studený gel, upozornit předem.',
  },
  { jmeno: 'Jakub', vek: 8, pohlavi: 'male', jazyk: 'cs', vysetreni: 'odber', doprovod: { kdo: 'maminka', kod: 'MTH' } },
];

/** starší anonymní návštěvy jiných dětí: vyšetření, věk, strach před/po, souhrn (bez jmen) */
const OSTATNI: [string, number, number, number, string][] = [
  ['odber', 5, 5, 2, 'Bál se jehly. Pomohlo foukání do dlaně a počítání do pěti s medvídkem.'],
  ['odber', 7, 4, 1, 'Pomohla hádanka o zvířátkách a to, že se mohl dívat na druhou stranu.'],
  ['odber', 9, 3, 1, 'Chtěla vědět, co se děje. Pomohlo krátké vysvětlení a dýchání nádech na čtyři.'],
  ['odber', 4, 5, 3, 'Plakal, pomohlo až pohádkové vyprávění o drakovi a maminka za ruku.'],
  ['odber', 6, 4, 1, 'Pomohla pohádka o hasičích, kteří jsou stateční, a nálepka na konci.'],
  ['odber', 8, 4, 2, 'Боявся голки. Допомогло рахувати до десяти разом з ведмедиком.'],
  ['ekg', 6, 3, 0, 'Bál se kabelů. Pomohla hra na sochu, kdo vydrží být nejtišší.'],
  ['ekg', 4, 4, 1, 'Pomohlo, že si nálepky mohl nejdřív nalepit medvídkovi.'],
  ['ekg', 8, 2, 0, 'Klidná, pomohla otázka na oblíbené zvíře a povídání o koních.'],
  ['ekg', 5, 4, 2, 'Боялася дротів. Допомогла гра в статую і пісенька.'],
  ['uzv', 5, 4, 1, 'Vadil jí studený gel. Pomohlo upozornění předem a hra, že po bříšku jezdí myška.'],
  ['uzv', 7, 3, 1, 'Pomohlo dívat se na obrazovku a hledat, kde je „obrázek“ bříška.'],
  ['uzv', 3, 5, 3, 'Velmi stydlivá, pomohlo mluvit potichu a nenaléhat, tatínek u hlavy.'],
  ['odber', 10, 2, 1, 'Chtěl být statečný před sestrou. Pomohla pochvala a tichá podpora, žádné pohádky.'],
  ['odber', 6, 5, 2, 'Bála se, že to bude bolet dlouho. Pomohlo počítání do deseti a slib nálepky.'],
  ['jine', 7, 4, 2, 'Pomohla pohádka o dinosaurech a možnost držet medvídka za tlapku.'],
  ['ekg', 9, 3, 1, 'Pomohlo vysvětlit, že EKG je jako fotka srdíčka, nic necítí.'],
  ['uzv', 6, 4, 1, 'Pomohlo počítat kočky na obrázku a dýchat pomalu.'],
];

export interface VysledekSeed { pacientu: number; souhrnu: number; uz_bylo?: boolean }

export async function naplnitDemoData(klient: FhirKlient, pamet: VektorovaPamet | null, dnes = new Date()): Promise<VysledekSeed> {
  const existujici = await klient.hledat('Patient', { _tag: `${HUGO_CS}|demo`, _count: '1' });
  if (existujici.length) return { pacientu: 0, souhrnu: 0, uz_bylo: true };

  const vytvor = async (z: Zdroj) => (await klient.vytvorit({ ...z, meta })).id!;
  let souhrnu = 0;

  for (const d of DETI) {
    const patient = await vytvor({
      resourceType: 'Patient', active: true, gender: d.pohlavi, birthDate: narozeni(d.vek, dnes),
      name: [{ given: [d.jmeno], text: d.jmeno }],
      communication: [{ language: { coding: [{ system: 'urn:ietf:bcp:47', code: d.jazyk }], text: d.jazyk === 'uk' ? 'Ukrajinština' : 'Čeština' }, preferred: true }],
    });
    const subject = { reference: `Patient/${patient}` };
    await vytvor({
      resourceType: 'ServiceRequest', status: 'active', intent: 'order', subject,
      code: { coding: [{ system: HUGO_CS, code: d.vysetreni }], text: VYSETRENI_POPIS[d.vysetreni] },
      occurrenceDateTime: den(dnes, 0).toISOString(),
    });
    await vytvor({
      resourceType: 'RelatedPerson', active: true, patient: subject,
      relationship: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v3-RoleCode', code: d.doprovod.kod }], text: d.doprovod.kdo }],
    });
    if (d.poznamka) {
      await vytvor({
        resourceType: 'DocumentReference', status: 'current', subject, date: den(dnes, -1).toISOString(),
        type: { coding: [{ system: HUGO_CS, code: 'poznamky-personalu' }], text: 'Poznámky personálu pro HUGO' },
        content: [{ attachment: { contentType: 'text/plain; charset=utf-8', title: 'Poznámky personálu pro HUGO', data: b64(d.poznamka) } }],
      });
      await pamet?.vlozit({ patient, vysetreni: d.vysetreni, druh: 'poznamka_personalu', text: d.poznamka }).catch(() => undefined);
    }
    if (d.minule) {
      const kdy = den(dnes, d.minule.posunDni);
      const enc = await vytvor({
        resourceType: 'Encounter', status: 'finished', subject,
        class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB' },
        type: [{ coding: [{ system: HUGO_CS, code: d.vysetreni }], text: VYSETRENI_POPIS[d.vysetreni] }],
        period: { start: kdy.toISOString(), end: new Date(kdy.getTime() + 20 * 60_000).toISOString() },
      });
      for (const [kod, hodnota] of [['fear-before', d.minule.pred], ['fear-after', d.minule.po]] as const) {
        await vytvor({
          resourceType: 'Observation', status: 'final', subject, encounter: { reference: `Encounter/${enc}` },
          category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'survey' }] }],
          code: { coding: [{ system: HUGO_CS, code: kod }] }, effectiveDateTime: kdy.toISOString(), valueInteger: hodnota,
        });
      }
      await vytvor({
        resourceType: 'DocumentReference', status: 'current', subject, date: kdy.toISOString(),
        type: { coding: [{ system: HUGO_CS, code: 'predavaci-souhrn' }], text: 'Předávací souhrn HUGO' },
        content: [{ attachment: { contentType: 'text/plain; charset=utf-8', title: 'Předávací souhrn HUGO', data: b64(d.minule.souhrn) } }],
        context: { encounter: [{ reference: `Encounter/${enc}` }] },
      });
      souhrnu++;
      await pamet?.vlozit({ patient, encounter: enc, vysetreni: d.vysetreni, druh: 'souhrn', text: d.minule.souhrn, vytvoreno: kdy.toISOString() }).catch(() => undefined);
      for (const veta of coPomohlo(d.minule.souhrn)) {
        await pamet?.vlozit({ patient, encounter: enc, vysetreni: d.vysetreni, druh: 'co_pomohlo', text: veta, vytvoreno: kdy.toISOString() }).catch(() => undefined);
      }
    }
  }

  // anonymní děti: jen věk, vyšetření a čísla (Účinek Huga) + co pomohlo (vektorové hledání)
  for (const [i, [vys, vek, pred, po, text]] of OSTATNI.entries()) {
    const kdy = den(dnes, -(3 + i * 4));
    const enc = await vytvor({
      resourceType: 'Encounter', status: 'finished',
      class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB' },
      type: [{ coding: [{ system: HUGO_CS, code: vys }], text: VYSETRENI_POPIS[vys] }],
      period: { start: kdy.toISOString(), end: new Date(kdy.getTime() + 15 * 60_000).toISOString() },
    });
    for (const [kod, hodnota] of [['fear-before', pred], ['fear-after', po]] as const) {
      await vytvor({
        resourceType: 'Observation', status: 'final', encounter: { reference: `Encounter/${enc}` },
        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'survey' }] }],
        code: { coding: [{ system: HUGO_CS, code: kod }] }, effectiveDateTime: kdy.toISOString(), valueInteger: hodnota,
      });
    }
    const souhrn = `1. Dítě: ${vek} let, ${VYSETRENI_POPIS[vys].toLowerCase()}.\n2. Strach a co pomohlo: před ${pred}, po ${po}. ${text}\n3. Pozor: bez zvláštností.`;
    await vytvor({
      resourceType: 'DocumentReference', status: 'current', date: kdy.toISOString(),
      type: { coding: [{ system: HUGO_CS, code: 'predavaci-souhrn' }], text: 'Předávací souhrn HUGO' },
      content: [{ attachment: { contentType: 'text/plain; charset=utf-8', title: 'Předávací souhrn HUGO', data: b64(souhrn) } }],
      context: { encounter: [{ reference: `Encounter/${enc}` }] },
    });
    souhrnu++;
    await pamet?.vlozit({ patient: `anon-${i + 1}`, encounter: enc, vysetreni: vys, druh: 'co_pomohlo', text: `${vek} let, ${VYSETRENI_POPIS[vys].toLowerCase()}, strach ${pred}→${po}: ${text}`, vytvoreno: kdy.toISOString() }).catch(() => undefined);
  }

  return { pacientu: DETI.length, souhrnu };
}
