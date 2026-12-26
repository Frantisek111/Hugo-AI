import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HUGO_CS, PROFIL_MAX } from '../../shared/iris.js';
import * as secrets from '../secrets.js';
import { FhirKlient, type Zdroj } from './fhir.js';
import { historieZFhir, nactiPodklady, pacientZFhir, sestavitProfil } from './profil.js';
import type { VektorovaPamet } from './vektory.js';

const model = vi.hoisted(() => vi.fn());
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: model }; } }));

const ref = (reference: string) => ({ reference });
const kod = (code: string) => ({ coding: [{ system: HUGO_CS, code }] });
const subject = ref('Patient/P1');
const cizi = ref('Patient/P2');
const pacient: Zdroj = {
  resourceType: 'Patient', id: 'P1', name: [{ given: ['Ema'], text: 'Ema Příjmení' }], birthDate: '2021-03-20',
  communication: [{ language: { coding: [{ code: 'cs-CZ' }] } }], gender: 'female',
};
const demo = { ...pacient, meta: { tag: kod('demo').coding } };
const navsteva: Zdroj = {
  resourceType: 'Encounter', id: 'E1', subject, status: 'finished',
  type: [kod('odber')], period: { start: '2026-03-01T10:00:00Z' },
};
const obava: Zdroj = {
  resourceType: 'Observation', status: 'final', subject, encounter: ref('Encounter/E1'),
  code: kod('fear-before'), valueInteger: 4,
};
const zadost = (typ: string): Zdroj => ({ resourceType: 'ServiceRequest', status: 'active', subject, code: kod(typ), intent: 'order', occurrenceDateTime: '2026-03-16' });
const doprovod = (text: string): Zdroj => ({ resourceType: 'RelatedPerson', active: true, patient: subject, relationship: [{ text }] });
const dokument = (text: string, souhrn = true): Zdroj => ({
  resourceType: 'DocumentReference', status: 'current', subject, type: kod(souhrn ? 'predavaci-souhrn' : 'poznamky-personalu'),
  content: [{ attachment: { data: Buffer.from(text).toString('base64') } }],
  ...(souhrn ? { context: { encounter: [ref('Encounter/E1')] } } : {}),
});

/** Záměrně ignoruje filtry serveru, žádný dotaz nemůže odejít do nemocnice. */
function fhir(radky: Zdroj[], p = pacient) {
  const klient = new FhirKlient(() => { throw new Error('Pouze umělá data'); }, vi.fn());
  vi.spyOn(klient, 'hledatSoukrome').mockImplementation(async (typ) => ({
    zaznamy: typ === 'Patient' ? [p] : radky.filter((z) => z.resourceType === typ), dalsi: false,
  }));
  return klient;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-16T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  model.mockReset();
});

