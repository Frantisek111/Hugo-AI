import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { HUGO_CS } from '../../shared/iris.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { FhirKlient, type Zdroj } from './fhir.js';
import { naplnitDemoData } from './seed.js';
import { FhirSync } from './sync.js';
import { ucinekZFhir } from './ucinek.js';

const ref = (reference: string) => ({ reference });
const kod = (code: string, system = HUGO_CS) => ({ coding: [{ system, code }] });
const tag = (k: string) => ({ tag: kod(k).coding });
const prazdny = { zdroj: 'fhir', deti: 0, vyresene_prosby: 7, podle_vysetreni: [] };
const radek = (vysetreni: string, pocet: number, prumer_pred: number, prumer_po: number) =>
  ({ vysetreni, pocet, prumer_pred, prumer_po });

function par(id = 'E1', pred = 5, po = 0, vys = 'odber'): [Zdroj, Zdroj, Zdroj] {
  const subject = ref('Patient/P.staly-1');
  const o = { resourceType: 'Observation', status: 'final', subject, encounter: ref('Encounter/' + id) };
  return [
    { resourceType: 'Encounter', id, status: 'finished', subject, type: [kod(vys)] },
    { ...o, id: 'pred-' + id, code: kod('fear-before'), valueInteger: pred },
    { ...o, id: 'po-' + id, code: kod('fear-after'), valueInteger: po },
  ];
}

