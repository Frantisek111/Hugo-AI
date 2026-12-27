import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { KnihaNavstev, NECINNOST_BEZ_VYDANI_MS, type ZarizeniNavstevy } from './kniha.js';

const START = Date.parse('2026-11-28T10:00:00.700Z');
const MIN = 60_000;
const HODINA = 60 * MIN;

const BRUNO: ZarizeniNavstevy = {
  zarizeni: 'hugo-01', nazev_zarizeni: 'Medvídek Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 12',
  vysetreni: 'odber', jazyk: 'cs',
};
const EMA = { ...BRUNO, dite_jmeno: 'Ema', dite_vek: '6' };
const SOUHRN = '1. Dítě: Ema, 6 let.\n2. Strach 4 → 1, pomohlo dýchání.\n3. Pozor: bojí se jehel.';

function nova(soubor = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-navstevy-')), 'navstevy.jsonl')) {
  const hodiny = { ted: START };
  const zmeny = { pocet: 0 };
  const kniha = new KnihaNavstev(soubor, () => hodiny.ted, () => { zmeny.pocet++; });
  const disk = () => (fs.existsSync(soubor) ? fs.readFileSync(soubor, 'utf8') : '');
  const znovu = () => new KnihaNavstev(soubor, () => hodiny.ted);
  return { kniha, hodiny, zmeny, soubor, disk, znovu };
}
const za = (t: ReturnType<typeof nova>, ms: number) => { t.hodiny.ted += ms; return t.hodiny.ted; };

it('před doplněním údajů rodiče omezí stav, čas a oddělení a vrátí nezávislou kopii', () => {
  const t = nova();
  const { kniha } = t;
  kniha.vydat(EMA);
  za(t, MIN);
  const druha = kniha.vydat({ ...EMA, zarizeni: 'hugo-02' });
  kniha.vydat({ ...EMA, zarizeni: 'hugo-03', oddeleni: 'EKG' });
  kniha.naplanovat({ jmeno: 'Iva', vek: '8', vysetreni: 'odber', oddeleni: 'Odběry' });
  const doplneno: string[] = [];
  kniha.nastavInfoRodic((id) => { doplneno.push(id); return undefined; });
  const vyber = kniha.vse('probiha', (n) => n.oddeleni === 'Odběry' && Date.parse(n.zacatek) >= START + MIN);
  expect(vyber.map((n) => n.id)).toEqual([druha.id]);
  expect(doplneno).toEqual([druha.id]);
  vyber[0].strach.pred = 5;
  expect(kniha.podleId(druha.id)?.strach.pred).toBeNull();
});