describe('Vazby nemocničních záznamů', () => {
  it.each([
    { id: 'P2' }, { resourceType: 'RelatedPerson' }, { active: false }, { deceasedBoolean: true },
    { deceasedDateTime: '2025-03-20' }, { birthDate: '2999-01-01' }, { birthDate: '1990-01-01' },
    { birthDate: '2020-03' }, { birthDate: undefined }, { name: [{ text: 'Pouze celý záznam' }] },
    { name: [{ given: ['Anna'] }, { given: ['Marie'] }] },
  ])('před čtením profilu i historie znovu ověří dítě bez údajů v chybě (%#)', async (zmena) => {
    const klient = fhir([], { ...pacient, ...zmena });
    const chyba = { statusCode: 409, message: 'Vybrané dítě se nepodařilo ověřit. Vyberte je znovu.' };
    await expect(nactiPodklady(klient, null, 'P1')).rejects.toMatchObject(chyba);
    await expect(historieZFhir(klient, 'P1')).rejects.toMatchObject(chyba);
    expect(vi.mocked(klient.hledatSoukrome).mock.calls.map(([typ]) => typ)).toEqual(['Patient', 'Patient']);
  });

  it('pro profil i seznam zvolí stejné aktuální jméno bez příjmení a data narození v návrhu', async () => {
    const p = {
      ...pacient, name: [
        { use: 'old', given: ['Původní'] },
        { use: 'official', given: ['Anna-Marie'], family: 'Rodina', text: 'Výsledek 42' },
      ],
    };
    const podklady = await nactiPodklady(fhir([], p), null, 'P1');
    expect(podklady.pacient.jmeno).toBe(pacientZFhir(p).jmeno);
    expect(podklady.pacient.narozeni).toBeNull();
    const navrh = await sestavitProfil(podklady);
    expect(navrh.text).toContain('Anna-Marie');
    expect(navrh.text).not.toMatch(/Rodina|Výsledek|Původní|2021-03/);
  });

  it('po devatenáctých narozeninách nestačí předchozí úspěšné načtení', async () => {
    const klient = fhir([], { ...pacient, birthDate: '2007-03-17' });
    vi.setSystemTime(new Date('2026-03-16T22:59:59.999Z'));
    expect((await nactiPodklady(klient, null, 'P1')).pacient.vek).toBe(18);
    vi.mocked(klient.hledatSoukrome).mockClear();
    vi.setSystemTime(new Date('2026-03-16T23:00:00.000Z'));
    await expect(nactiPodklady(klient, null, 'P1')).rejects.toMatchObject({ statusCode: 409 });
    expect(vi.mocked(klient.hledatSoukrome).mock.calls.map(([typ]) => typ)).toEqual(['Patient']);
  });

  it('ověřuje pacienta i konkrétní návštěvu u každého měření a souhrnu', async () => {
    const klient = fhir([
      navsteva, { ...navsteva, id: 'E2', subject: cizi }, { ...navsteva, id: 'E3', status: 'in-progress' },
      obava, { ...obava, code: kod('fear-after'), valueInteger: 0 },
      ...[cizi, undefined, ref('Person/P1'), ref('Patient/P1/extra')].map((s) => ({ ...obava, subject: s, valueInteger: 1 })),
      ...['Encounter/E2', 'Encounter/E3', 'Encounter/E1/extra', 'Patient/E1'].map((r) => ({ ...obava, encounter: ref(r), valueInteger: 2 })),
      { ...obava, status: 'entered-in-error', valueInteger: 1 }, { ...obava, valueInteger: 88 }, { ...obava, valueInteger: 1.5 },
      dokument('Vlastní souhrn'), { ...dokument('Cizí souhrn'), subject: cizi },
      { ...dokument('Bez pacienta'), subject: undefined },
      { ...dokument('Nejasný souhrn'), context: { encounter: [ref('Encounter/E1'), ref('Encounter/E2')] } },
      { ...dokument('Jiný typ'), context: { encounter: [ref('Patient/E1')] } },
    ]);
    expect(await historieZFhir(klient, 'P1')).toEqual([{
      encounter: 'E1', datum: '2026-03-01T10:00:00Z', vysetreni: 'odber',
      strach_pred: 4, strach_po: 0, souhrn: 'Vlastní souhrn',
    }]);
  });

  it('bere pouze aktivní žádanky a známé vztahy správného dítěte, bez převzetí cizího textu', async () => {
    const klient = fhir([
      { ...zadost('odber'), subject: cizi }, { ...zadost('jine'), status: 'cancelled' },
      zadost('ekg'), { ...doprovod('tatínek'), patient: cizi }, doprovod('výsledek 99'), doprovod('babička'),
    ], demo);
    const p = await nactiPodklady(klient, null, 'P1');
    expect(p).toMatchObject({ vysetreni: 'ekg', doprovod: 'babička' });
    expect(p.zdroje.map((z) => z.typ)).toEqual(['Patient', 'ServiceRequest', 'RelatedPerson']);
    expect((await sestavitProfil(p)).text).toContain('Dnes EKG, je s ní babička.');
  });

  it('nepřebírá budoucí ani zamítnuté žádanky a nevybírá jeden z více doprovodů', async () => {
    const klient = fhir([
      { ...zadost('odber'), occurrenceDateTime: '2026-03-17' }, { ...zadost('odber'), doNotPerform: true },
      doprovod('tatínek'), doprovod('babička'),
    ], demo);
    const p = await nactiPodklady(klient, null, 'P1');
    expect(p).toMatchObject({ vysetreni: '', doprovod: null });
    expect(p.zdroje.map((z) => z.typ)).toEqual(['Patient']);
  });

  it('volba personálu má přednost, bez ní při více žádankách nevybírá první ani nevymýšlí odběr', async () => {
    const klient = fhir([zadost('odber'), zadost('ekg')]);
    const p = await nactiPodklady(klient, null, 'P1', 'uzv');
    expect(klient.hledatSoukrome).not.toHaveBeenCalledWith('ServiceRequest', expect.anything());
    expect(p.vysetreni).toBe('uzv');
    expect(p.zdroje.map((z) => z.typ)).not.toContain('ServiceRequest');
    expect((await sestavitProfil(p)).text).toContain('Dnes echo srdíčka.');
    expect((await nactiPodklady(klient, null, 'P1', 'ekg')).vysetreni).toBe('ekg');
    expect((await nactiPodklady(klient, null, 'P1')).vysetreni).toBe('');
    expect((await nactiPodklady(fhir([zadost('ekg'), zadost('neznámé')]), null, 'P1')).vysetreni).toBe('');
    expect((await nactiPodklady(fhir([zadost('odber')]), null, 'P1', '')).vysetreni).toBe('');
    expect((await sestavitProfil(await nactiPodklady(fhir([]), null, 'P1'))).text).not.toContain('odběr');
    await expect(nactiPodklady(klient, null, 'P1', 'výsledek')).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Návrh pro Huga bez cizích zpráv', () => {
  it('v produkci nečte dokumenty, vektory ani klíč k AI, i když je AI povolena a pacient je označen jako ukázka', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('HUGO_AI_ALLOWED', '1');
    const klic = vi.spyOn(secrets, 'getSecret').mockReturnValue('zkouska');
    const pamet = { hledat: vi.fn() };
    const klient = fhir([navsteva, obava, zadost('ekg'), doprovod('maminka'), dokument('Diagnóza'), dokument('Výsledek', false)], demo);
    const p = await nactiPodklady(klient, pamet as unknown as VektorovaPamet, 'P1');
    expect(klient.hledatSoukrome).not.toHaveBeenCalledWith('DocumentReference', expect.anything());
    expect(klient.hledatSoukrome).not.toHaveBeenCalledWith('RelatedPerson', expect.anything());
    expect(p.doprovod).toBeNull();
    expect(pamet.hledat).not.toHaveBeenCalled();
    expect(p.pacient.narozeni).toBeNull();
    expect(p.navstevy[0].souhrn).toBeNull();
    const navrh = await sestavitProfil(p);
    expect(navrh.zpusob).toBe('sablona');
    expect(navrh.text).toContain('Dnes EKG.');
    expect(navrh.text).toContain('se bála na 4/5');
    expect(navrh.text).toContain('Nabídni dítěti krátkou pohádku.');
    expect(navrh.text.length).toBeLessThanOrEqual(PROFIL_MAX);
    expect(JSON.stringify(navrh)).not.toMatch(/Příjmení|2021-03|Diagnóza|Výsledek|P1|E1/);
    const ciziText = 'JinýPacient, diagnóza, léky a výsledek 999.';
    const stare = {
      ...p, demo: true, doprovod: 'babička', poznamky: [ciziText], nefungovalo: [ciziText], podobneFraze: [ciziText],
      podobne: [{ patient: 'P2', druh: 'co_pomohlo', text: ciziText, vysetreni: 'ekg', skore: 1 }],
      navstevy: [{ ...p.navstevy[0], souhrn: 'Pomohla ' + ciziText }],
      zdroje: [{ typ: 'vektor', popis: ciziText }, { typ: 'Patient', popis: ciziText, id: 'P2' }],
    };
    const znovu = await sestavitProfil(stare, { apiKey: 'zkouska' });
    expect(znovu.text).toBe(navrh.text);
    expect(znovu.zdroje).toEqual([{ typ: 'Patient', popis: 'Údaje dítěte' }]);
    expect(klic).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });

  it('neodhaduje jazyk, doprovod ani rod z křestního jména a nenačítá příbuzné', async () => {
    const klient = fhir([doprovod('babička'), obava, navsteva], { ...pacient, communication: undefined, gender: undefined });
    const podklady = await nactiPodklady(klient, null, 'P1');
    expect(klient.hledatSoukrome).not.toHaveBeenCalledWith('RelatedPerson', expect.anything());
    expect(podklady.pacient.jazyk).toBe('');
    const navrh = await sestavitProfil(podklady);
    expect(navrh.text).toContain('byl strach před vyšetřením');
    expect(navrh.text).not.toMatch(/mluví|babička|bála/);
    const rec = (code: string, preferred?: boolean) => ({ language: { coding: [{ code }] }, preferred });
    expect(pacientZFhir({ ...pacient, communication: [rec('uk'), rec('en')] }).jazyk).toBe('');
    expect(pacientZFhir({ ...pacient, communication: [rec('uk'), rec('sk', true)] }).jazyk).toBe('sk');
  });

  it('u starších podkladů bez jména a věku nepřenese volný text ze jména, jazyka, doprovodu ani vyšetření', async () => {
    const p = await nactiPodklady(fhir([doprovod('Výsledek 999')]), null, 'P1');
    const starsi = pacientZFhir({
      ...pacient, birthDate: undefined, name: [{ text: 'Výsledek 999' }], communication: [{ language: { coding: [{ code: 'xx' }] } }],
    });
    expect(starsi).toMatchObject({ jmeno: 'Dítě', vek: null, narozeni: null });
    const navrh = await sestavitProfil({ ...p, pacient: starsi, vysetreni: 'Výsledek 999', nefungovalo: ['Výsledek 999'] });
    expect(navrh.text).toMatch(/^Nabídni dítěti/);
    expect(navrh.text).not.toMatch(/999|Výsledek|xx/);
  });

  it('v ukázce filtruje cizí poznámky a přijme od modelu jen volbu hotové české pomůcky', async () => {
    const klient = fhir([
      { ...dokument('Miluje kočky.', false), subject: cizi },
      dokument('Ráda kreslí koně. Výsledek 999.', false), dokument('Pomohla léčba.'),
    ], demo);
    const p = await nactiPodklady(klient, null, 'P1');
    expect(p.poznamky).toEqual(['Ráda kreslí koně. Výsledek 999.']);
    model.mockResolvedValueOnce({ content: [{ type: 'text', text: '2' }] });
    const navrh = await sestavitProfil(p, { apiKey: 'zkouska' });
    expect(navrh.zpusob).toBe('claude');
    expect(navrh.text).toContain('Ráda kreslí koně.');
    expect(navrh.text).toContain('počítat do pěti');
    expect(JSON.stringify(model.mock.calls)).not.toMatch(/Ema|999|P1|koně|kočky/);
    model.mockResolvedValueOnce({ content: [{ type: 'text', text: 'Výsledek 999.' }] });
    const zaloha = await sestavitProfil(p, { apiKey: 'zkouska' });
    expect(zaloha.zpusob).toBe('sablona');
    expect(navrh.text + zaloha.text).not.toMatch(/999|kočky|léčba/);
  });
});