describe('Ověřená dvojice hodnocení strachu v IRIS', () => {
  const [navsteva, pred, po] = par();

  it('počítá návštěvy téhož dítěte zvlášť a před vážením nezaokrouhluje', () => {
    const vse = [
      ...par('A', 1, 0), ...par('B', 1, 1), ...par('C', 2, 1), ...par('D', 1, 1, 'ekg'),
      ...par('E', 5, 0).slice(0, 2), ...par('F', 5, 5).filter((_, i) => i !== 1),
    ];
    const puvodni = structuredClone(vse);
    const vysledek = ucinekZFhir(vse, 7);
    expect(vse).toEqual(puvodni);
    expect(vysledek).toEqual({
      zdroj: 'fhir', deti: 4, vyresene_prosby: 7,
      podle_vysetreni: [radek('odber', 3, 4 / 3, 2 / 3), radek('ekg', 1, 1, 1)],
    });
    const soucet = vysledek.podle_vysetreni.reduce((n, r) => n + r.prumer_pred! * r.pocet, 0);
    expect(soucet / vysledek.deti).toBe(1.25);
    expect(ucinekZFhir(vse.reverse(), 7)).toEqual(vysledek);
  });

  it('nepropojí neúplné návštěvy, chybějící či otevřený záznam ani cizí odkaz', () => {
    for (const vse of [
      [], [pred, po], [navsteva, po], [navsteva, pred], [{ ...navsteva, status: 'in-progress' }, pred, po],
      [{ ...navsteva, resourceType: 'Procedure' }, pred, po], [navsteva, pred, { ...po, resourceType: 'Patient' }],
    ]) expect(ucinekZFhir(vse, 7)).toEqual(prazdny);
    for (const encounter of [
      undefined, null, {}, ref('Encounter/E2'), ref('Patient/E1'), ref('Encounter/E1/_history/2'),
      ref('https://iris.invalid/Encounter/E1'), ref('Encounter/E1/'), { ...ref('Encounter/E1'), type: 'Device' },
    ]) expect(ucinekZFhir([navsteva, pred, { ...po, encounter }], 7)).toEqual(prazdny);
    for (const id of ['', '.', '..', 'x'.repeat(65), 'A/B', 'E?1']) {
      expect(ucinekZFhir(par(id), 7)).toEqual(prazdny);
    }
  });

  it('odmítne i shodné vadné odkazy na pacienta a jakýkoli nesoulad všech tří záznamů', () => {
    for (const subject of [
      null, undefined, {}, ref('Patient/'), ref('Patient/..'), ref('Patient/P_1'), ref('Patient/P1/_history/1'),
      ref('Person/P1'), ref('Patient/' + 'a'.repeat(65)), ref('https://iris.invalid/Patient/P1'),
    ]) expect(ucinekZFhir(par().map((z) => ({ ...z, subject })), 7)).toEqual(prazdny);
    for (const i of [0, 1, 2]) {
      const vse = par();
      vse[i].subject = ref('Patient/Jiny');
      expect(ucinekZFhir(vse, 7)).toEqual(prazdny);
      delete vse[i].subject;
      expect(ucinekZFhir(vse, 7)).toEqual(prazdny);
    }
  });

  it('započte anonymní záznamy pouze se stejnou značkou Huga a zcela chybějícím subjektem', () => {
    const vse = par();
    for (const z of vse) delete z.subject;
    expect(ucinekZFhir(vse, 7)).toEqual(prazdny);
    for (const z of vse) z.meta = tag('demo');
    expect(ucinekZFhir(vse, 7).deti).toBe(1);
    for (const zmena of [
      { subject: null }, { subject: {} }, { subject: undefined }, { subject: ref('Patient/P1') },
      { meta: undefined }, { meta: tag('hugo') }, { meta: tag('jine') },
      { meta: { tag: kod('demo', 'https://jiny.invalid').coding } },
      { meta: { tag: [...tag('hugo').tag, ...tag('demo').tag] } },
    ]) expect(ucinekZFhir([vse[0], vse[1], { ...vse[2], ...zmena }], 7)).toEqual(prazdny);
  });

  it('použije pouze jediný kód Huga a z odpovědi vynechá jména, identifikátory a neznámé výkony', () => {
    const cizi = kod('fear-after', 'https://jiny.invalid');
    const oba = { coding: [...kod('fear-before').coding, ...kod('fear-after').coding] };
    for (const code of [undefined, 'fear-after', {}, { coding: [null] }, cizi, kod('jiny'), oba]) {
      expect(ucinekZFhir([navsteva, pred, { ...po, code }], 7)).toEqual(prazdny);
    }
    for (const type of [null, [], [kod('')], [kod('constructor')], [kod('Pacient-Tajny')], [kod('odber'), kod('ekg')]]) {
      expect(ucinekZFhir([{ ...navsteva, type }, pred, po], 7)).toEqual(prazdny);
    }
    const preklad = { coding: [...cizi.coding, ...kod('fear-after').coding], text: 'Soukromý text' };
    expect(ucinekZFhir([{ ...navsteva, identifier: [{ value: 'skryte' }] }, pred, { ...po, code: preklad }], 7))
      .toEqual({ ...prazdny, deti: 1, podle_vysetreni: [radek('odber', 1, 5, 0)] });
  });

  it('vyžaduje konečné celé číslo od nuly do pěti a nepřipustí druhou hodnotu', () => {
    for (const zmena of [
      ...[null, undefined, true, '4', -1, 1.5, 6, NaN, Infinity].map((valueInteger) => ({ valueInteger })),
      ...[undefined, 'preliminary', 'amended', 'corrected', 'entered-in-error'].map((status) => ({ status })),
      { dataAbsentReason: kod('unknown') }, { valueString: '3' },
    ]) expect(ucinekZFhir([navsteva, { ...pred, ...zmena }, po], 7)).toEqual(prazdny);
  });

  it('nevybere vítěze mezi duplicitami ani podle pořadí výsledků', () => {
    for (const dalsi of [navsteva, { ...navsteva, status: 'cancelled' }, pred, po,
      { ...pred, id: 'druhy', valueInteger: 2 }, { ...po, id: 'jiny' }]) {
      const vse = [...par(), dalsi, ...par('E2', 1, 3, 'uzv')];
      const jediny = { ...prazdny, deti: 1, podle_vysetreni: [radek('uzv', 1, 1, 3)] };
      expect(ucinekZFhir(vse, 7)).toEqual(jediny);
      expect(ucinekZFhir(vse.reverse(), 7)).toEqual(jediny);
    }
    const druha = par('E2');
    druha[2].id = pred.id;
    expect(ucinekZFhir([...par(), ...druha], 7)).toEqual(prazdny);
  });

  it('nepočítá dvakrát stejnou návštěvu Centra uloženou pod dvěma identifikátory IRIS', () => {
    const a = par('E1');
    const b = par('E2');
    const spolecny = [{ system: HUGO_CS + '/navsteva', value: 'navsteva-42' }];
    a[0].identifier = spolecny;
    b[0].identifier = spolecny;
    expect(ucinekZFhir([...a, ...b], 7)).toEqual(prazdny);
    expect(ucinekZFhir([...b, ...a], 7)).toEqual(prazdny);
  });
});