describe('Soukromá vazba návštěvy na pacienta', () => {
  const plan = { jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' } as const;
  const pacient = { ...EMA, fhir_patient: 'p-123' };

  it('přežije restart a předání bez přepsání, nevstoupí do žádného výstupu a končí přesně při retenci', () => {
    const t = nova();
    const ceka = t.kniha.naplanovat({ ...plan, fhir_patient: pacient.fhir_patient }, 'puvodni-otisk');
    const poRestartu = t.znovu();
    expect(poRestartu.vazba(ceka.id)).toBe('puvodni-otisk');
    expect(() => poRestartu.vydat({ ...pacient, fhir_patient: 'jiny' }, ceka.id)).toThrow(/neshodují/);
    const vydana = poRestartu.vydat(pacient, ceka.id, 'podstrceny-otisk');
    const kniha = t.znovu();
    expect(kniha.vazba(vydana.id)).toBe('puvodni-otisk');
    const oprava = { umisteni: 'pokoj 3', vazba: 'podstrceny-otisk' };
    kniha.upravit(EMA.zarizeni, oprava);
    expect(t.disk()).not.toContain('podstrceny-otisk');
    const vystupy = [ceka, vydana, kniha.aktivni(EMA.zarizeni), kniha.aktivniVsechny(), kniha.vse(),
      kniha.podleId(ceka.id), kniha.uzavrit(ceka.id)];
    expect(JSON.stringify(vystupy)).not.toMatch(/vazba|otisk/);
    const prima = kniha.vydat(pacient, undefined, 'dalsi-otisk');
    expect(JSON.stringify(prima)).not.toMatch(/vazba|otisk/);
    za(t, HODINA - 1);
    kniha.udrzba(1);
    expect(kniha.vazba(ceka.id)).toBe('puvodni-otisk');
    za(t, 1);
    kniha.udrzba(1);
    expect(kniha.vazba(ceka.id)).toBeUndefined();
    expect(t.disk()).not.toContain('puvodni-otisk');
    expect(t.znovu().vazba(ceka.id)).toBeUndefined();
    expect(t.znovu().vazba(prima.id)).toBe('dalsi-otisk');
    kniha.ukoncit(EMA.zarizeni);
    kniha.udrzba(0);
    expect(t.disk()).not.toMatch(/vazba|otisk/);
  });

  it('nepřipojí vazbu k místní návštěvě ani dodatečně při vydání starší návštěvy', () => {
    const t = nova();
    const mistni = t.kniha.naplanovat(plan, 'nepatri-sem');
    const vydana = t.kniha.vydat(EMA, undefined, 'nepatri-sem');
    const stara = t.kniha.naplanovat({ ...plan, fhir_patient: pacient.fhir_patient });
    const kniha = t.znovu();
    expect(kniha.vydat(pacient, stara.id, 'nepatri-sem')).toMatchObject({ id: stara.id, zarizeni: EMA.zarizeni });
    for (const id of [mistni.id, vydana.id, stara.id, 'nezname']) expect(kniha.vazba(id)).toBeUndefined();
    expect(t.disk()).not.toMatch(/vazba|nepatri-sem/);
  });

  it('skryje a při údržbě odstraní i vazbu importovanou do již anonymní návštěvy', () => {
    const t = nova();
    const n = t.kniha.vydat(pacient, undefined, 'puvodni-otisk');
    t.kniha.uzavrit(n.id);
    t.kniha.udrzba(0);
    const radek = JSON.parse(t.disk());
    radek.vazba = 'zbyly-otisk';
    radek.navsteva.vazba = 'vnoreny-otisk';
    const zmena = { typ: 'zmena', id: n.id, zmena: { vazba: 'chybny-otisk' } };
    fs.writeFileSync(t.soubor, [radek, zmena].map((r) => JSON.stringify(r)).join('\n') + '\n');
    const kniha = t.znovu();
    expect(kniha.vazba(n.id)).toBeUndefined();
    expect(JSON.stringify(kniha.vse())).not.toMatch(/vazba|otisk/);
    kniha.udrzba(24);
    expect(t.disk()).not.toMatch(/vazba|otisk/);
    expect(t.znovu().podleId(n.id)?.anonymizovano).toBe(true);
  });
});

describe('návštěva', () => {
  it('čekárna doplní pozvánky jen k čekajícím a po vydání už návštěvu nenabízí', () => {
    const { kniha, znovu } = nova();
    kniha.vydat({ ...EMA, zarizeni: 'hugo-02' });
    const n = kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' });
    const dotazy: string[] = [];
    kniha.nastavInfoRodic((id) => { dotazy.push(id); return undefined; });
    expect(kniha.vse('ceka').map((v) => v.id)).toEqual([n.id]);
    expect(dotazy).toEqual([n.id]);
    kniha.vydat(EMA, n.id);
    expect(kniha.vse('ceka')).toEqual([]);
    expect(znovu().vse('probiha')).toHaveLength(2);
  });

  it('vydání založí aktivní návštěvu s dítětem, jazykem a vyšetřením', () => {
    const t = nova();
    const n = t.kniha.vydat({ ...EMA, jazyk: 'uk', vysetreni: 'ekg' });
    expect(n).toEqual({
      id: expect.any(String), zarizeni: 'hugo-01', nazev_zarizeni: 'Medvídek Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 12',
      vysetreni: 'ekg', jazyk: 'uk', dite_jmeno: 'Ema', dite_vek: '6', zacatek: new Date(START).toISOString(), konec: null,
      faze_aktualni: null, casova_osa: [], strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false,
      stav: 'probiha',
    });
    expect(t.kniha.aktivni('hugo-01')).toEqual(n);
    expect(t.kniha.aktivniVsechny()).toEqual({ 'hugo-01': n });
    expect(t.zmeny.pocet).toBe(1);
  });

  it('kroky jdou do časové osy jen při změně; strach: před a po poslední vyhrává, během se připisuje', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    t.kniha.faze(BRUNO, 'priprava', za(t, MIN));
    t.kniha.faze(BRUNO, 'priprava', za(t, MIN));
    t.kniha.strach(BRUNO, { hodnota: 5, kdy: 'pred' }, t.hodiny.ted);
    t.kniha.strach(BRUNO, { hodnota: 4, kdy: 'pred' }, t.hodiny.ted);
    t.kniha.faze(BRUNO, 'vpich', za(t, MIN));
    t.kniha.strach(BRUNO, { hodnota: 3, kdy: 'behem' }, t.hodiny.ted);
    t.kniha.strach(BRUNO, { hodnota: 2, kdy: 'behem' }, za(t, 1000));
    t.kniha.faze(BRUNO, 'priprava', za(t, MIN)); // sestra se vrátila o krok
    t.kniha.strach(BRUNO, { hodnota: 1, kdy: 'po' }, t.hodiny.ted);
    const n = t.kniha.aktivni('hugo-01')!;
    expect(n.faze_aktualni).toBe('priprava');
    expect(n.casova_osa.map((k) => k.krok)).toEqual(['priprava', 'vpich', 'priprava']);
    expect(n.casova_osa[0].cas).toBe(new Date(START + MIN).toISOString());
    expect(n.strach).toEqual({ pred: 4, po: 1, behem: [{ hodnota: 3, cas: expect.any(String) }, { hodnota: 2, cas: expect.any(String) }] });
  });

  it('souhrn se uloží a doplní jen chybějící hodnoty strachu', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    t.kniha.strach(BRUNO, { hodnota: 4, kdy: 'pred' }, t.hodiny.ted);
    t.kniha.souhrn(BRUNO, { text: SOUHRN, strach_pred: 2, strach_po: 1 }, za(t, MIN));
    expect(t.kniha.aktivni('hugo-01')).toMatchObject({ souhrn: { text: SOUHRN, cas: new Date(t.hodiny.ted).toISOString() }, strach: { pred: 4, po: 1 } });
    t.kniha.souhrn(BRUNO, { text: 'novější' }, za(t, MIN));
    expect(t.kniha.aktivni('hugo-01')!.souhrn!.text).toBe('novější');
  });

  it('nové vydání a vrácení ukončí předchozí; po restartu se stav složí ze souboru', () => {
    const t = nova();
    const prvni = t.kniha.vydat(EMA);
    t.kniha.faze(BRUNO, 'priprava', za(t, MIN));
    za(t, MIN);
    const druha = t.kniha.vydat({ ...EMA, dite_jmeno: 'Ola' });
    expect(t.kniha.vse().map((n) => n.id)).toEqual([druha.id, prvni.id]);
    expect(t.kniha.vse()[1].konec).toBe(new Date(t.hodiny.ted).toISOString());
    za(t, MIN);
    t.kniha.ukoncit('hugo-01');
    t.kniha.ukoncit('hugo-01');
    expect(t.kniha.aktivni('hugo-01')).toBeUndefined();
    expect(t.znovu().vse()).toEqual(t.kniha.vse());
  });

  it('neplatná čekající návštěva nezruší aktuální a nezaloží novou', () => {
    const t = nova();
    const puvodni = t.kniha.vydat(EMA);
    const dalsi = t.kniha.naplanovat({ jmeno: 'Ola', vek: '6', vysetreni: 'odber', oddeleni: EMA.oddeleni });
    expect(() => t.kniha.vydat(EMA, dalsi.id)).toThrow(/neshodují/);
    expect(() => t.kniha.vydat(EMA, puvodni.id)).toThrow(/volná/);
    expect(() => t.kniha.vydat(EMA, 'neexistuje')).toThrow(/volná/);
    expect(t.znovu().aktivni(EMA.zarizeni)?.id).toBe(puvodni.id);
    expect(t.kniha.vse()).toHaveLength(2);
  });

  it('čas dokončení nezmění další zprávy ani restart', () => {
    const t = nova();
    const { id } = t.kniha.vydat(EMA);
    const konec = za(t, HODINA);
    t.kniha.strach(BRUNO, { hodnota: 2, kdy: 'po' }, konec);
    t.kniha.souhrn(BRUNO, { text: SOUHRN }, za(t, MIN));
    t.kniha.faze(BRUNO, 'hotovo', za(t, MIN));
    expect(t.znovu().podleId(id)).toMatchObject({ stav: 'hotovo', dokonceno: new Date(konec).toISOString() });
  });

  it('poškozený řádek (useknutý zápis) ostatní návštěvy nezahodí', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    fs.appendFileSync(t.soubor, '{"typ":"zmena","id":"');
    const po = t.znovu();
    po.faze(BRUNO, 'gumicka', START + MIN);
    expect(t.znovu().aktivni('hugo-01')).toMatchObject({ dite_jmeno: 'Ema', faze_aktualni: 'gumicka' });
  });

  it('upravit mění jen aktivní návštěvu', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    t.kniha.upravit('hugo-01', { dite_jmeno: 'Emma', jazyk: 'sk', umisteni: 'pokoj 3' });
    expect(t.znovu().aktivni('hugo-01')).toMatchObject({ dite_jmeno: 'Emma', jazyk: 'sk', umisteni: 'pokoj 3', dite_vek: '6' });
    t.kniha.ukoncit('hugo-01');
    t.kniha.upravit('hugo-01', { dite_jmeno: 'x' });
    expect(t.kniha.vse()[0].dite_jmeno).toBe('Emma');
  });
});

