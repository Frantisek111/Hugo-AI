import { describe, expect, it, vi } from 'vitest';
import { HUGO_CS } from '../../shared/iris.js';
import type { FhirKlient, Zdroj } from './fhir.js';
import { bezPacientu, DotazPacienta, vyhledatPacienty } from './vyhledani.js';

const dnes = new Date('2026-03-16T17:00:00Z');
const p = (id: string, jmeno: string, birthDate = '2019-03-16'): Zdroj => ({
  resourceType: 'Patient', id, birthDate, name: [{ given: [jmeno], family: 'Nezobrazovat' }],
});
const pacient = p('P1', 'Žofie');
const subject = { reference: 'Patient/P1' };
const kod = (code: string) => ({ coding: [{ system: HUGO_CS, code }] });
const zadost = {
  resourceType: 'ServiceRequest', id: 'S1', status: 'active', intent: 'order', subject,
  occurrenceDateTime: '2026-03-15T23:15:00Z', code: kod('ekg'),
};
const souhrn = {
  resourceType: 'DocumentReference', id: 'D1', status: 'current', subject, type: kod('predavaci-souhrn'),
};
const z = (zaznamy: Zdroj[], dalsi = false) => ({ zaznamy, dalsi });

function nemocnice(deti: Zdroj[] = [pacient], zadosti: Zdroj[] = [], souhrny: Zdroj[] = []) {
  const hledatSoukrome = vi.fn<FhirKlient['hledatSoukrome']>(async (typ) =>
    z(typ === 'Patient' ? deti : typ === 'ServiceRequest' ? zadosti : souhrny));
  return { hledatSoukrome };
}

describe('Výslovné vyhledání dítěte na oddělení', () => {
  it('přijme jen křestní jméno a platné datum, odmítne vícenásobné dotazy', () => {
    expect(DotazPacienta.parse({ hledat: ' Žofie ' })).toEqual({ hledat: 'Žofie' });
    for (const dotaz of [
      { hledat: 'Eva,Jana' }, { hledat: 'A=B' }, { hledat: 'Eva Nováková' }, { hledat: 'x'.repeat(41) },
      { hledat: 'E', narozeni: '2026-02-29' }, { hledat: 'E', rodne_cislo: '1' },
    ]) expect(DotazPacienta.safeParse(dotaz).success).toBe(false);
  });

  it('mimo ukázku bez jména žádná data nehledá ani s vyplněným datem', async () => {
    const k = nemocnice();
    const dotaz = { hledat: '', narozeni: '2019-03-16' };
    expect(await vyhledatPacienty(k, dotaz, false, dnes)).toEqual(bezPacientu(true));
    expect(k.hledatSoukrome).not.toHaveBeenCalled();
    expect((await vyhledatPacienty(k, dotaz, true, dnes)).pacienti).toHaveLength(1);
  });

  it('omezuje výběr podle jména, data narození a stavu i při ignorování filtrů nemocnicí', async () => {
    const k = nemocnice([
      pacient, p('P2', 'Žofie', '2020-03-16'), p('P3', 'Jana'), { ...p('P4', 'Žofie'), active: false },
      { ...p('P5', 'Žofie'), deceasedBoolean: true },
    ], [zadost], [souhrn]);
    const v = await vyhledatPacienty(k, { hledat: 'zof', narozeni: '2019-03-16' }, false, dnes);
    expect(v.pacienti).toEqual([{
      id: 'P1', jmeno: 'Žofie', narozeni: '2019-03-16', vek: 7, vysetreni_dnes: 'ekg', vracejici: true, jazyk: '',
    }]);
    expect(k.hledatSoukrome.mock.calls[0][1]).toMatchObject({ given: 'zof', birthdate: '2019-03-16' });
    for (const [, dotaz] of k.hledatSoukrome.mock.calls.slice(1)) {
      expect(dotaz.subject).toBe('Patient/P1');
      expect(dotaz._elements).not.toMatch(/text|content|attachment/);
    }
    expect(JSON.stringify(v)).not.toContain('Nezobrazovat');
  });

  it('nerozlišuje dítě samotným číslem záznamu, nabídne jen rozlišitelné možnosti', async () => {
    const k = nemocnice([pacient, p('P2', 'zofie'), p('P3', 'Žofie', '2018-03-16')]);
    const vysledek = await vyhledatPacienty(k, { hledat: 'Ž' }, false, dnes);
    expect(vysledek.nejednoznacne).toBe(true);
    expect(vysledek.pacienti.map((d) => d.id)).toEqual(['P3']);
    expect(k.hledatSoukrome.mock.calls[1][1].subject).toBe('Patient/P3');
  });

  it('při neúplné nabídce žádá o upřesnění bez dalších dotazů', async () => {
    const k = nemocnice();
    k.hledatSoukrome.mockResolvedValueOnce(z([pacient], true));
    expect(await vyhledatPacienty(k, { hledat: 'Ž' }, false, dnes)).toEqual({ ...bezPacientu(true), dalsi: true });
    expect(k.hledatSoukrome).toHaveBeenCalledTimes(1);
  });

  it('nedoplňuje údaje z jiného dne, oddělené žádanky ani cizí záznamy', async () => {
    const cizi = { reference: 'Patient/P2' };
    const k = nemocnice([
      pacient,
    ], [
      ...[
        { occurrenceDateTime: '2026-03-16T23:15:00Z' }, { occurrenceDateTime: '2026-03-15' },
        { occurrenceDateTime: '2026-03-16T11:00:00' }, { occurrencePeriod: {} },
        { doNotPerform: true }, { intent: 'plan' }, { status: 'cancelled' }, { subject: cizi },
      ].map((udaje) => ({ ...zadost, ...udaje })),
    ], [{ ...souhrn, status: 'superseded' }, { ...souhrn, subject: cizi }]);
    const vysledek = await vyhledatPacienty(k, { hledat: 'Žof' }, false, dnes);
    expect(vysledek.pacienti[0].vysetreni_dnes).toBeUndefined();
    expect(vysledek.pacienti[0].vracejici).toBe(false);
  });

  it('při více žádankách, částečné odpovědi a výpadku nenabízí nepodložené údaje', async () => {
    const k = nemocnice([pacient], [zadost, { ...zadost, id: 'S2' }]);
    const hledat = async () => (await vyhledatPacienty(k, { hledat: 'Ž' }, false, dnes)).pacienti[0];
    expect((await hledat()).vysetreni_dnes).toBeUndefined();
    k.hledatSoukrome.mockResolvedValueOnce(z([pacient])).mockResolvedValueOnce(z([zadost], true))
      .mockRejectedValueOnce(new Error('záznam'));
    expect(await hledat()).toEqual({ id: 'P1', jmeno: 'Žofie', narozeni: '2019-03-16', vek: 7, vracejici: false, jazyk: '' });
  });
});
