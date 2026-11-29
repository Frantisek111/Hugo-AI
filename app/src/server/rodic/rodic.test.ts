import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ABECEDA_KODU, type RodicUdalost } from '../../shared/rodic.js';
import type { SpojeniZarizeni, Upozorneni } from '../../shared/udalosti.js';
import { KnihaNavstev, type ZarizeniNavstevy } from '../vysetreni/kniha.js';
import { NovaNav } from './index.js';
import { SluzbaRodicu } from './sluzba.js';

const START = Date.parse('2026-11-28T10:00:00Z');
const BRUNO: ZarizeniNavstevy = { zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 12', vysetreni: 'odber', jazyk: 'cs' };

function sestava() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-rodic-'));
  const hodiny = { ted: START };
  const kniha = new KnihaNavstev(path.join(dir, 'navstevy.jsonl'), () => hodiny.ted);
  const stav = { upozorneni: [] as Upozorneni[], spojeni: undefined as SpojeniZarizeni | undefined, config: [] as unknown[] };
  const sluzba = new SluzbaRodicu({
    kniha, dataDir: dir, upozorneni: () => stav.upozorneni, spojeni: () => stav.spojeni,
    posliConfig: (id, z) => { stav.config.push({ id, ...z }); return true; }, verejnaUrl: () => 'https://centrum.example', now: () => hodiny.ted,
  });
  kniha.nastavInfoRodic((id) => sluzba.info(id));
  return { kniha, sluzba, stav, hodiny, dir };
}