describe('poslední věta Huga', () => {
  it('drží se jen v paměti u probíhající návštěvy, s překladem; vrácením zmizí', () => {
    const t = nova();
    t.kniha.hugo('hugo-01', { text: 'Ahoj' }, START);
    expect(t.kniha.aktivni('hugo-01')).toBeUndefined();
    t.kniha.vydat({ ...EMA, jazyk: 'uk' });
    t.kniha.hugo('hugo-01', { text: '  Привіт, я Гуго. ', preklad: 'Ahoj, já jsem Hugo.' }, za(t, 1000));
    expect(t.kniha.aktivni('hugo-01')?.posledni_hugo).toEqual({
      text: 'Привіт, я Гуго.', preklad: 'Ahoj, já jsem Hugo.', cas: new Date(t.hodiny.ted).toISOString(),
    });
    expect(t.disk()).not.toContain('Гуго');
    expect(t.znovu().aktivni('hugo-01')?.posledni_hugo).toBeUndefined();
    t.kniha.ukoncit('hugo-01');
    t.kniha.vydat(EMA);
    expect(t.kniha.aktivni('hugo-01')?.posledni_hugo).toBeUndefined();
  });
});

describe('zprávy bez vydání a opožděné zprávy', () => {
  it('bez aktivní návštěvy vznikne návštěva bez vydání (bez jména)', () => {
    const t = nova();
    t.kniha.strach(BRUNO, { hodnota: 3, kdy: 'pred' }, t.hodiny.ted);
    t.kniha.faze(BRUNO, 'priprava', za(t, 1000));
    expect(t.kniha.vse()).toHaveLength(1);
    expect(t.kniha.aktivni('hugo-01')).toMatchObject({ dite_jmeno: '', dite_vek: '', konec: null, vysetreni: 'odber', strach: { pred: 3 } });
  });

  it('návštěva bez vydání se po delší nečinnosti uzavře, další dítě dostane novou', () => {
    const t = nova();
    t.kniha.faze(BRUNO, 'priprava', t.hodiny.ted);
    const posledni = t.hodiny.ted;
    za(t, NECINNOST_BEZ_VYDANI_MS + MIN);
    t.kniha.faze(BRUNO, 'priprava', t.hodiny.ted);
    expect(t.kniha.vse()).toHaveLength(2);
    expect(t.kniha.vse()[1].konec).toBe(new Date(posledni).toISOString());
  });

  it('opožděná zpráva z doby předchozího dítěte nepatří novému', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    const behemEmy = za(t, 5 * MIN);
    za(t, MIN);
    t.kniha.vydat({ ...EMA, dite_jmeno: 'Ola' });
    za(t, 10_000);
    t.kniha.strach(BRUNO, { hodnota: 2, kdy: 'po' }, behemEmy);
    t.kniha.souhrn(BRUNO, { text: SOUHRN }, behemEmy);
    expect(t.kniha.aktivni('hugo-01')).toMatchObject({ dite_jmeno: 'Ola', souhrn: null, strach: { po: null } });
    expect(t.kniha.vse()[1]).toMatchObject({ dite_jmeno: 'Ema', souhrn: { text: SOUHRN }, strach: { po: 2 } });
  });

  it('opožděná věta a souhrn sekundu před předáním nepatří už dalšímu dítěti', () => {
    const t = nova();
    const { id } = t.kniha.vydat(EMA);
    za(t, MIN);
    t.kniha.vydat({ ...EMA, dite_jmeno: 'Dora' });
    t.kniha.hugo(BRUNO.zarizeni, { text: 'Emo' }, t.hodiny.ted - 1000);
    t.kniha.souhrn(BRUNO, { text: SOUHRN }, t.hodiny.ted - 1000);
    expect(t.kniha.aktivni(BRUNO.zarizeni)?.posledni_hugo).toBeUndefined();
    expect(t.kniha.aktivni(BRUNO.zarizeni)?.souhrn).toBeNull();
    expect(t.kniha.podleId(id)?.souhrn?.text).toBe(SOUHRN);
  });

  it('zpráva starší než všechny návštěvy zařízení se zahodí', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    t.kniha.souhrn(BRUNO, { text: 'cizí' }, START - HODINA);
    expect(t.kniha.vse()).toHaveLength(1);
    expect(t.disk()).not.toContain('cizí');
  });

  it('čas zaokrouhlený medvídkem na celé sekundy patří ještě nové návštěvě', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    t.kniha.faze(BRUNO, 'priprava', Math.floor(START / 1000) * 1000);
    expect(t.kniha.aktivni('hugo-01')!.faze_aktualni).toBe('priprava');
  });

  it('souhrn a strach „po" krátce po vrácení doplní právě ukončenou návštěvu, nezaloží novou', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    za(t, 5 * MIN);
    t.kniha.ukoncit('hugo-01');
    t.kniha.strach(BRUNO, { hodnota: 1, kdy: 'po' }, za(t, 20_000));
    t.kniha.souhrn(BRUNO, { text: SOUHRN }, t.hodiny.ted);
    expect(t.kniha.vse()).toHaveLength(1);
    expect(t.kniha.vse()[0]).toMatchObject({ strach: { po: 1 }, souhrn: { text: SOUHRN } });
  });

  it('prázdný souhrn bez čísel nic nezaloží', () => {
    const t = nova();
    t.kniha.souhrn(BRUNO, { text: '   ' }, t.hodiny.ted);
    expect(t.kniha.vse()).toEqual([]);
  });
});

