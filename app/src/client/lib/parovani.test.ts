import { describe, expect, it } from 'vitest';
import type { Device, Snapshot } from '@shared/schema';
import type { SpojeniZarizeni } from '@shared/udalosti';
import type { Navsteva } from '@shared/vysetreni';
import { pohledZarizeni } from './zarizeni';
import {
  cilParovani, duvodOdparovani, duvodParovani, overitVyber, overitZadost, puvodniZaznam,
  puvodniZarizeniParovani, zadostParovani, ziveParovani, zmenenyCil,
} from './parovani';

const mac = '02:48:55:47:4F:01';
const nova = '02:48:55:47:4F:02';
const zadost = { mac: nova, od: '2026-01-02T03:04:05.001Z', ip: '192.0.2.1', fw: 'test', rssi: -50 };
const zaznam = { id: 'm', nazev: 'Běla', oddeleni: 'Dětské', umisteni: 'Pokoj 1', mac } as Device;
const offline = { pripojeno: false, stav: null, v_rozhovoru: false } as SpojeniZarizeni;
const cil = (spojeni: Partial<SpojeniZarizeni> = {}, data: Partial<Device> = {}) =>
  cilParovani(pohledZarizeni({ ...zaznam, ...data }, { spojeni: { m: { ...offline, ...spojeni } } }));
const volny = cilParovani(pohledZarizeni({ ...zaznam, id: 'volny' }, {}));

