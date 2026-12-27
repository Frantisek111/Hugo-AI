import { describe, expect, it } from 'vitest';
import type { Device } from '@shared/schema';
import type { SpojeniZarizeni } from '@shared/udalosti';
import type { Navsteva } from '@shared/vysetreni';
import { duvodNedostupnosti, klicPredani, lzeVydat, pohledZarizeni, probihaRozhovor } from './zarizeni';

const medvidek = { id: 'm', nazev: 'Běla', CHILD_NAME: '', CHILD_AGE: '' } as Device;
const klid = { pripojeno: true, stav: 'klid', v_rozhovoru: false } as SpojeniZarizeni;
const pohled = (zmena: Partial<SpojeniZarizeni>) =>
  pohledZarizeni(medvidek, { spojeni: { m: { ...klid, ...zmena } } });

describe('Vydání medvídka', () => {
  it('pro vrácení použije jen platné ověření vybraného medvídka ze stejného snímku', () => {
    const revize = 'ca'.repeat(32);
    const navstevy = { m: { id: 'puvodni' } as Navsteva };
    const vybrany = pohledZarizeni(medvidek, { navstevy, revize_vraceni: { m: revize, jiny: '01'.repeat(32) } });
    expect(vybrany).toMatchObject({ navstevaId: 'puvodni', revizeVraceni: revize });
    for (const m of ['', revize.toUpperCase(), revize + '1', revize.slice(1)]) {
      expect(pohledZarizeni(medvidek, { navstevy, revize_vraceni: { m, jiny: revize } }).revizeVraceni).toBeUndefined();
    }
    expect(pohledZarizeni(medvidek, { navstevy }).revizeVraceni).toBeUndefined();
    const novy = pohledZarizeni({ ...medvidek, mac: '02:00:00:00:00:02' }, { navstevy });
    expect(klicPredani(vybrany)).not.toBe(klicPredani(novy));
  });

  it('vyžaduje potvrzený klid a aktuální spojení medvídka', () => {
    expect(lzeVydat(pohled({}))).toBe(true);
    expect(lzeVydat(pohled({ pripojeno: false }))).toBe(false);
    expect(lzeVydat(pohledZarizeni(medvidek, {}))).toBe(false);
    expect(duvodNedostupnosti(pohled({}), false)).toBe('Čekám na spojení s Centrem');
  });

  it.each(['vydat', 'vratit', 'odparovat', 'ota'] as const)('nenabídne medvídka před potvrzením příkazu %s', (nepotvrzeno) => {
    for (const pripojeno of [true, false]) {
      const p = pohled({ nepotvrzeno, pripojeno });
      expect(lzeVydat(p)).toBe(false);
      expect(p.tone).toBe('warn');
      expect(p.stavText).toMatch(/^Čeká na/);
      expect(duvodNedostupnosti(p, true)).toBe(p.stavText);
    }
  });

  it.each([null, 'start', 'wifi', 'chyba', 'neznámý'])('nepovolí vydání při stavu %s', (stav) => {
    const p = pohled({ stav });
    expect(lzeVydat(p)).toBe(false);
    expect(probihaRozhovor(p)).toBe(false);
  });

  it.each(['mluví', 'poslouchá', 'přemýšlí', 'klid'])('rozpozná rozhovor i při stavu %s', (stav) => {
    const p = pohled({ stav, v_rozhovoru: stav === 'klid' });
    expect(lzeVydat(p)).toBe(false);
    expect(probihaRozhovor(p)).toBe(true);
    expect(duvodNedostupnosti(p, true)).toBe('Probíhá rozhovor');
  });

  it('medvídek v klidu může mít aktivní návštěvu nebo dosud obsahovat údaje dítěte', () => {
    const spojeni = { m: klid };
    const navstevy = { m: { id: 'n', zarizeni: 'm' } as Navsteva };
    expect(lzeVydat(pohledZarizeni(medvidek, { spojeni, navstevy }))).toBe(false);
    for (const data of [{ CHILD_NAME: 'Ema' }, { CHILD_AGE: '7' }, { pamet: ['Ahoj'] }, { pas: true }]) {
      expect(lzeVydat(pohledZarizeni({ ...medvidek, ...data }, { spojeni }))).toBe(false);
    }
  });
});