describe('anonymizace', () => {
  const sMerenim = () => {
    const t = nova();
    t.kniha.vydat({ ...EMA, fhir_patient: 'pacient-392' });
    t.kniha.faze(BRUNO, 'vpich', za(t, MIN));
    t.kniha.strach(BRUNO, { hodnota: 4, kdy: 'pred' }, t.hodiny.ted);
    t.kniha.strach(BRUNO, { hodnota: 1, kdy: 'po' }, t.hodiny.ted);
    t.kniha.souhrn(BRUNO, { text: SOUHRN }, t.hodiny.ted);
    t.kniha.upravit('hugo-01', { dite_jmeno: 'Emička' });
    return t;
  };

  it('po retenci od konce smaže jméno, věk a souhrn i z disku; čísla zůstanou', () => {
    const t = sMerenim();
    t.kniha.ukoncit('hugo-01');
    za(t, 24 * HODINA - MIN);
    t.kniha.udrzba(24);
    expect(t.kniha.vse()[0].dite_jmeno).toBe('Emička');
    za(t, 2 * MIN);
    t.kniha.udrzba(24);
    const n = t.kniha.vse()[0];
    expect(n).toMatchObject({
      dite_jmeno: '', dite_vek: '', souhrn: null, anonymizovano: true,
      strach: { pred: 4, po: 1 }, faze_aktualni: 'vpich', oddeleni: 'Odběry', vysetreni: 'odber',
    });
    expect(n.casova_osa).toHaveLength(1);
    for (const tajne of ['Ema', 'Emička', 'jehel', '"6"', 'pacient-392', 'pokoj 12']) expect(t.disk()).not.toContain(tajne);
    expect(t.znovu().vse()).toEqual(t.kniha.vse());
  });

  it('dočistí i dříve anonymizovaný záznam s ponechaným číslem pacienta', () => {
    const t = sMerenim();
    t.kniha.ukoncit(EMA.zarizeni);
    const n = t.kniha.vse()[0];
    fs.writeFileSync(t.soubor, JSON.stringify({
      typ: 'nova', navsteva: { ...n, anonymizovano: true, dite_jmeno: '', dite_vek: '', souhrn: null, umisteni: '' },
    }));
    expect(t.disk()).toContain('pacient-392');
    za(t, 25 * HODINA);
    t.znovu().udrzba(24);
    expect(t.disk()).not.toContain('pacient-392');
    expect(t.znovu().vse()[0].strach.pred).toBe(4);
  });

  it('probíhající vydání neanonymizuje, ani po dlouhé době', () => {
    const t = sMerenim();
    za(t, 100 * HODINA);
    t.kniha.udrzba(24);
    expect(t.kniha.aktivni('hugo-01')).toMatchObject({ dite_jmeno: 'Emička', anonymizovano: false });
  });

  it('opuštěnou návštěvu bez vydání uzavře a po retenci anonymizuje i její souhrn', () => {
    const t = nova();
    t.kniha.souhrn(BRUNO, { text: SOUHRN }, t.hodiny.ted);
    za(t, 25 * HODINA);
    t.kniha.udrzba(24);
    expect(t.kniha.vse()[0]).toMatchObject({ konec: new Date(START).toISOString(), souhrn: null, anonymizovano: true });
    expect(t.disk()).not.toContain('jehel');
  });

  it('do anonymizované návštěvy se text souhrnu už nevrátí', () => {
    const t = sMerenim();
    const behem = t.hodiny.ted;
    t.kniha.ukoncit('hugo-01');
    za(t, 25 * HODINA);
    t.kniha.udrzba(24);
    t.kniha.souhrn(BRUNO, { text: SOUHRN }, behem);
    expect(t.kniha.vse()[0].souhrn).toBeNull();
    expect(t.disk()).not.toContain('jehel');
  });

  it('po anonymizaci i kniha po restartu pozná návštěvu bez vydání', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    t.kniha.ukoncit('hugo-01');
    za(t, 25 * HODINA);
    t.kniha.faze(BRUNO, 'priprava', t.hodiny.ted);
    t.kniha.udrzba(24);
    const po = t.znovu();
    za(t, NECINNOST_BEZ_VYDANI_MS + MIN);
    po.udrzba(24);
    expect(po.aktivni('hugo-01')).toBeUndefined();
  });
});

describe('FÁZE 6: souhrn během rozhovoru', () => {
  it('druhý souhrn nahradí první a označí se jako aktualizovaný', () => {
    const t = nova();
    t.kniha.vydat(EMA);
    t.kniha.souhrn(BRUNO, { text: 'první' }, za(t, 1000));
    expect(t.kniha.aktivni('hugo-01')?.souhrn).toEqual({ text: 'první', cas: new Date(t.hodiny.ted).toISOString() });
    t.kniha.souhrn(BRUNO, { text: 'druhý' }, za(t, 60_000));
    expect(t.kniha.aktivni('hugo-01')?.souhrn).toEqual({ text: 'druhý', cas: new Date(t.hodiny.ted).toISOString(), aktualizovano: true });
    expect(t.znovu().aktivni('hugo-01')?.souhrn?.aktualizovano).toBe(true);
  });
});