describe('FÁZE 9: rodič', () => {
  it('nová návštěva s dítětem z IRIS: fhir_patient se uloží (rodič ho nevidí), vydání k návštěvě ho převezme; neplatné id 400', () => {
    expect(NovaNav.safeParse({ jmeno: 'Ema', vysetreni: 'odber', oddeleni: 'Odběry', fhir_patient: '2665' }).success).toBe(true);
    for (const spatne of ['', '../Patient', 'a b', 'x'.repeat(65)]) {
      expect(NovaNav.safeParse({ jmeno: 'Ema', vysetreni: 'odber', oddeleni: 'Odběry', fhir_patient: spatne }).success).toBe(false);
    }
    const t = sestava();
    const n = t.kniha.naplanovat(NovaNav.parse({ jmeno: 'Ema', vek: '5', vysetreni: 'uzv', oddeleni: 'Odběry', fhir_patient: '2665' }));
    expect(t.kniha.podleId(n.id)?.fhir_patient).toBe('2665');
    expect(JSON.stringify(t.sluzba.pripojit(t.sluzba.pozvat(n.id).kod, 'a'))).not.toContain('2665');
    t.kniha.vydat({ ...BRUNO, dite_jmeno: 'Ema', dite_vek: '5' }, n.id);
    expect(t.kniha.podleId(n.id)).toMatchObject({ stav: 'probiha', fhir_patient: '2665' });
  });

  it('návštěva dopředu → pozvánka (kód bez 0/O/1/I, QR bez jména) → připojení vrátí token; špatný kód 404, 6. pokus za minutu 429', () => {
    const t = sestava();
    const n = t.kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' });
    expect(n.stav).toBe('ceka');
    const p = t.sluzba.pozvat(n.id);
    expect(p.kod).toHaveLength(6);
    expect([...p.kod].every((c) => ABECEDA_KODU.includes(c))).toBe(true);
    expect(JSON.stringify(p.qr)).not.toContain('Ema');
    expect(t.kniha.podleId(n.id)?.rodic).toMatchObject({ pozvan: true });

    expect(() => t.sluzba.pripojit('XXXXXX', '1.2.3.4')).toThrow(/neplatí/);
    const r = t.sluzba.pripojit(`${p.kod.slice(0, 3)}-${p.kod.slice(3).toLowerCase()}`, '1.2.3.4');
    expect(r.token).toMatch(/^[0-9a-f]{64}$/);
    expect(r.navsteva).toEqual({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', cas: null, stav: 'ceka' });
    for (let i = 0; i < 3; i++) expect(() => t.sluzba.pripojit('ZZZZZZ', '1.2.3.4')).toThrow();
    expect(() => t.sluzba.pripojit(p.kod, '1.2.3.4')).toThrow(/Příliš mnoho/);
    // soubor drží jen hashe
    expect(fs.readFileSync(path.join(t.dir, 'rodice.json'), 'utf8')).not.toContain(r.token);
  });

  it('20 špatných kódů z jedné IP → zámek 15 minut', () => {
    const t = sestava();
    for (let i = 0; i < 20; i++) {
      t.hodiny.ted += 61_000;
      expect(() => t.sluzba.pripojit('ZZZZZZ', '9.9.9.9')).toThrow(/neplatí/);
    }
    t.hodiny.ted += 61_000;
    expect(() => t.sluzba.pripojit('ZZZZZZ', '9.9.9.9')).toThrow(/15 minut/);
  });

  it('příprava z domova: plán a kroky do návštěvy; po vydání jde medvídkovi config, kroky mimo vyšetření se zahodí', () => {
    const t = sestava();
    const n = t.kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' });
    const { token } = t.sluzba.pripojit(t.sluzba.pozvat(n.id).kod, 'a');
    const id = t.sluzba.overit(token);
    t.sluzba.priprava(id, { plan: 'kouká jinam, tatínek drží ruku', pripraveno: ['priprava', 'gumicka', 'gel' as never] });
    expect(t.stav.config).toEqual([]); // ještě bez medvídka
    const po = t.kniha.podleId(n.id)!;
    expect(po.plan).toMatchObject({ text: 'kouká jinam, tatínek drží ruku', zdroj: 'domov' });
    expect(po.priprava?.map((p) => p.krok)).toEqual(['priprava', 'gumicka']);

    t.kniha.vydat({ ...BRUNO, dite_jmeno: 'Ema', dite_vek: '6' }, n.id);
    expect(t.kniha.podleId(n.id)).toMatchObject({ stav: 'probiha', zarizeni: 'hugo-01', plan: { text: 'kouká jinam, tatínek drží ruku' } });
    t.sluzba.priprava(id, { pripraveno: ['dezinfekce'] });
    expect(t.stav.config.at(-1)).toEqual({ id: 'hugo-01', plan: 'kouká jinam, tatínek drží ruku', pripraveno: 'priprava,gumicka,dezinfekce' });
  });

  it('živě: krok, strach, příprava, plán, prosba (i vyřízení), hotovo; přepis ani jiná upozornění NIKDY', () => {
    const t = sestava();
    const n = t.kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' });
    const { token } = t.sluzba.pripojit(t.sluzba.pozvat(n.id).kod, 'a');
    t.kniha.vydat({ ...BRUNO, dite_jmeno: 'Ema', dite_vek: '6' }, n.id);
    const prislo: unknown[] = [];
    t.sluzba.odebirat(t.sluzba.overit(token), (d) => prislo.push(d));
    expect(prislo[0]).toMatchObject({ typ: 'snapshot', stav: 'probiha', jmeno: 'Ema' });
    t.sluzba.soulad();

    t.hodiny.ted += 1000;
    t.kniha.pruvodce(BRUNO, { krok: 'vpich', jak: 'zkouska' }, t.hodiny.ted);
    t.kniha.plan({ zarizeni: BRUNO }, 'dýchá s Hugem', 'max', t.hodiny.ted);
    t.kniha.faze(BRUNO, 'priprava', t.hodiny.ted);
    t.kniha.strach(BRUNO, { hodnota: 4, kdy: 'pred' }, t.hodiny.ted);
    const u = (z: Partial<Upozorneni>): Upozorneni => ({
      id: 'u1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: '', cas: new Date(t.hodiny.ted).toISOString(), uroven: 'info',
      popis: 'p', citace: 'ubližuje mi', zdroj: 'medvidek', stav: 'nove', eskalovano: false, ponechat: false, ...z,
    });
    t.stav.upozorneni = [
      u({ id: 'p1', prosba: true, vzkaz: 'Je mi zima na nohy.', kratce: 'Chce deku, je mu zima', volat: true, citace: 'citace jen pro personál' }),
      u({ id: 'x1', uroven: 'nalehave', popis: 'říká, že mu doma ubližují', kratce: 'důvěrná zpráva', citace: 'citace naléhavého upozornění', volat: true }),
    ];
    t.sluzba.soulad();
    t.stav.upozorneni = [u({ id: 'p1', prosba: true, vzkaz: 'Je mi zima na nohy.', kratce: 'Chce deku, je mu zima', volat: true, stav: 'vyreseno' }), t.stav.upozorneni[1]];
    t.kniha.faze(BRUNO, 'hotovo', t.hodiny.ted + 1000);
    t.kniha.strach(BRUNO, { hodnota: 1, kdy: 'po' }, t.hodiny.ted + 2000);
    t.sluzba.soulad();

    const udalosti = prislo.slice(1) as RodicUdalost[];
    expect(udalosti.map((x) => x.typ)).toEqual(['krok', 'strach', 'pruvodce', 'plan', 'prosba', 'krok', 'strach', 'prosba', 'hotovo']);
    expect(udalosti.find((x) => x.typ === 'prosba')).toMatchObject({ text: 'Chce deku, je mu zima', vyrizeno: false });
    expect(udalosti.filter((x) => x.typ === 'prosba').at(-1)).toMatchObject({ vyrizeno: true });
    expect(udalosti.at(-1)).toMatchObject({ typ: 'hotovo', text: expect.stringContaining('Strach před 4, teď 1') });
    const vse = JSON.stringify(prislo);
    expect(vse).not.toMatch(/ubližuj/);
    expect(vse).not.toContain('citace jen pro personál');
    expect(vse).not.toContain('důvěrná zpráva');
    expect(vse).not.toContain('citace naléhavého upozornění');
    expect(vse).not.toContain('"souhrn"');
  });

  it('uzavření: token přestane platit, odběratel dostane konec, kód je pryč', () => {
    const t = sestava();
    const n = t.kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' });
    const { kod } = t.sluzba.pozvat(n.id);
    const { token } = t.sluzba.pripojit(kod, 'a');
    const prislo: unknown[] = [];
    t.sluzba.odebirat(t.sluzba.overit(token), (d) => prislo.push(d));
    t.kniha.uzavrit(n.id);
    t.sluzba.uzavreno(n.id);
    expect(prislo.at(-1)).toEqual({ typ: 'konec' });
    expect(() => t.sluzba.overit(token)).toThrow(/vypršel/);
    expect(() => t.sluzba.pripojit(kod, 'b')).toThrow(/neplatí/);
  });
});

describe('FÁZE 9: bezpečnostní kontrola (#50)', () => {
  it('prosba bez vzkazu: rodič dostane obecný text, nikdy popis upozornění', () => {
    const t = sestava();
    const n = t.kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' });
    const { token } = t.sluzba.pripojit(t.sluzba.pozvat(n.id).kod, 'a');
    t.kniha.vydat({ ...BRUNO, dite_jmeno: 'Ema', dite_vek: '6' }, n.id);
    const prislo: unknown[] = [];
    t.sluzba.odebirat(t.sluzba.overit(token), (d) => prislo.push(d));
    t.sluzba.soulad();
    t.stav.upozorneni = [{
      id: 'm1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: '', cas: new Date(t.hodiny.ted + 1000).toISOString(), uroven: 'nalehave',
      popis: 'říká, že mu doma ubližují', kratce: 'tajné shrnutí', citace: 'ubližuje mi', zdroj: 'medvidek', stav: 'nove', eskalovano: false, ponechat: false, volat: true, prosba: true,
    }];
    t.sluzba.soulad();
    const vse = JSON.stringify(prislo);
    expect(vse).toContain('Dítě o něco prosí.');
    expect(vse).not.toMatch(/ubližuj/);
  });
});