/** Skutečné převody aplikace, veškeré čtení i zápis FHIR pouze v paměti. */
function fhir() {
  const zdroje: Zdroj[] = [];
  const klient = new FhirKlient(() => { throw new Error('Jen umělá data'); }, vi.fn());
  vi.spyOn(klient, 'hledat').mockResolvedValue([]);
  vi.spyOn(klient, 'vytvorit').mockImplementation(async (z) => {
    const ulozeny = { ...z, id: String(zdroje.length + 1) };
    zdroje.push(ulozeny);
    return ulozeny;
  });
  return { klient, zdroje };
}

describe('Data připravená Centrem', () => {
  const dnes = new Date('2026-03-16T12:00:00Z');

  it('zahrne dokončené návštěvy z fronty FHIR s pacientem i bez něj', async () => {
    const { klient, zdroje } = fhir();
    const navsteva: Navsteva = {
      id: 'A', zarizeni: 'hugo-01', nazev_zarizeni: 'Hugo', oddeleni: 'Odběry', umisteni: '', vysetreni: 'odber',
      jazyk: 'cs', dite_jmeno: 'Ema', dite_vek: '6', zacatek: '2026-03-16T09:00:00Z', konec: '2026-03-16T09:20:00Z',
      faze_aktualni: null, casova_osa: [], strach: { pred: 5, po: 0, behem: [] }, souhrn: null, anonymizovano: false,
    };
    const dataDir = mkdtempSync(join(tmpdir(), 'hugo-ucinek-'));
    const sync = new FhirSync({
      klient, dataDir, zacatekUkazky: Date.parse(navsteva.zacatek), now: () => dnes.getTime(), zapnuto: () => true, zarizeni: () => undefined, upozorneni: () => [],
      navstevy: () => [
        { ...navsteva, fhir_patient: 'P1' },
        { ...navsteva, id: 'B', fhir_patient: 'P1', strach: { pred: 3, po: 2, behem: [] } },
        { ...navsteva, id: 'C', vysetreni: 'ekg' },
        { ...navsteva, id: 'D', konec: null },
      ],
    });
    try {
      await sync.zpracovat();
      expect(sync.fronty().cekajici).toBe(0);
      expect(ucinekZFhir(zdroje, 7)).toEqual({
        ...prazdny, deti: 3, podle_vysetreni: [radek('odber', 2, 4, 1), radek('ekg', 1, 5, 0)],
      });
    } finally {
      sync.zastavit();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('z ukázkových dat spočítá jednu spojenou a osmnáct anonymních návštěv', async () => {
    const { klient, zdroje } = fhir();
    await naplnitDemoData(klient, null, dnes);
    expect(ucinekZFhir(zdroje, 0)).toEqual({
      zdroj: 'fhir', deti: 19, vyresene_prosby: 0,
      podle_vysetreni: [
        radek('odber', 9, 37 / 9, 15 / 9), radek('ekg', 5, 16 / 5, 4 / 5),
        radek('uzv', 4, 4, 1.5), radek('jine', 1, 4, 2),
      ],
    });
  });
});
