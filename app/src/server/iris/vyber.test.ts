import { describe, expect, it } from 'vitest';
import type { PacientFhir } from '../../shared/iris.js';
import { vytvoritRodice } from '../rodic/index.js';
import { testovaciServer } from '../routes/testovaci-server.js';
import { requireUzivatel } from '../ucty/pristup.js';
import { VyberPacienta } from './vyber.js';

const cfg = { zapnuto: true, oddeleni: 'Odběry' };
const dite: PacientFhir = { id: 'p-123', jmeno: 'Tereza', vek: 7, narozeni: null, jazyk: 'cs', vracejici: false };
const udaje = { fhir_patient: dite.id, jmeno: dite.jmeno, vek: '7', vysetreni: 'odber' };

describe('Soukromá vazba na původní záznam FHIR', () => {
  const zdroj = { ...cfg, fhirUrl: 'https://nemocnice.example/fhir/r4', user: 'ucet', pass: 'test-heslo' };
  const pacient = { ...dite, narozeni: '2019-01-01' };
  const overit = (v: VyberPacienta) => v.overit('s', pacient.id, pacient.jmeno, '7', cfg.oddeleni);

  it('váže se k jedné nabídce, nezveřejní ji a neprodlužuje platnost relace', () => {
    let cas = 0;
    const vyber = new VyberPacienta(zdroj, () => cas);
    expect(vyber.nabidnout('s', [pacient])).toEqual([{ ...pacient, oddeleni: cfg.oddeleni }]);
    const prvni = overit(vyber);
    expect(prvni).toBeTruthy();
    for (const udaj of [pacient.id, pacient.jmeno, pacient.narozeni, zdroj.fhirUrl, zdroj.user, zdroj.pass, cfg.oddeleni]) {
      expect(prvni).not.toContain(udaj);
    }
    expect(overit(vyber)).toBe(prvni);
    vyber.nabidnout('s', [pacient]);
    expect(overit(vyber)).not.toBe(prvni);
    cas += 15 * 60_000;
    expect(() => overit(vyber)).toThrow(/ověřit/);
    expect(vyber.souhlasi(prvni, pacient.id, pacient)).toBe(true);
    expect(() => vyber.overitCteni('s', pacient)).toThrow(/ověřit/);
  });

  it('před čtením vyžaduje stejný zdroj, režim, oddělení a ID, po čtení i přesné datum, jméno a věk', () => {
    const nastaveni = { ...zdroj };
    const vyber = new VyberPacienta(nastaveni);
    vyber.nabidnout('s', [pacient]);
    const vazba = overit(vyber);
    nastaveni.fhirUrl += '/jiny';
    expect(vyber.nabidnut('s', pacient.id)).toBe(false);
    expect(() => overit(vyber)).toThrow(/ověřit/);
    for (const zmena of [nastaveni, { zapnuto: false }, { demo: true }, { oddeleni: 'EKG' }, { oddeleni: undefined }]) {
      expect(new VyberPacienta({ ...zdroj, ...zmena }).souhlasi(vazba, pacient.id)).toBe(false);
    }
    const poZmeneHesla = { ...zdroj, demo: false, pass: 'nove-heslo', user: 'jiny-ucet' };
    const znovu = new VyberPacienta(poZmeneHesla);
    expect(znovu.souhlasi(vazba, pacient.id)).toBe(true);
    expect(znovu.souhlasi(vazba, 'jine-id')).toBe(false);
    expect(znovu.souhlasi(vazba, pacient.id, pacient)).toBe(true);
    for (const zmena of [{ id: 'jine-id' }, { narozeni: '2019-01-02' }, { narozeni: null },
      { jmeno: 'Tereza-Marie' }, { vek: 8 }, { oddeleni: 'EKG' }]) {
      expect(znovu.souhlasi(vazba, pacient.id, { ...pacient, ...zmena })).toBe(false);
    }
    for (const spatna of [undefined, '', 'v1.', vazba + 'x', vazba?.replace(/^v1/, 'v2'), vazba?.replace(/\.[a-f0-9]{64}\./, '.' + '0'.repeat(64) + '.')]) {
      expect(znovu.souhlasi(spatna, pacient.id)).toBe(false);
    }
    expect(znovu.nabidnut('s', pacient.id)).toBe(false);
  });

  it('bez adresy nebo dne narození neumí návštěva potvrdit shodu', () => {
    const neuplny = new VyberPacienta(cfg);
    neuplny.nabidnout('s', [pacient]);
    expect(overit(neuplny)).toBeUndefined();
    const vyber = new VyberPacienta(zdroj);
    vyber.nabidnout('s', [dite]);
    expect(overit(vyber)).toBeUndefined();
    expect(vyber.souhlasi(undefined, pacient.id, pacient)).toBe(false);
    vyber.nabidnout('s', [pacient]);
    expect(vyber.nabidnout('s', [{ ...pacient, narozeni: '2019-02-29' }])).toEqual([]);
    expect(() => overit(vyber)).toThrow(/ověřit/);
  });
});