describe('Párování medvídků v Centru', () => {
  it('oddělí původní záznam od opraveného názvu a polohy a neposílá údaje dítěte', () => {
    const pred = { ...zaznam, nazev: ' Běla ', CHILD_NAME: 'Zorka', pamet: ['Údaj'] };
    const puvodni = { nazev: ' Běla ', oddeleni: 'Dětské', umisteni: 'Pokoj 1' };
    const po = { ...pred, nazev: ' Ela ', umisteni: ' Pokoj 2 ', oddeleni: 'Odběry' };
    const nove = { mac: nova, ceka_od: zadost.od, puvodni_mac: '', nazev: 'Ela', oddeleni: 'Odběry', umisteni: 'Pokoj 2' };
    expect(puvodniZarizeniParovani(pred)).toEqual(puvodni);
    expect(zadostParovani(zadost, null, po)).toEqual(nove);
    expect(zadostParovani(zadost, cil({}, pred), po)).toEqual({ ...nove, id: 'm', puvodni_mac: mac, puvodni });
    expect(zadostParovani(zadost, volny, po)).toEqual({
      ...nove, id: 'volny', puvodni: { ...puvodni, nazev: 'Běla' },
    });
    expect(overitVyber([volny, volny], nova, volny, [zadost])).toContain('změnil');
  });

  it('potřebuje úplný odemčený snímek, připojení a správce', () => {
    const stav = { navstevy: {}, spojeni: {}, cekajiciNaParovani: [zadost] } as Snapshot;
    expect(ziveParovani(stav, true, true)).toBe(true);
    expect(ziveParovani(stav, false, true)).toBe(false);
    expect(ziveParovani(stav, true, false)).toBe(false);
    for (const zmena of [{ zamceno: true }, { navstevy: undefined }, { spojeni: undefined }, { cekajiciNaParovani: undefined }]) {
      expect(ziveParovani({ ...stav, ...zmena }, true, true)).toBe(false);
    }
    expect(ziveParovani(null, true, true)).toBe(false);
  });

  it('stejná MAC po novém připojení je jiná žádost, změna síly signálu nevadí', () => {
    expect(overitZadost(zadost, [{ ...zadost, rssi: -80 }])).toBe('');
    expect(overitZadost(zadost, [])).toBeTruthy();
    expect(overitZadost(zadost, [zadost, zadost])).toBeTruthy();
    expect(overitZadost(zadost, [{ ...zadost, mac }])).toBeTruthy();
    expect(overitZadost(zadost, [{ ...zadost, od: '2026-01-02T03:04:05.002Z' }])).toBeTruthy();
    for (const chybna of [{ ...zadost, mac: '' }, { ...zadost, od: '' }]) {
      expect(overitZadost(chybna, [chybna])).toBeTruthy();
    }
  });

  it('rozliší offline párování od staré adresy v YAML a dovolí nové i existující záznamy', () => {
    expect(puvodniZaznam([volny], mac)).toBeUndefined();
    expect(duvodOdparovani(volny, [])).toBeTruthy();
    expect(overitVyber([volny], nova, null, [zadost])).toBe('');
    expect(overitVyber([volny], nova, volny, [zadost])).toBe('');
    expect(puvodniZaznam([volny, cil()], mac.toLowerCase())).toEqual(cil());
    expect(duvodOdparovani(cil(), [])).toBe('');
    expect(duvodParovani(cil(), nova, [zadost])).toBe('');
    expect(duvodParovani(cil({}, { mac: '' }), nova, [])).toBeTruthy();
  });

  it('nedovolí přesunout připojeného ani nahradit nebo odpárovat medvídka čekajícího na obnovu', () => {
    const pripojen = cil({ pripojeno: true, stav: 'klid' });
    expect(duvodParovani(pripojen, nova, [])).toBeTruthy();
    expect(duvodOdparovani(pripojen, [])).toBe('');
    expect(duvodOdparovani(cil({ pripojeno: true }), [])).toBeTruthy();
    const obnova = [{ ...zadost, mac }];
    expect(duvodOdparovani(cil(), obnova)).toBeTruthy();
    expect(duvodParovani(cil(), nova, obnova)).toBeTruthy();
    expect(duvodParovani(cil(), mac, obnova)).toBe('');
  });

  it('aktivní návštěva nebo jakékoli údaje dítěte brání i obnově', () => {
    const navstevy = { m: { id: 'n', zarizeni: 'm' } as Navsteva };
    const navsteva = cilParovani(pohledZarizeni(zaznam, { spojeni: { m: offline }, navstevy }));
    const data = [{ CHILD_NAME: 'Ema' }, { CHILD_AGE: '7' }, { pamet: ['Ahoj'] }, { pas: true }];
    for (const c of [navsteva, ...data.map((d) => cil({}, d))]) {
      expect(duvodParovani(c, mac, [])).toContain('vraťte');
      expect(duvodParovani(c, nova, [])).toBeTruthy();
      expect(duvodOdparovani(c, [])).toBeTruthy();
    }
  });

  it.each(['mluví', 'přemýšlí', 'poslouchá', 'klid'])('chrání rozhovor i po výpadku ve stavu %s', (stav) => {
    const m = cil({ stav, v_rozhovoru: stav === 'klid' });
    expect(duvodParovani(m, mac, [])).toContain('rozhovoru');
    expect(duvodOdparovani(m, [])).toContain('rozhovoru');
  });

  it.each(['vydat', 'odparovat', 'vratit'] as const)('při příkazu %s připouští jen obnovu vrácení pro stejnou MAC i id', (nepotvrzeno) => {
    const m = cil({ nepotvrzeno });
    const zaznamy = [m, volny];
    const ceka = [{ ...zadost, mac }];
    expect(duvodOdparovani(m, [])).toBeTruthy();
    expect(duvodParovani(m, nova, [])).toBeTruthy();
    expect(overitVyber(zaznamy, mac, null, ceka)).toBeTruthy();
    expect(overitVyber(zaznamy, mac, volny, ceka)).toBeTruthy();
    expect(overitVyber(zaznamy, mac, m, ceka) === '').toBe(nepotvrzeno === 'vratit');
    expect(overitVyber([m, { ...m, id: 'jiny' }], mac, m, ceka)).toBeTruthy();
  });

  it('přeruší potvrzení po změně cíle, nikoli při běžné aktualizaci času kontaktu', () => {
    const m = cil();
    expect(zmenenyCil(m, cil({ posledni_kontakt: zadost.od }))).toBe(false);
    expect(overitVyber([], nova, m, [])).toBeTruthy();
    for (const zmena of [
      { mac: nova }, { oddeleni: 'Jiné' }, { umisteni: '2' }, { nazev: 'Eda' }, { sparovany: false },
      { vydan: true }, { rozhovor: true }, { pripojen: true }, { ceka: 'vratit' as const },
    ]) {
      const zmeneny = { ...m, ...zmena };
      expect(zmenenyCil(m, zmeneny)).toBe(true);
      expect(overitVyber([zmeneny], nova, m, [])).toBeTruthy();
    }
  });
});
