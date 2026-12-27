import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ABECEDA_KODU, kodRodice, type RodicUdalost } from '../../shared/rodic.js';
import type { SpojeniZarizeni, Upozorneni } from '../../shared/udalosti.js';
import { KnihaNavstev, type ZarizeniNavstevy } from '../vysetreni/kniha.js';
import { NovaNav, vytvoritRodice } from './index.js';
import { SluzbaRodicu, type ZavislostiRodicu } from './sluzba.js';

const START = Date.parse('2026-11-28T10:00:00Z');
const BRUNO: ZarizeniNavstevy = { zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 12', vysetreni: 'odber', jazyk: 'cs' };

function sestava() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-rodic-'));
  const hodiny = { ted: START };
  const kniha = new KnihaNavstev(path.join(dir, 'navstevy.jsonl'), () => hodiny.ted);
  const stav = { upozorneni: [] as Upozorneni[], spojeni: undefined as SpojeniZarizeni | undefined, config: [] as unknown[] };
  const zavislosti: ZavislostiRodicu = {
    kniha, dataDir: dir, upozorneni: () => stav.upozorneni, spojeni: () => stav.spojeni,
    posliConfig: (id, z) => { stav.config.push({ id, ...z }); return true; }, verejnaUrl: () => 'https://centrum.example', now: () => hodiny.ted,
  };
  const sluzba = new SluzbaRodicu(zavislosti);
  kniha.nastavInfoRodic((id) => sluzba.info(id));
  return { kniha, sluzba, stav, hodiny, dir, zavislosti };
}