describe('Výběr z nemocničního systému', () => {
  it('platí ve stejné relaci jen pro zobrazené údaje, oddělení a omezenou dobu', () => {
    let cas = 0;
    const vyber = new VyberPacienta(cfg, () => cas);
    expect(vyber.nabidnout(undefined, [dite])).toEqual([]);
    expect(vyber.nabidnout('s', [dite, { ...dite, id: 'mimo-vek', vek: 22 }])).toEqual([{ ...dite, oddeleni: cfg.oddeleni }]);
    expect(vyber.nabidnut('s', dite.id)).toBe(true);
    expect(vyber.nabidnut('t', dite.id)).toBe(false);
    const overit = () => vyber.overit('s', dite.id, 'Tereza', '7', 'Odběry');
    expect(overit).not.toThrow();
    expect(() => vyber.overit('t', dite.id, 'Tereza', '7', 'Odběry')).toThrow(/ověřit/);
    expect(() => vyber.overit('s', dite.id, 'Tereza', '7', 'EKG')).toThrow(/ověřit/);
    vyber.nabidnout('s', [{ ...dite, vek: null }]);
    expect(overit).toThrow(/ověřit/);
    expect(() => vyber.overit('s', dite.id, 'Tereza', '', 'Odběry')).not.toThrow();
    vyber.nabidnout('s', [dite]);
    cas += 15 * 60_000;
    expect(vyber.nabidnut('s', dite.id)).toBe(false);
    expect(overit).toThrow(/ověřit/);
    const vypnuto = new VyberPacienta({ zapnuto: false });
    expect(vypnuto.nabidnout('s', [dite])).toEqual([]);
    expect(() => vypnuto.overit('s', dite.id, 'Tereza', '7', 'Odběry')).toThrow(/ověřit/);
  });

  it('ruší i dřívější oprávnění při duplicitě nebo změně data narození ve stejném roce', () => {
    const vyber = new VyberPacienta(cfg);
    const prvni = { ...dite, narozeni: '2019-01-01' };
    vyber.nabidnout('s', [prvni]);
    expect(() => vyber.overitCteni('s', prvni)).not.toThrow();
    expect(() => vyber.overitCteni('s', { ...prvni, narozeni: '2019-01-02' })).toThrow(/ověřit/);
    expect(vyber.nabidnut('s', dite.id)).toBe(false);
    vyber.nabidnout('s', [prvni]);
    expect(vyber.nabidnout('s', [prvni, { ...prvni, jmeno: 'Tereza-Marie' }])).toEqual([]);
    expect(vyber.nabidnut('s', dite.id)).toBe(false);
  });

  it('čekající návštěvu smí převzít kolegyně, nový odkaz na pacienta musí ověřit ve své relaci', async () => {
    const vyberPacienta = new VyberPacienta(cfg);
    const s = await testovaciServer({ volny: true, vyberPacienta });
    const rodice = vytvoritRodice({
      kniha: s.navstevy, dataDir: s.dir, upozorneni: () => [], spojeni: () => undefined,
      posliConfig: () => false, verejnaUrl: () => '', vyberPacienta,
    });
    try {
      s.link.pripojene.add('hugo-01');
      await s.app.register(rodice.sestraRoutes);
      s.app.get('/nabidka', { onRequest: requireUzivatel }, async (r) => vyberPacienta.nabidnout(r.relaceId, [dite]));
      const post = (url: string, payload: object, headers = s.sestra) => s.app.inject({ method: 'POST', url, headers, payload });
      const vydat = '/api/zarizeni/hugo-01/vydat';
      const predani = { ...udaje, zacit: false };
      const navstevy = '/api/navstevy';
      expect((await post(vydat, predani)).statusCode).toBe(409);
      const seznam = await s.app.inject({ method: 'GET', url: '/nabidka', headers: s.sestra });
      expect(seznam.json()).toMatchObject([{ id: dite.id, oddeleni: cfg.oddeleni }]);
      expect((await post(vydat, { ...predani, vek: '6' })).statusCode).toBe(409);
      expect((await post(vydat, predani, s.spravce)).statusCode).toBe(409);
      expect((await post(navstevy, { ...udaje, oddeleni: 'EKG' })).statusCode).toBe(409);
      expect((await post(navstevy, { ...udaje, oddeleni: 'Odběry', jmeno: 'Jana' })).statusCode).toBe(409);
      expect(s.navstevy.vse()).toEqual([]);
      expect(s.link.prikazy).toEqual([]);
      const nova = await post(navstevy, { ...udaje, oddeleni: 'Odběry' });
      expect(nova.statusCode).toBe(200);
      expect((await post(vydat, { ...predani, navsteva: nova.json().id }, s.spravce)).statusCode).toBe(200);
      expect(s.navstevy.aktivni('hugo-01')).toMatchObject({ id: nova.json().id, fhir_patient: dite.id });
    } finally {
      rodice.zastavit();
      await s.app.close();
    }
  });
});