describe('FÁZE 9: rodič', () => {
  it('přijme obě skupiny kódu jen jako celek a nepřepisuje cizí znaky na písmena kódu', () => {
    expect(kodRodice(' abc-234 ')).toBe('ABC234');
    expect(kodRodice('ABC234'.padEnd(20))).toBe('ABC234');
    for (const vstup of ['ABC234'.padEnd(21), 'ABC234'.padEnd(16) + 'X', 'Aß234', 'AſC234', 'ABC23', 'ABC2345']) {
      expect(kodRodice(vstup)).toBeNull();
    }
  });

  it('nová návštěva s dítětem z IRIS: fhir_patient se uloží (rodič ho nevidí), vydání k návštěvě ho převezme; neplatné id 400', () => {
    expect(NovaNav.safeParse({ jmeno: 'Ema', vysetreni: 'odber', oddeleni: 'Odběry', fhir_patient: '2665' }).success).toBe(true);
    for (const spatne of ['', '../Patient', 'a b', 'x'.repeat(65)]) {
      expect(NovaNav.safeParse({ jmeno: 'Ema', vysetreni: 'odber', oddeleni: 'Odběry', fhir_patient: spatne }).success).toBe(false);
    }
    const t = sestava();
    const n = t.kniha.naplanovat(NovaNav.parse({ jmeno: 'Ema', vek: '5', vysetreni: 'uzv', oddeleni: 'Odběry', fhir_patient: '2665' }));
    expect(t.kniha.podleId(n.id)?.fhir_patient).toBe('2665');
    expect(JSON.stringify(t.sluzba.pripojit(t.sluzba.pozvat(n.id).kod, 'a'))).not.toContain('2665');
    t.kniha.vydat({ ...BRUNO, vysetreni: 'uzv', dite_jmeno: 'Ema', dite_vek: '5' }, n.id);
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

  it('návštěva bez vyšetření zachová spojení s rodičem bez návodu k odběru', () => {
    const t = sestava();
    const bez = { ...BRUNO, vysetreni: '' };
    const n = t.kniha.naplanovat(NovaNav.parse({ jmeno: 'Ema', vek: '6', vysetreni: '', oddeleni: 'Odběry' }));
    const p = t.sluzba.pozvat(n.id);
    expect(t.sluzba.pripojit(p.kod, '127.0.0.1').navsteva.vysetreni).toBe('');
    expect(t.sluzba.priprava(n.id, { pripraveno: ['priprava', 'vpich'] })).toMatchObject({
      vysetreni: '', kroky: [], pripraveno: [], krok: null,
    });
    t.kniha.vydat({ ...bez, dite_jmeno: 'Ema', dite_vek: '6' }, n.id);
    t.kniha.pruvodce(bez, { krok: 'vpich', jak: 'zkouska' }, START);
    t.kniha.faze(bez, 'hotovo', START);
    expect(t.sluzba.snapshot(n.id)).toMatchObject({ stav: 'probiha', krok: null, pripraveno: [], kroky: [] });

    // Obnovení dat uložených Centrem, které chybně nabídlo kroky odběru.
    fs.appendFileSync(path.join(t.dir, 'navstevy.jsonl'), JSON.stringify({
      typ: 'zmena', id: n.id, cas: new Date(START).toISOString(),
      zmena: { faze_aktualni: 'vpich', casova_osa: [{ krok: 'vpich' }], priprava: [{ krok: 'priprava' }] },
    }) + '\n');
    const obnova = new KnihaNavstev(path.join(t.dir, 'navstevy.jsonl'));
    expect(obnova.podleId(n.id)).toMatchObject({ faze_aktualni: null, casova_osa: [], priprava: [] });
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
    expect(udalosti.find((x) => x.typ === 'prosba')).toMatchObject({ text: 'Je mi zima na nohy', vyrizeno: false });
    expect(udalosti.filter((x) => x.typ === 'prosba').at(-1)).toMatchObject({ vyrizeno: true });
    expect(udalosti.at(-1)).toMatchObject({ typ: 'hotovo', text: expect.stringContaining('Strach před 4, teď 1') });
    const vse = JSON.stringify(prislo);
    expect(vse).not.toContain('Chce deku');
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
  const nova = { jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' } as const;

  it('rozezná souběžné pozvánky se stejnou platností a neposílá revizi rodiči', () => {
    const { sluzba, kniha, zavislosti, dir } = sestava();
    const { id } = kniha.naplanovat(nova);
    sluzba.overitPozvanku(id, null);
    const prvni = sluzba.pozvat(id);
    expect(() => sluzba.overitPozvanku(id, null)).toThrow('mezitím změnil');
    sluzba.overitPozvanku(id, prvni.revize);
    const druha = sluzba.pozvat(id);
    expect(prvni.vyprsi).toBe(druha.vyprsi);
    expect(prvni.revize).not.toBe(druha.revize);
    expect(kniha.podleId(id)?.rodic?.revize).toBe(druha.revize);
    const poRestart = new SluzbaRodicu(zavislosti);
    expect(() => poRestart.overitPozvanku(id, prvni.revize)).toThrow('mezitím změnil');
    poRestart.overitPozvanku(id, druha.revize);
    expect(druha.qr).toEqual({ url: 'https://centrum.example', kod: druha.kod });
    const pripojeni = poRestart.pripojit(druha.kod, 'a');
    expect(JSON.stringify([pripojeni, poRestart.snapshot(id)])).not.toContain(druha.revize);
    // Původní tvar souboru bez revize musí zachovat token i po aktualizaci.
    const soubor = path.join(dir, 'rodice.json');
    const data = JSON.parse(fs.readFileSync(soubor, 'utf8'));
    delete data[id].revize;
    fs.writeFileSync(soubor, JSON.stringify(data));
    const stary = new SluzbaRodicu(zavislosti);
    expect(stary.overit(pripojeni.token)).toBe(id);
    expect(stary.info(id)?.revize).toBeTruthy();
  });

  it('nová pozvánka odpojí i dříve připojené telefony, pozdní úklid nesmaže nový odběr', () => {
    const t = sestava();
    const { id } = t.kniha.naplanovat(nova);
    const { kod } = t.sluzba.pozvat(id);
    const stare = ['první', 'druhý'].map((ip) => t.sluzba.pripojit(kod, ip).token);
    const prijem = vi.fn();
    const odhlasit = t.sluzba.odebirat(id, prijem);
    const novy = t.sluzba.pozvat(id);
    expect(prijem).toHaveBeenLastCalledWith({ typ: 'konec' });
    for (const token of stare) expect(() => t.sluzba.overit(token)).toThrow(/vypršel/);
    expect(() => t.sluzba.pripojit(kod, 'třetí')).toThrow(/neplatí/);
    const { token } = t.sluzba.pripojit(novy.kod, 'třetí');
    const druhy = vi.fn();
    t.sluzba.odebirat(t.sluzba.overit(token), druhy);
    odhlasit();
    t.sluzba.priprava(id, { plan: 'Držet za ruku' });
    expect(druhy).toHaveBeenLastCalledWith(expect.objectContaining({ typ: 'plan' }));
    expect(prijem).toHaveBeenCalledTimes(2);
    const znovu = new SluzbaRodicu(t.zavislosti);
    expect(znovu.overit(token)).toBe(id);
    for (const stary of stare) expect(() => znovu.overit(stary)).toThrow(/vypršel/);
  });

  it('po vypršení kódu zanikne přístup i na nečinném otevřeném spojení', async () => {
    vi.useFakeTimers();
    const t = sestava();
    const { sluzba, handler, zastavit } = vytvoritRodice(t.zavislosti);
    try {
      const { id } = t.kniha.naplanovat(nova);
      const odpojit = vi.fn();
      const posli = vi.fn();
      const { kod, vyprsi } = sluzba.pozvat(id);
      const { token } = sluzba.pripojit(kod, 'telefon');
      handler.wsOtevrit(token, 'telefon', posli, odpojit);
      t.hodiny.ted = Date.parse(vyprsi);
      vi.advanceTimersByTime(60_000);
      expect(odpojit).toHaveBeenCalledTimes(1);
      expect(posli).toHaveBeenCalledTimes(1);
      expect(sluzba.info(id)).toBeUndefined();
      expect((await handler.http({ metoda: 'GET', cesta: '/api/rodic/navsteva', autorizace: 'Bearer ' + token, ip: 'telefon' })).status).toBe(401);
      sluzba.udrzba();
      expect(JSON.parse(fs.readFileSync(path.join(t.dir, 'rodice.json'), 'utf8'))).toEqual({});
    } finally { zastavit(); vi.useRealTimers(); }
  });

  it('ohlásí konec bez měření strachu a dovolí pouze čtení do vrácení medvídka', () => {
    const t = sestava();
    const n = t.kniha.vydat({ ...BRUNO, dite_jmeno: nova.jmeno, dite_vek: nova.vek });
    const { token } = t.sluzba.pripojit(t.sluzba.pozvat(n.id).kod, 'telefon');
    const prijem = vi.fn();
    t.sluzba.odebirat(n.id, prijem);
    t.kniha.faze(BRUNO, 'hotovo', t.hodiny.ted);
    t.sluzba.soulad();
    expect(prijem).toHaveBeenLastCalledWith(expect.objectContaining({ typ: 'hotovo', text: 'Vyšetření skončilo.' }));
    expect(t.sluzba.snapshot(t.sluzba.overit(token)).stav).toBe('hotovo');
    expect(() => t.sluzba.priprava(n.id, { plan: 'Nový plán' })).toThrow(/Po vyšetření/);
    expect(t.stav.config).toEqual([]);
    t.kniha.ukoncit(BRUNO.zarizeni);
    expect(() => t.sluzba.overit(token)).toThrow(/vypršel/);
    t.sluzba.soulad();
    expect(prijem).toHaveBeenLastCalledWith({ typ: 'konec' });
  });

  it('poškozený soubor pozvánek nepřepíše a při vypnutém sdílení nevydá kód', () => {
    const t = sestava();
    const n = t.kniha.naplanovat(nova);
    const vypnuto = new SluzbaRodicu({ ...t.zavislosti, verejnaUrl: () => '' });
    expect(() => vypnuto.pozvat(n.id)).toThrow(/není nastavený/);
    const soubor = path.join(t.dir, 'rodice.json');
    fs.writeFileSync(soubor, '{"chyba":42}');
    expect(() => new SluzbaRodicu(t.zavislosti)).toThrow(/rodice.json/);
    expect(fs.readFileSync(soubor, 'utf8')).toBe('{"chyba":42}');
  });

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
