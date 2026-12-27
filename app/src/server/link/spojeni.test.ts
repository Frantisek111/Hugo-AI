import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { START } from '../events/testovaci-jadro.js';
import { YamlStorage } from '../storage/index.js';
import { Parovani } from './parovani.js';
import { az, FalesnyMedvidek, MAC, MAC2, testovaciSpojeni, zavritVse, type TestovaciSpojeni } from './testovaci-medvidek.js';

afterEach(async () => { await zavritVse(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const TS = Math.floor(START / 1000);
const CONFIG_KLICE = ['hlas', 'hlasitost', 'jas', 'jazyk', 'jmeno', 'model', 'nazev', 'preruseni', 'rychlost_hlasu', 'typ', 'vek', 'vysetreni'];
const snimek = (t: TestovaciSpojeni) => t.hacky.snapshot();
const zarizeni = (t: TestovaciSpojeni, id = 'hugo-01') => t.hacky.overlay([...t.zarizeni.values()]).find((d) => d.id === id)!;

async function provozniParovani(rezervovano?: (id: string) => boolean) {
  const t = await testovaciSpojeni({ rezervovano });
  vi.stubEnv('NODE_ENV', 'production');
  t.jadro.upravZarizeni('hugo-01', { CHILD_NAME: '', CHILD_AGE: '' });
  return t;
}

describe('hello a párování', () => {
  it('neznámý medvídek dostane sparovani_ceka a čeká v aplikaci', async () => {
    const t = await testovaciSpojeni();
    const m = await t.pripoj();
    m.hello({ mac: MAC.toLowerCase() });
    await m.cekej('sparovani_ceka');
    expect(snimek(t).cekajiciNaParovani).toEqual([{ mac: MAC, fw: '28.11. 00:30 (test)', ip: '192.168.1.77', rssi: -54, od: new Date(START).toISOString() }]);
    expect(await m.nic('config')).toBe(true);
    await m.odpoj();
    await az(() => snimek(t).cekajiciNaParovani!.length === 0, 'zmizel z čekajících');
  });

  it('POST /api/parovani založí zařízení, pošle sparovano + celý config a token uloží jen jako hash', async () => {
    const t = await testovaciSpojeni();
    const m = await t.pripoj();
    m.hello();
    await m.cekej('sparovani_ceka');
    const r = await t.sparovat({ mac: MAC, nazev: 'Medvídek Nový', oddeleni: 'EKG', umisteni: 'pokoj 3' });
    expect(r.statusCode).toBe(200);
    const d = r.json();
    expect(d).toMatchObject({ nazev: 'Medvídek Nový', oddeleni: 'EKG', umisteni: 'pokoj 3', mac: MAC, stav: 'online', baterie: null });
    const sparovano = await m.cekej('sparovano');
    expect(sparovano.id).toBe(d.id);
    expect(sparovano.token.length).toBeGreaterThanOrEqual(32);
    const config = await m.cekej('config');
    // nový medvídek bez dítěte: prázdné jméno se neposílá (medvídek by ho bral jako smazání)
    expect(Object.keys(config).sort()).toEqual(CONFIG_KLICE.filter((k) => k !== 'jmeno'));
    expect(config).toMatchObject({ nazev: 'Medvídek Nový', preruseni: true, hlasitost: 75 });
    expect(m.vse.map((z) => z.typ)).toEqual(['sparovani_ceka', 'sparovano', 'config']);
    expect(snimek(t).cekajiciNaParovani).toEqual([]);
    expect(snimek(t).spojeni![d.id]).toMatchObject({ pripojeno: true });
    const soubor = fs.readFileSync(path.join(t.dir, 'parovani.json'), 'utf8');
    expect(soubor).not.toContain(sparovano.token);
    expect(soubor).toContain(createHash('sha256').update(sparovano.token).digest('hex'));
    expect(JSON.stringify(snimek(t))).not.toContain(sparovano.token);
  });

  it('připojení s tokenem → vitej + config; po restartu serveru taky', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    await m.odpoj();
    const m2 = await t.pripoj();
    m2.hello({ token, id: 'hugo-01' });
    expect(await m2.cekej('vitej')).toEqual({ typ: 'vitej', id: 'hugo-01' });
    expect(Object.keys(await m2.cekej('config')).sort()).toEqual(CONFIG_KLICE);

    const po = await testovaciSpojeni({ dir: t.dir });
    po.zarizeni.set('hugo-01', t.zarizeni.get('hugo-01')!);
    const m3 = await po.pripoj();
    m3.hello({ token });
    await m3.cekej('vitej');
  });

  it('špatný token → odmitnuto a zavřít; spárovaný medvídek tím nepřijde o spojení', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    const cizi = await t.pripoj();
    cizi.hello({ token: 'spatny-token' });
    expect(await cizi.cekej('odmitnuto')).toEqual({ typ: 'odmitnuto', duvod: 'neplatný token' });
    await cizi.zavreno;
    expect(t.spravce.pripojeno('hugo-01')).toBe(true);
    expect(m.ws.readyState).toBe(m.ws.OPEN);
  });

  it.each([
    ['spárovaný MAC bez tokenu (po resetu flash)', { token: '' }],
    ['neznámý MAC se starým tokenem', { mac: MAC2, token: 'stary-token' }],
  ])('%s → sparovani_ceka', async (_n, hello) => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    await m.odpoj();
    const m2 = await t.pripoj();
    m2.hello(hello);
    await m2.cekej('sparovani_ceka');
    expect(snimek(t).cekajiciNaParovani).toHaveLength(1);
  });

  it('platný token k zařízení smazanému z yaml → čeká na spárování (token mu nemažeme)', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    await m.odpoj();
    t.zarizeni.delete('hugo-01');
    const m2 = await t.pripoj();
    m2.hello({ token });
    await m2.cekej('sparovani_ceka');
  });

  it('výměna vyžaduje původní adresu, volný záznam a odpojeného medvídka', async () => {
    const t = await provozniParovani();
    const prvni = await t.sparovany('hugo-01', MAC);
    const druhy = await t.pripoj();
    druhy.hello({ mac: MAC2 });
    await druhy.cekej('sparovani_ceka');
    const udaje = { mac: MAC2, id: 'hugo-01', nazev: 'B', oddeleni: 'Odběry', umisteni: '' };
    expect((await t.sparovat(udaje)).statusCode).toBe(409);
    expect(t.spravce.overToken(prvni.token)).toBe('hugo-01');
    await prvni.m.odpoj();
    await az(() => !t.spravce.pripojeno('hugo-01'));
    expect((await t.sparovat({ ...udaje, puvodni_mac: '' })).statusCode).toBe(409);
    expect((await t.sparovat({ ...udaje, oddeleni: 'Neexistuje' })).statusCode).toBe(409);
    expect(t.spravce.overToken(prvni.token)).toBe('hugo-01');
    expect((await t.sparovat(udaje)).statusCode).toBe(200);
    const novy = await druhy.cekej('sparovano');
    expect(t.spravce.overToken(prvni.token)).toBeNull();
    expect(t.spravce.overToken(novy.token)).toBe('hugo-01');
    expect(t.zarizeni.get('hugo-01')!.mac).toBe(MAC2);
  });

  it('po ztrátě tokenu připouští pouze původní vazbu a zachová čekající smazání paměti', async () => {
    const t = await provozniParovani();
    const { m, token } = await t.sparovany('hugo-01');
    await m.odpoj();
    await az(() => !t.spravce.pripojeno('hugo-01'));
    await t.spravce.prikaz('hugo-01', { prikaz: 'vratit' });
    const novy = await t.pripoj();
    novy.hello();
    await novy.cekej('sparovani_ceka');
    const udaje = { mac: MAC, nazev: 'B', oddeleni: 'Odběry', umisteni: '' };
    expect((await t.sparovat(udaje)).statusCode).toBe(409);
    expect((await t.sparovat({ ...udaje, id: 'hugo-02' })).statusCode).toBe(409);
    expect(t.spravce.overToken(token)).toBe('hugo-01');
    expect(t.zarizeni.get('hugo-02')!.mac).toBe('');
    expect((await t.sparovat({ ...udaje, id: 'hugo-01' })).statusCode).toBe(200);
    expect(t.spravce.overToken(token)).toBeNull();
    expect((await novy.cekej('prikaz')).prikaz).toBe('vratit');
    expect(t.spravce.spojeni('hugo-01')?.nepotvrzeno).toBe('vratit');
  });

  it('dva požadavky téže MAC v jedné milisekundě nesdílejí schválení ani odmítnutí', async () => {
    const t = await testovaciSpojeni();
    const prvni = await t.pripoj();
    prvni.hello();
    await prvni.cekej('sparovani_ceka');
    const { od } = snimek(t).cekajiciNaParovani[0];
    const novy = await t.pripoj();
    novy.hello();
    await novy.cekej('sparovani_ceka');
    const dalsi = snimek(t).cekajiciNaParovani[0];
    expect(dalsi.od).not.toBe(od);
    const udaje = { mac: MAC, nazev: 'B', oddeleni: 'EKG', umisteni: '', id: 'hugo-01' };
    const bezKontroly = await t.api.inject({ method: 'POST', url: '/api/parovani', headers: t.hlavicky, payload: udaje });
    expect(bezKontroly.statusCode).toBe(400);
    expect((await t.sparovat({ ...udaje, ceka_od: od })).statusCode).toBe(409);
    const odmitnuto = await t.api.inject({ method: 'DELETE', url: '/api/parovani/' + MAC, headers: t.hlavicky, payload: { od } });
    expect(odmitnuto.statusCode).toBe(404);
    expect(snimek(t).cekajiciNaParovani).toEqual([dalsi]);
    expect((await t.sparovat({ ...udaje, puvodni: undefined })).statusCode).toBe(200);
  });

  it('po ruční změně YAML se v nabídce zobrazuje jen MAC z knihy párování', async () => {
    const t = await testovaciSpojeni();
    t.jadro.upravZarizeni('hugo-01', { mac: MAC2 });
    expect(zarizeni(t).mac).toBe('');
    const { m } = await t.sparovany();
    t.jadro.upravZarizeni('hugo-01', { mac: MAC2 });
    expect(zarizeni(t).mac).toBe(MAC);
    await m.odpoj();
    await az(() => !t.spravce.pripojeno('hugo-01'));
    expect(zarizeni(t).mac).toBe(MAC);
    const r = await t.api.inject({ method: 'POST', url: '/api/zarizeni/hugo-01/odparovat', headers: t.hlavicky, payload: { mac: MAC2 } });
    expect(r.statusCode).toBe(409);
    expect(zarizeni(t).mac).toBe(MAC);
  });

  it('stejný medvídek se připojí znovu → staré spojení se zavře', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    const m2 = await t.pripoj();
    m2.hello({ token });
    await m2.cekej('vitej');
    await m.zavreno;
    expect(t.spravce.pripojeno('hugo-01')).toBe(true);
  });

  it('DELETE /api/parovani/:mac čekajícího odmítne a 10 minut ho nenabízí', async () => {
    const t = await testovaciSpojeni();
    const m = await t.pripoj();
    m.hello();
    await m.cekej('sparovani_ceka');
    const r = await t.api.inject({ method: 'DELETE', url: `/api/parovani/${MAC}`, headers: t.hlavicky, payload: { od: snimek(t).cekajiciNaParovani[0].od } });
    expect(r.json()).toEqual({ ok: true });
    await m.cekej('odmitnuto');
    await m.zavreno;
    const m2 = await t.pripoj();
    m2.hello();
    await m2.cekej('sparovani_ceka');
    expect(snimek(t).cekajiciNaParovani).toEqual([]);
    await m2.odpoj();
    t.hodiny.ted += 11 * 60_000;
    const m3 = await t.pripoj();
    m3.hello();
    await m3.cekej('sparovani_ceka');
    expect(snimek(t).cekajiciNaParovani).toHaveLength(1);
  });

  it('chyby párování jsou česky a vyžadují správce', async () => {
    const t = await testovaciSpojeni();
    const sestra = t.ucty.hlavicky('sestra', ['Odběry']);
    for (const [method, url] of [['POST', '/api/parovani'], ['DELETE', `/api/parovani/${MAC}`], ['POST', '/api/zarizeni/hugo-01/odparovat']] as const) {
      const payload = method === 'POST' ? {} : undefined;
      expect((await t.api.inject({ method, url, payload })).statusCode).toBe(401);
      expect((await t.api.inject({ method, url, payload, headers: sestra })).statusCode).toBe(403);
    }
    expect((await t.sparovat({ mac: MAC, nazev: 'x', oddeleni: '', umisteni: '' })).statusCode).toBe(404); // nečeká
    expect((await t.sparovat({ mac: 'x', nazev: '', oddeleni: '', umisteni: '' })).statusCode).toBe(400);
    const m = await t.pripoj();
    m.hello();
    await m.cekej('sparovani_ceka');
    const r = await t.sparovat({ mac: MAC, id: 'hugo-77', nazev: 'x', oddeleni: '', umisteni: '' });
    expect(r.statusCode).toBe(404);
    expect(r.json().chyba).toMatch(/Zařízení/);
    expect((await t.api.inject({ method: 'DELETE', url: `/api/parovani/${MAC2}`, headers: t.hlavicky, payload: { od: snimek(t).cekajiciNaParovani[0].od } })).statusCode).toBe(404);
  });

  it('odpárování pošle prikaz odparovat a token přestane platit (i offline)', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    const dotaz = { method: 'POST' as const, url: '/api/zarizeni/hugo-01/odparovat', headers: t.hlavicky, payload: { mac: MAC } };
    expect((await t.api.inject(dotaz)).statusCode).toBe(409);
    const stav = { typ: 'stav', hlasitost: 60, jas: 70, ram_kb: 150, uptime_s: 99, rssi: -61, ts: TS };
    m.posli({ ...stav, stav: 'mluví', v_rozhovoru: true });
    await az(() => t.spravce.spojeni('hugo-01')?.v_rozhovoru === true);
    expect((await t.api.inject(dotaz)).statusCode).toBe(409);
    m.posli({ ...stav, stav: 'klid', v_rozhovoru: false });
    await az(() => t.spravce.spojeni('hugo-01')?.stav === 'klid');
    const hotovo = t.api.inject(dotaz);
    const p = await m.cekej('prikaz');
    expect(p.prikaz).toBe('odparovat');
    expect((await t.api.inject(dotaz)).statusCode).toBe(409);
    const soubezny = await t.pripoj();
    soubezny.hello({ token });
    expect((await soubezny.cekej('odmitnuto')).duvod).toMatch(/odpárování/);
    m.posli({ typ: 'ack', id: p.id, ok: true });
    expect((await hotovo).json()).toEqual({ ok: true });
    expect(t.spravce.overToken(token)).toBeNull();
    expect(t.zarizeni.get('hugo-01')!.mac).toBe('');
    await m.zavreno;
    const offline = await t.sparovany('hugo-02');
    await offline.m.odpoj();
    await az(() => !t.spravce.pripojeno('hugo-02'));
    expect((await t.api.inject({ ...dotaz, url: '/api/zarizeni/hugo-02/odparovat' })).statusCode).toBe(200);
    expect(t.spravce.overToken(offline.token)).toBeNull();
  });
});

describe('původní záznam medvídka při párování v provozu', () => {
  const id = 'hugo-01';
  const puvodni = { nazev: 'Medvídek Bruno', umisteni: 'pokoj 12', oddeleni: 'Odběry' };
  const nove = { mac: MAC, nazev: 'B', umisteni: 'pokoj 8', oddeleni: 'EKG' };
  const odparovat = (t: TestovaciSpojeni, vyber: object) => t.api.inject({
    method: 'POST', url: '/api/zarizeni/' + id + '/odparovat', headers: t.hlavicky, payload: { mac: MAC, ...vyber },
  });

  it('vyžaduje přesný původní popis vedle požadovaných změn, bez údajů dítěte', async () => {
    const t = await provozniParovani();
    const m = await t.pripoj();
    m.hello();
    await m.cekej('sparovani_ceka');
    expect((await t.sparovat({ ...nove, puvodni })).statusCode).toBe(400);
    expect(t.zarizeni.size).toBe(2);
    const zmena = { ...nove, id };
    const navic = await t.sparovat({ ...zmena, puvodni: { ...puvodni, CHILD_NAME: 'Zorka' } });
    expect(navic.statusCode).toBe(400);
    expect(navic.body).not.toMatch(/CHILD_NAME|Zorka/);
    const chybne = await t.sparovat({ ...zmena, mac: 12, puvodni_mac: null, puvodni: { nazev: 42, umisteni: [] } });
    expect(chybne.statusCode).toBe(400);
    const typ = 'Chybějící hodnota nebo nesprávný typ.';
    expect(chybne.json().pole).toEqual({
      mac: typ, puvodni_mac: 'Vyberte jednu z povolených hodnot.',
      'puvodni.nazev': typ, 'puvodni.umisteni': typ, 'puvodni.oddeleni': typ,
    });
    for (const popis of [undefined, { ...puvodni, nazev: 'Medvídek Bruno ' },
      { ...puvodni, umisteni: '' }, { ...puvodni, oddeleni: 'EKG' }]) {
      expect((await t.sparovat({ ...zmena, puvodni: popis })).statusCode).toBe(409);
      expect(t.zarizeni.get(id)).toMatchObject({ ...puvodni, mac: '' });
      expect(t.spravce.spojeni(id)).toBeUndefined();
    }
    const r = await t.sparovat({ ...zmena, puvodni });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject(zmena);
    expect(r.json()).not.toHaveProperty('puvodni');
    expect((await m.cekej('sparovano')).id).toBe(id);
  });

  it('nepřepíše změnu v YAML mezi výběrem a zápisem ani nezruší původní vazbu', async () => {
    const t = await provozniParovani();
    const { m, token } = await t.sparovany();
    await m.odpoj();
    await az(() => !t.spravce.pripojeno(id));
    const jiny = await t.pripoj();
    jiny.hello({ mac: MAC2 });
    await jiny.cekej('sparovani_ceka');
    // První výběr čte původní záznam. Teprve skutečný storage.patch uvidí změnu na disku.
    const settings = path.join(t.dir, 'nastaveni.yaml');
    const devices = path.join(t.dir, 'zarizeni.yaml');
    fs.writeFileSync(settings, JSON.stringify(t.nastaveni));
    const uloziste = new YamlStorage({ settings, devices }, () => {});
    const zaznam = (zmena: object) => JSON.stringify({ zarizeni: [{ ...t.zarizeni.get(id), ...zmena }] });
    fs.writeFileSync(devices, zaznam({}));
    expect(uloziste.getDevice(id)).toMatchObject(puvodni);
    expect(uloziste.getSnapshot().chybySouboru).toEqual([]);
    t.jadro.upravZarizeni = (id, zmena) => uloziste.patch(id, zmena);
    for (const text of [zaznam({ umisteni: 'pokoj 9' }), zaznam({ CHILD_NAME: 'Zorka' }),
      zaznam({ pamet: ['soukromý údaj'] }), 'zarizeni: [']) {
      fs.writeFileSync(devices, text);
      const priradit = await t.sparovat({ ...nove, id, mac: MAC2, puvodni });
      const zrusit = await odparovat(t, { puvodni });
      for (const r of [priradit, zrusit]) {
        expect(r.statusCode).toBe(409);
        expect(r.body).not.toMatch(/Zorka|soukromý údaj|pokoj 9/);
      }
      expect(fs.readFileSync(devices, 'utf8')).toBe(text);
      expect(t.spravce.overToken(token)).toBe(id);
      expect(snimek(t).cekajiciNaParovani[0].mac).toBe(MAC2);
    }
    expect(jiny.vse.map((z) => z.typ)).toEqual(['sparovani_ceka']);
  });

  it.each(['odebrání', 'YAML', 'nová vazba'])('výměna při selhání zápisu – %s', async (krok) => {
    const t = await provozniParovani();
    const { m, token } = await t.sparovany();
    await m.odpoj();
    await az(() => !t.spravce.pripojeno(id));
    const nahrada = await t.pripoj();
    nahrada.hello({ mac: MAC2 });
    await nahrada.cekej('sparovani_ceka');
    const zadost = { ...nove, id, mac: MAC2, puvodni_mac: MAC, puvodni };
    const soubor = path.join(t.dir, 'parovani.json');
    const otevrit = () => new Parovani(soubor, () => t.hodiny.ted);
    const snimky: string[] = [];
    t.jadro.onChange(() => snimky.push(zarizeni(t).mac));
    const upravit = t.jadro.upravZarizeni;
    let platnyPredZapisem: boolean | undefined;
    t.jadro.upravZarizeni = (id, zmena) => upravit(id, (d) => {
      const uprava = typeof zmena === 'function' ? zmena(d) : zmena;
      // Po ověření, ale ještě před uložením nového oddělení, znovu otevřeme knihu z disku.
      platnyPredZapisem = otevrit().overit(MAC, token) || t.spravce.overToken(token) !== null;
      if (krok === 'YAML') throw new Error('Zápis YAML selhal');
      return uprava;
    });
    const premenovat = fs.renameSync;
    let zapisy = 0;
    const zapis = vi.spyOn(fs, 'renameSync').mockImplementation((odkud, kam) => {
      if (kam === soubor) {
        zapisy++;
        if ((krok === 'odebrání' && zapisy === 1) || (krok === 'nová vazba' && zapisy === 2)) {
          throw new Error('Zápis knihy selhal');
        }
      }
      premenovat(odkud, kam);
    });
    const r = await t.sparovat(zadost);
    zapis.mockRestore();
    t.jadro.upravZarizeni = upravit;
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain(token);
    expect(nahrada.vse.map((z) => z.typ)).toEqual(['sparovani_ceka']);
    const kniha = otevrit();
    expect(kniha.podleMac(MAC2)).toBeUndefined();
    expect(t.zarizeni.get(id)).toMatchObject(krok === 'nová vazba' ? { ...nove, mac: MAC2 } : { ...puvodni, mac: MAC });
    if (krok === 'odebrání') {
      expect(platnyPredZapisem).toBeUndefined();
      expect(kniha.overit(MAC, token)).toBe(true);
      expect(t.spravce.overToken(token)).toBe(id);
      expect(zarizeni(t).mac).toBe(MAC);
      return;
    }
    expect(platnyPredZapisem).toBe(false);
    expect(r.json().chyba).toContain('bez párování');
    expect(kniha.macPodleId(id)).toBeUndefined();
    expect(t.spravce.overToken(token)).toBeNull();
    expect(snimky.at(-1)).toBe('');
    expect(snimek(t).spojeni[id]).toBeUndefined();
    expect(zarizeni(t)).toMatchObject({ mac: '', stav: 'offline', posledni_aktivita: '' });
    expect((await t.sparovat(zadost)).statusCode).toBe(409);
    const puvodniMedvidek = await t.pripoj();
    puvodniMedvidek.hello({ id, token });
    await puvodniMedvidek.cekej('sparovani_ceka');
    expect(t.spravce.posliConfig(id)).toBe(false);
    expect(puvodniMedvidek.vse.map((z) => z.typ)).toEqual(['sparovani_ceka']);
    expect(otevrit().idcka()).toEqual([]);
  });

  it('při zápisu ještě jednou ověří oddělení, návštěvu, zápůjčku a čekající vrácení', async () => {
    let doma = false;
    const t = await provozniParovani(() => doma);
    const { m, token } = await t.sparovany();
    await m.odpoj();
    await az(() => !t.spravce.pripojeno(id));
    const jiny = await t.pripoj();
    jiny.hello({ mac: MAC2 });
    await jiny.cekej('sparovani_ceka');
    const ulozit = t.jadro.upravZarizeni;
    for (const zmenit of [
      () => { t.nastaveni.oddeleni = ['Odběry']; },
      () => t.f2.navstevy.vydat({
        zarizeni: id, nazev_zarizeni: puvodni.nazev, oddeleni: puvodni.oddeleni, umisteni: puvodni.umisteni,
        dite_jmeno: 'Zorka', dite_vek: '8', jazyk: 'cs', vysetreni: 'ekg',
      }),
      () => { doma = true; },
      () => t.spravce.pripravitVraceni(id),
    ]) {
      t.jadro.upravZarizeni = (id, zmena) => { zmenit(); return ulozit(id, zmena); };
      expect((await t.sparovat({ ...nove, mac: MAC2, id, puvodni })).statusCode).toBe(409);
      expect(t.zarizeni.get(id)).toMatchObject({ ...puvodni, mac: MAC });
      expect(t.spravce.overToken(token)).toBe(id);
      t.nastaveni.oddeleni = ['Odběry', 'EKG'];
      if (t.f2.navstevy.aktivni(id)) t.f2.navstevy.ukoncit(id);
      doma = false;
    }
    expect(t.spravce.spojeni(id)?.nepotvrzeno).toBe('vratit');
  });

  it('před odesláním trvale odebere přístup a do potvrzení drží ID i MAC', async () => {
    const t = await testovaciSpojeni({ casy: { ackMs: 3000 } });
    vi.stubEnv('NODE_ENV', 'production');
    t.jadro.upravZarizeni(id, { CHILD_NAME: '', CHILD_AGE: '' });
    const { m, token } = await t.sparovany();
    const stav = { typ: 'stav', hlasitost: 60, jas: 70, ram_kb: 150, uptime_s: 99, rssi: -61, ts: TS };
    m.posli({ ...stav, stav: 'klid', v_rozhovoru: false });
    await az(() => t.spravce.spojeni(id)?.stav === 'klid');
    const najit = t.spravce.prikaz(id, { prikaz: 'najit' });
    const puvodniPrikaz = await m.cekej('prikaz');
    const hotovo = odparovat(t, { puvodni });
    const prikaz = await m.cekej('prikaz');
    expect(prikaz.prikaz).toBe('odparovat');
    expect(t.spravce.overToken(token)).toBeNull();
    const znovu = new Parovani(path.join(t.dir, 'parovani.json'), () => t.hodiny.ted);
    expect(znovu.overit(MAC, token)).toBe(false);
    expect(znovu.macPodleId(id)).toBeUndefined();
    expect(snimek(t).spojeni[id]?.nepotvrzeno).toBe('odparovat');
    expect(zarizeni(t).mac).toBe(MAC);
    expect(t.spravce.overlay([t.zarizeni.get(id)!])[0].mac).toBe('');
    expect(t.spravce.posliConfig(id)).toBe(false);
    expect((await t.spravce.prikaz(id, { prikaz: 'najit' })).ok).toBe(false);

    for (const udaje of [{ token }, {}, { mac: MAC2, id }]) {
      const soubezny = await t.pripoj();
      soubezny.hello(udaje);
      expect((await soubezny.cekej('odmitnuto')).duvod).toMatch(/odpárování/);
    }
    const nahrada = await t.pripoj();
    nahrada.hello({ mac: MAC2 });
    await nahrada.cekej('sparovani_ceka');
    expect((await t.sparovat({ ...nove, mac: MAC2, id, puvodni, puvodni_mac: '' })).statusCode).toBe(409);
    expect((await odparovat(t, { puvodni })).statusCode).toBe(409);

    // Starý příkaz, řeč, stav ani upozornění už nesmí mít účinek.
    m.posli({ typ: 'ack', id: puvodniPrikaz.id, ok: true });
    m.posli({ ...stav, stav: 'mluví', v_rozhovoru: true });
    m.posli({ typ: 'replika', kdo: 'dite', text: 'Pozdní zpráva', stt_ms: 400, ts: TS });
    m.posli({ typ: 'upozorneni', id: '9f3a00aa0001e240', uroven: 'nalehave', popis: 'Pozdě', citace: '', ts: TS });
    let precteno = false;
    m.ws.once('pong', () => { precteno = true; });
    m.ws.ping();
    await az(() => precteno);
    expect(snimek(t).spojeni[id]).toMatchObject({ nepotvrzeno: 'odparovat', stav: 'klid', v_rozhovoru: false });
    expect(t.f2.prepisy.nacti(id)).toEqual([]);
    expect(t.f2.upozorneni.vse()).toEqual([]);
    expect(m.vse.some((z) => z.typ === 'upozorneni_ack')).toBe(false);

    m.posli({ typ: 'ack', id: prikaz.id, ok: true });
    expect((await hotovo).json()).toEqual({ ok: true });
    expect((await najit).ok).toBe(false);
    expect(snimek(t).spojeni[id]).toBeUndefined();
    expect(zarizeni(t).mac).toBe('');
    expect((await t.sparovat({ ...nove, mac: MAC2, id, puvodni })).statusCode).toBe(200);
  });

  it('před příkazem ověří záznam a při ztrátě potvrzení přesto zruší přístup', async () => {
    const t = await provozniParovani();
    const { m, token } = await t.sparovany();
    m.posli({ typ: 'stav', hlasitost: 60, jas: 70, ram_kb: 150, uptime_s: 99, rssi: -61, ts: TS, stav: 'klid', v_rozhovoru: false });
    await az(() => t.spravce.spojeni(id)?.stav === 'klid');
    expect((await odparovat(t, {})).statusCode).toBe(409);
    expect((await odparovat(t, { puvodni: { ...puvodni, umisteni: 'pokoj 9' } })).statusCode).toBe(409);
    const zapis = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('Zápis selhal'); });
    const chyba = await odparovat(t, { puvodni });
    zapis.mockRestore();
    expect(chyba.statusCode).toBe(503);
    expect(chyba.json().chyba).toMatch(/nepodařilo zrušit/);
    expect(t.spravce.overToken(token)).toBe(id);
    expect(zarizeni(t).mac).toBe(MAC);
    expect(m.vse.some((z) => z.typ === 'prikaz')).toBe(false);
    const zruseni = odparovat(t, { puvodni });
    expect((await m.cekej('prikaz')).prikaz).toBe('odparovat');
    t.jadro.upravZarizeni(id, { umisteni: 'pokoj 9' });
    // Bez ack. Změnu provedenou po příkazu už odpárování nesmí přepsat.
    expect((await zruseni).json()).toEqual({ ok: true });
    expect(t.spravce.overToken(token)).toBeNull();
    expect(t.zarizeni.get(id)).toMatchObject({ mac: '', umisteni: 'pokoj 9' });
  });

  it('nový záznam nevyžaduje původní popis, odpárovat lze i bez spojení', async () => {
    const t = await provozniParovani();
    const m = await t.pripoj();
    m.hello();
    await m.cekej('sparovani_ceka');
    const r = await t.sparovat(nove);
    expect(r.statusCode).toBe(200);
    const { id, nazev, oddeleni, umisteni } = r.json();
    const { token } = await m.cekej('sparovano');
    await m.odpoj();
    await az(() => !t.spravce.pripojeno(id));
    const zruseni = await t.api.inject({
      method: 'POST', url: '/api/zarizeni/' + id + '/odparovat', headers: t.hlavicky,
      payload: { mac: MAC, puvodni: { nazev, oddeleni, umisteni } },
    });
    expect(zruseni.statusCode).toBe(200);
    expect(zruseni.json()).toEqual({ ok: true });
    expect(t.spravce.overToken(token)).toBeNull();
  });
});

describe('hygiena protokolu', () => {
  it('prohlížeč (hlavička Origin) ani jiná cesta se nepřipojí', async () => {
    const t = await testovaciSpojeni();
    const status = await new Promise<number>((ok) => {
      void import('node:http').then(({ request }) => {
        const q = request({ port: t.port, host: '127.0.0.1', path: '/ws/zarizeni', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version': '13', Origin: 'http://evil.example' } });
        q.on('response', (r) => ok(r.statusCode!));
        q.on('upgrade', () => ok(101));
        q.on('error', () => ok(0));
        q.end();
      });
    });
    expect(status).toBe(403);
    await expect(FalesnyMedvidek.pripoj(t.port, '/ws/jina')).rejects.toThrow();
    expect((await fetch(`http://127.0.0.1:${t.port}/api/stav`)).status).toBe(404);
  });

  it('přijme handshake přesně jako firmware (pevný Sec-WebSocket-Key)', async () => {
    const t = await testovaciSpojeni();
    const status = await new Promise<number>((ok) => {
      void import('node:net').then(({ connect }) => {
        const s = connect(t.port, '127.0.0.1', () => s.write('GET /ws/zarizeni HTTP/1.1\r\nHost: x:3001\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'));
        s.once('data', (d) => { ok(Number(String(d).split(' ')[1])); s.destroy(); });
      });
    });
    expect(status).toBe(101);
  });

  it.each([
    ['první zpráva není hello', { typ: 'replika', kdo: 'dite', text: 'x' }],
    ['rozbitý JSON', '{"typ":'],
    ['hello s nesmyslným MAC', { typ: 'hello', mac: 'nesmysl' }],
  ])('%s → spojení zavřeno', async (_n, prvni) => {
    const t = await testovaciSpojeni();
    const m = await t.pripoj();
    m.posli(prvni);
    await m.zavreno;
  });

  it('bez hello do limitu, po příliš velké zprávě nebo po dlouhém tichu spojení zavře', async () => {
    const t = await testovaciSpojeni({ casy: { helloMs: 80, necinnostMs: 250 } });
    await (await t.pripoj()).zavreno;
    const velky = await t.pripoj();
    velky.posli(JSON.stringify({ typ: 'hello', x: 'a'.repeat(80_000) }));
    await velky.zavreno;
    const tichy = await t.pripoj();
    tichy.hello();
    await tichy.cekej('sparovani_ceka');
    await tichy.zavreno;
  });

  it('čekajících je nejvýš 20', async () => {
    const t = await testovaciSpojeni();
    for (let i = 0; i < 22; i++) {
      const m = await t.pripoj();
      m.hello({ mac: `AA:AA:AA:AA:AA:${i.toString(16).padStart(2, '0')}` });
    }
    await new Promise((r) => setTimeout(r, 200));
    expect(snimek(t).cekajiciNaParovani).toHaveLength(20);
  });

  it('nespárovaný medvídek nemůže nic zapsat; neznámé zprávy spárovaného spojení neshodí', async () => {
    const t = await testovaciSpojeni();
    const ceka = await t.pripoj();
    ceka.hello({ mac: MAC2 });
    await ceka.cekej('sparovani_ceka');
    ceka.posli({ typ: 'replika', kdo: 'dite', text: 'táta mě bije', ts: TS });
    ceka.posli({ typ: 'upozorneni', id: 'x', uroven: 'nalehave', popis: 'p', citace: 'c', ts: TS });
    expect(await ceka.nic('upozorneni_ack')).toBe(true);
    expect(t.f2.upozorneni.vse()).toEqual([]);

    const { m } = await t.sparovany();
    m.posli({ typ: 'neco_noveho' });
    m.posli('nesmysl');
    m.posli({ typ: 'upozorneni', id: 'u1', uroven: 'info', popis: 'p', citace: 'c', ts: TS });
    await m.cekej('upozorneni_ack');
  });
});

describe('události', () => {
  const stav = (navic = {}) => ({ typ: 'stav', stav: 'mluví', v_rozhovoru: true, hlasitost: 60, jas: 70, ram_kb: 150, uptime_s: 99, rssi: -61, fw: '28.11.', ts: TS, ...navic });

  it('stav → snapshot.spojeni a přehled (online/chyba, aktivita, baterie neznámá); po odpojení offline', async () => {
    const t = await testovaciSpojeni();
    t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, baterie: 90, stav: 'nabíjí' });
    expect(zarizeni(t)).toMatchObject({ stav: 'offline', aktivita: 'klid', baterie: null, posledni_aktivita: '' });
    const { m } = await t.sparovany();
    const zmeny = t.zmeny.pocet;
    m.posli(stav());
    await az(() => snimek(t).spojeni!['hugo-01'].stav === 'mluví');
    expect(t.zmeny.pocet).toBeGreaterThan(zmeny);
    expect(snimek(t).spojeni!['hugo-01']).toEqual({ pripojeno: true, posledni_kontakt: new Date(START).toISOString(), stav: 'mluví', v_rozhovoru: true, hlasitost: 60, jas: 70, ram_kb: 150, uptime_s: 99, rssi: -61, fw: '28.11.', ip: '192.168.1.77', ota: null, faze: null, jazyk: null, dychani: false, strach_pred: null, strach_po: null });
    expect(t.spravce.spojeni('hugo-01')?.v_rozhovoru).toBe(true);
    expect(zarizeni(t)).toMatchObject({ stav: 'online', aktivita: 'mluví', baterie: null, firmware_verze: '28.11.', posledni_aktivita: new Date(START).toISOString() });

    m.posli(stav({ stav: 'chyba' }));
    await az(() => zarizeni(t).stav === 'chyba');
    m.posli(stav({ stav: 'něco nového' }));
    await az(() => zarizeni(t).stav === 'online' && zarizeni(t).aktivita === 'klid');
    expect(t.spravce.spojeni('hugo-01')?.stav).toBeNull();

    t.hodiny.ted += 5000;
    await m.odpoj();
    await az(() => !t.spravce.pripojeno('hugo-01'));
    expect(zarizeni(t)).toMatchObject({ stav: 'offline', aktivita: 'klid', posledni_aktivita: new Date(START).toISOString() });
    expect(snimek(t).spojeni!['hugo-01']).toMatchObject({ pripojeno: false, stav: null, v_rozhovoru: false, hlasitost: null, rssi: null });
    // „naposledy viděn" přežije restart, ale od startu se neozval
    const po = await testovaciSpojeni({ dir: t.dir });
    expect(zarizeni(po)).toMatchObject({ stav: 'offline', posledni_aktivita: new Date(START).toISOString() });
    expect(snimek(po).spojeni!['hugo-01'].posledni_kontakt).toBeNull();
  });

  it('přepis, klasifikace a latence tečou jako dřív; dlouhý text se zkrátí, neztratí', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    m.posli({ typ: 'rozhovor_start', ts: TS });
    m.posli({ typ: 'replika', kdo: 'dite', text: 'Já se moc bojím', stt_ms: 400, ts: TS + 1 });
    m.posli({ typ: 'replika', kdo: 'hugo', text: 'x'.repeat(3500), claude_ms: 900, tts_ms: 300, ts: TS + 2 });
    m.posli({ typ: 'chyba', faze: 'claude', zprava: 'HTTP 529', ts: TS + 3 });
    m.posli({ typ: 'chyba', faze: 'soniox', zprava: 'spadlo', ts: TS + 3 });
    m.posli({ typ: 'rozhovor_konec', duvod: 'chyby', delka_s: 30, kol: 2, ts: TS + 4 });
    await az(() => t.f2.prepisy.nacti('hugo-01').length === 6, 'všech 6 událostí');
    await t.f2.dokoncit();
    const p = t.f2.prepisy.nacti('hugo-01') as any[];
    expect(p.map((u) => u.typ)).toEqual(['rozhovor_start', 'replika', 'replika', 'chyba', 'chyba', 'rozhovor_konec']);
    expect(p[1]).toMatchObject({ text: 'Já se moc bojím', stt_ms: 400, uroven: 'dulezite', cas: new Date(START + 1000).toISOString() });
    expect(p[2]).toMatchObject({ claude_ms: 900, tts_first_ms: 300 });
    expect(p[2].text).toHaveLength(2000);
    expect(p[3]).toMatchObject({ faze: 'llm', zprava: 'Nepodařilo se připravit odpověď.' });
    expect(p[4]).toMatchObject({ faze: 'stt', zprava: 'Nepodařilo se rozpoznat řeč.' });
    expect(p[5]).toMatchObject({ delka_s: 30, repliky: 2, duvod: 'chyba' });
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'dulezite', zdroj: 'klasifikator', zarizeni: 'hugo-01' }]);
  });

  it('hodiny medvídka o 40 s pozadu: časy se srovnají podle stavu, nic nového se nezahodí', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    await t.hacky.noveDite('hugo-01');
    t.hodiny.ted += 10_000;
    const hodinyMedvidka = Math.floor((t.hodiny.ted - 40_000) / 1000);
    m.posli(stav({ stav: 'klid', ts: hodinyMedvidka }));
    m.posli({ typ: 'rozhovor_start', ts: hodinyMedvidka });
    m.posli({ typ: 'replika', kdo: 'hugo', text: 'ahoj', ts: hodinyMedvidka });
    await az(() => t.f2.prepisy.nacti('hugo-01').length === 2, 'uložené obě');
    expect(Math.abs(Date.parse(t.f2.prepisy.nacti('hugo-01')[0].cas) - t.hodiny.ted)).toBeLessThan(2000);
  });

  it('upozornění: uloží, hned potvrdí, opakování potvrdí znovu bez duplicity – i po restartu', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    const u = { typ: 'upozorneni', id: '9f3a00aa0001e240', uroven: 'nalehave', popis: 'p'.repeat(250), citace: 'c'.repeat(1500), ts: TS };
    m.posli(u);
    expect(await m.cekej('upozorneni_ack')).toEqual({ typ: 'upozorneni_ack', id: u.id });
    expect(t.f2.upozorneni.vse()).toHaveLength(1); // uložené dřív, než přišlo potvrzení
    m.posli(u);
    await m.cekej('upozorneni_ack');
    expect(t.f2.upozorneni.vse()).toHaveLength(1);
    expect(t.f2.upozorneni.vse()[0].popis).toHaveLength(200);

    const po = await testovaciSpojeni({ dir: t.dir });
    const m2 = await po.pripoj();
    m2.hello({ token });
    await m2.cekej('vitej');
    m2.posli(u);
    await m2.cekej('upozorneni_ack');
    expect(po.f2.upozorneni.vse()).toHaveLength(1);
    expect(po.f2.prepisy.nacti('hugo-01').filter((x) => x.typ === 'upozorneni')).toHaveLength(1);
  });

  it('potvrdí původní volání i připojenou značku po smazání přepisu, příjem nového dítěte zůstane volný', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    const u = { typ: 'upozorneni', id: 'puvodni', uroven: 'nalehave', popis: 'Volá sestru', citace: 'Pomoc', ts: TS };
    for (const id of ['puvodni', 'dalsi']) {
      m.posli({ ...u, id });
      expect(await m.cekej('upozorneni_ack')).toMatchObject({ id });
    }
    const [puvodni] = t.f2.upozorneni.vse();
    expect(puvodni.opakovani).toBe(2);
    t.f2.upozorneni.jdu(puvodni.id, 'Jana');
    t.hodiny.ted += 100;
    await t.f2.hooks.noveDite('hugo-01');
    t.hodiny.ted += 700;
    await t.f2.hooks.noveDite('hugo-01');

    const po = await testovaciSpojeni({ dir: t.dir });
    po.hodiny.ted += 4_000;
    const opet = await po.pripoj();
    opet.hello({ token });
    await opet.cekej('vitej');
    for (const id of ['puvodni', 'dalsi']) {
      opet.posli({ ...u, id });
      expect(await opet.cekej('upozorneni_ack')).toMatchObject({ id });
    }
    expect(po.f2.prepisy.nacti('hugo-01')).toEqual([]);
    expect(po.f2.upozorneni.vse()).toMatchObject([{ id: puvodni.id, predchozi: true, stav: 'jde', opakovani: 2 }]);
    opet.posli({ ...u, id: 'nove', ts: TS + 4 });
    await opet.cekej('upozorneni_ack');
    expect(po.f2.upozorneni.vse()).toMatchObject([
      { stav: 'nove', volat: true, citace: 'Pomoc' }, { id: puvodni.id, predchozi: true, stav: 'jde' },
    ]);
    expect(JSON.stringify(po.f2.hooks.snapshot())).not.toContain('prijate');
    expect(po.f2.prepisy.nacti('hugo-01')).toHaveLength(1);
    po.hodiny.ted += 20_000;
    expect(po.f2.upozorneni.eskalovatVolani()).toMatchObject([{ stav: 'nove', volat: true }]);
  });

  it.each([undefined, TS, TS - 999_999, TS + 999_999])('nejasná návštěva kvůli ts %s neprozradí obsah nové sestře', async (ts) => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    t.hodiny.ted += 250;
    await t.f2.hooks.noveDite('hugo-01');
    t.hodiny.ted += 4_000;
    const u = { typ: 'upozorneni', id: 'spatny-cas', uroven: 'nalehave', popis: 'Tajný popis', citace: 'Tajná věta', ts };
    for (let i = 0; i < 2; i++) {
      m.posli(u);
      expect(await m.cekej('upozorneni_ack')).toMatchObject({ id: u.id });
    }
    expect(t.f2.prepisy.nacti('hugo-01')).toEqual([]);
    expect(t.f2.upozorneni.vse()).toMatchObject([{
      stav: 'nove', predchozi: true, neurcene: true, volat: true, citace: '', oddeleni: '', umisteni: '', nazev_zarizeni: 'hugo-01',
    }]);
    expect(fs.readFileSync(path.join(t.dir, 'upozorneni.jsonl'), 'utf8')).not.toMatch(/Tajn|Bruno/);
  });

  it('neznámá úroveň se bere jako důležité, chybějící ts jako teď', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    m.posli({ typ: 'upozorneni', id: 42, uroven: 'panika', popis: 'p', citace: 'c', ts: 12 });
    expect(await m.cekej('upozorneni_ack')).toEqual({ typ: 'upozorneni_ack', id: '42' });
    expect(t.f2.upozorneni.vse()[0]).toMatchObject({ uroven: 'dulezite', cas: new Date(START).toISOString() });
  });

  it('když upozornění nejde uložit, nepotvrdí ho (medvídek ho pošle znovu)', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    fs.mkdirSync(path.join(t.dir, 'upozorneni.jsonl'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const u = { typ: 'upozorneni', id: 'a1', uroven: 'nalehave', popis: 'p', citace: 'c', ts: TS };
    m.posli(u);
    expect(await m.nic('upozorneni_ack')).toBe(true);
    fs.rmdirSync(path.join(t.dir, 'upozorneni.jsonl'));
    m.posli(u);
    await m.cekej('upozorneni_ack');
    expect(t.f2.upozorneni.vse()).toHaveLength(1);
  });

  it('paměť: přidání do yaml a smazání všeho', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    m.posli({ typ: 'pamet', akce: 'pridano', fakt: 'má psa Bertíka', ts: TS });
    await az(() => t.fakta.length === 1);
    expect(t.fakta).toEqual([['hugo-01', 'má psa Bertíka']]);
    t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, pamet: ['má psa Bertíka'] });
    m.posli({ typ: 'pamet', akce: 'smazano_vse', fakt: '' });
    await az(() => t.zarizeni.get('hugo-01')!.pamet.length === 0);
  });

  it.each([
    [true, 'Medvídek ohlásil dokončení aktualizace.'],
    [false, 'Medvídek ohlásil chybu při aktualizaci.'],
  ] as const)('uchová čas a výsledek aktualizace po odpojení bez zprávy ze zařízení (ok=%s)', async (ok, zprava) => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    m.posli({ typ: 'ota', ok, zprava: 'HTTP 404 zkušební soukromá zpráva', detail: 'interní' });
    await az(() => snimek(t).spojeni!['hugo-01'].ota !== null);
    const hlaseni = { ok, zprava, cas: new Date(START).toISOString() };
    expect(snimek(t).spojeni!['hugo-01'].ota).toEqual(hlaseni);
    await m.odpoj();
    await az(() => !t.spravce.pripojeno('hugo-01'));
    expect(snimek(t).spojeni!['hugo-01'].ota).toEqual(hlaseni);
  });

  it('do konzole nejde token ani slova dítěte', async () => {
    const vypisy: unknown[] = [];
    for (const m of ['log', 'warn', 'error', 'info', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a) => { vypisy.push(...a); });
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    m.posli({ typ: 'replika', kdo: 'dite', text: 'x'.repeat(5000) + ' tajna veta', ts: TS });
    m.posli('{"typ":"replika","text":"tajna veta');
    m.posli({ typ: 'upozorneni', id: 'z', uroven: 'nalehave', popis: 'tajny popis', citace: 'tajna veta', ts: TS });
    await m.cekej('upozorneni_ack');
    await m.odpoj();
    const cizi = await t.pripoj();
    cizi.hello({ token: 'hadany-token-123' });
    await cizi.cekej('odmitnuto');
    const text = vypisy.map(String).join('\n');
    for (const tajne of [token, 'hadany-token-123', 'tajna veta', 'tajny popis']) expect(text).not.toContain(tajne);
  });
});

describe('automatický config v produkci', () => {
  const id = 'hugo-01';
  const volny = { CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '', jazyk: 'cs' } as const;
  const dite = { CHILD_NAME: 'Zorka', CHILD_AGE: '8', PROCEDURE: 'ekg', jazyk: 'sk' } as const;
  const udaje = { jmeno: 'Zorka', vek: '8', vysetreni: 'ekg', jazyk: 'sk' } as const;
  const vydani = { prikaz: 'vydat', ...udaje, zacit: false } as const;
  const navsteva = {
    zarizeni: id, nazev_zarizeni: 'Medvídek Bruno', umisteni: 'pokoj 12', oddeleni: 'Odběry',
    dite_jmeno: dite.CHILD_NAME, dite_vek: dite.CHILD_AGE, vysetreni: dite.PROCEDURE, jazyk: dite.jazyk,
  };
  const bezDitete = (z: Record<string, unknown>) => {
    expect(z).toMatchObject({ typ: 'config', nazev: 'Medvídek Bruno' });
    for (const k of Object.keys(udaje)) expect(z).not.toHaveProperty(k);
  };
  async function pripojit() {
    const t = await testovaciSpojeni({ casy: { ackMs: 2000 } });
    vi.stubEnv('NODE_ENV', 'production');
    t.jadro.upravZarizeni(id, volny);
    const { m, token } = await t.sparovany();
    return { t, m, token };
  }

  it('při neúspěšném zápisu knihy neodejde dítě ani během změny YAML a jejího vrácení', async () => {
    const { t, m } = await pripojit();
    t.jadro.upravZarizeni(id, dite);
    const zapis = vi.spyOn(fs, 'openSync').mockImplementationOnce(() => { throw new Error('Zápis selhal'); });
    expect(() => t.f2.navstevy.vydat(navsteva)).toThrow('Zápis selhal');
    zapis.mockRestore();
    t.jadro.upravZarizeni(id, volny);
    // Změna hlasitosti dorazí až za všemi případnými mezisnímky.
    t.jadro.upravZarizeni(id, { DEFAULT_VOLUME: 34 });
    expect(await m.cekej('config')).toEqual({ typ: 'config', hlasitost: 34 });
    const configy = m.vse.filter((z) => z.typ === 'config');
    expect(configy).toHaveLength(2);
    bezDitete(configy[0]);
    expect(m.vse.some((z) => z.typ === 'prikaz')).toBe(false);
  });

  it('po změně YAML propustí hlasitost, údaje až po zápisu návštěvy a po každé dokončené opravě', async () => {
    const { t, m } = await pripojit();
    t.jadro.upravZarizeni(id, { ...dite, DEFAULT_VOLUME: 35 });
    expect(await m.cekej('config')).toEqual({ typ: 'config', hlasitost: 35 });
    t.f2.navstevy.vydat(navsteva);
    expect(await m.cekej('config')).toEqual({ typ: 'config', ...udaje });
    const odeslano = t.spravce.prikaz(id, vydani);
    const prikaz = await m.cekej('prikaz');
    expect(prikaz).toMatchObject(vydani);
    m.posli({ typ: 'ack', id: prikaz.id, ok: true });
    expect((await odeslano).ok).toBe(true);

    t.jadro.upravZarizeni(id, { CHILD_AGE: '9', DEFAULT_VOLUME: 36 });
    expect(await m.cekej('config')).toEqual({ typ: 'config', hlasitost: 36 });
    t.f2.navstevy.upravit(id, { dite_vek: '9' });
    expect(await m.cekej('config')).toEqual({ typ: 'config', ...udaje, vek: '9' });
    t.spravce.pripravitVraceni(id);
    t.jadro.upravZarizeni(id, volny);
    expect(await m.cekej('config')).toEqual({ typ: 'config', jmeno: '', vek: '' });
    t.f2.navstevy.ukoncit(id);
    t.jadro.upravZarizeni(id, { DEFAULT_VOLUME: 37 });
    expect(await m.cekej('config')).toEqual({ typ: 'config', hlasitost: 37 });
  });

  it.each([
    { rozdil: 'vyšetření', zmena: { vysetreni: 'uzv' as const } },
    { rozdil: 'místnost', zmena: { umisteni: 'pokoj 15' } },
    { rozdil: 'označení medvídka', zmena: { nazev_zarizeni: 'Medvídek Eda' } },
  ])('po připojení čeká config i odložené vydání na shodu s návštěvou – $rozdil', async ({ zmena }) => {
    const { t, m, token } = await pripojit();
    await m.odpoj();
    await az(() => !t.spravce.pripojeno(id));
    t.jadro.upravZarizeni(id, dite);
    const bezNavstevy = await t.pripoj();
    bezNavstevy.hello({ token });
    bezDitete(await bezNavstevy.cekej('config'));
    await bezNavstevy.odpoj();
    await az(() => !t.spravce.pripojeno(id));
    t.f2.navstevy.vydat(navsteva);
    await t.spravce.prikaz(id, vydani);
    t.f2.navstevy.upravit(id, zmena);
    const druhy = await t.pripoj();
    druhy.hello({ token });
    bezDitete(await druhy.cekej('config'));
    t.jadro.upravZarizeni(id, { DEFAULT_VOLUME: 38 });
    expect(await druhy.cekej('config')).toEqual({ typ: 'config', hlasitost: 38 });
    expect(druhy.vse.some((z) => z.typ === 'prikaz')).toBe(false);
    expect(t.spravce.spojeni(id)?.nepotvrzeno).toBe('vydat');
    t.f2.navstevy.upravit(id, {
      vysetreni: navsteva.vysetreni, nazev_zarizeni: navsteva.nazev_zarizeni, umisteni: navsteva.umisteni,
    });
    expect(await druhy.cekej('config')).toEqual({ typ: 'config', ...udaje });
    const treti = await t.pripoj();
    treti.hello({ token });
    expect(await treti.cekej('config')).toMatchObject(udaje);
    const prikaz = await treti.cekej('prikaz');
    expect(prikaz).toMatchObject(vydani);
    treti.posli({ typ: 'ack', id: prikaz.id, ok: true });
    await az(() => !t.spravce.spojeni(id)?.nepotvrzeno);
    expect(fs.readFileSync(path.join(t.dir, 'parovani.json'), 'utf8')).not.toContain(dite.CHILD_NAME);
  });

  it('nevezme cizí oddělení ani jiné jméno a po odebrání párování už nic nepošle', async () => {
    const { t, m } = await pripojit();
    t.jadro.upravZarizeni(id, dite);
    for (const n of [{ ...navsteva, oddeleni: 'EKG' }, { ...navsteva, dite_jmeno: 'Tonda' }]) {
      t.f2.navstevy.vydat(n);
      expect(t.spravce.posliConfig(id)).toBe(true);
      bezDitete(await m.cekej('config'));
    }
    // Při smazání může starý socket ještě čekat na potvrzení příkazu odparovat.
    t.spravce.zarizeniSmazano(id);
    const konec = await m.cekej('prikaz');
    expect(konec.prikaz).toBe('odparovat');
    t.f2.navstevy.vydat(navsteva);
    expect(t.spravce.posliConfig(id)).toBe(false);
    m.posli({ typ: 'ack', id: konec.id, ok: true });
    await m.zavreno;
    expect(m.vse.filter((z) => z.typ === 'config')).toHaveLength(3);
  });

  it('schválený jazyk a kontext jdou samostatně, domů jen domácí profil bez čekajícího vydání', async () => {
    const { t, m, token } = await pripojit();
    t.jadro.upravZarizeni(id, dite);
    t.f2.navstevy.vydat(navsteva);
    await m.cekej('config');
    for (const zmena of [{ jazyk: 'sk' }, { kontext: 'Zkušební profil' }] as const) {
      expect(t.spravce.posliConfig(id, zmena)).toBe(true);
      expect(await m.cekej('config')).toEqual({ typ: 'config', ...zmena });
    }
    await m.odpoj();
    await az(() => !t.spravce.pripojeno(id));
    await t.spravce.prikaz(id, vydani);
    // Běžné testovací jádro nemá domácí službu. Doplníme její izolovanou projekci.
    let jazyk: 'en' | 'uk' = 'en';
    t.spravce['d'].domov = {
      rezervovano: (kdo) => kdo === id, zprava: () => true,
      konfigurace: (d) => ({ ...d, ...volny, jazyk, DEFAULT_VOLUME: 19 }),
    };
    const doma = await t.pripoj();
    doma.hello({ token });
    const config = await doma.cekej('config');
    expect(config).toMatchObject({ hlasitost: 19, jazyk: 'en', vek: '', vysetreni: '' });
    expect(config).not.toHaveProperty('jmeno');
    expect(t.spravce.posliConfig(id, { kontext: 'Zkušební profil' })).toBe(false);
    jazyk = 'uk';
    t.jadro.notifyChange();
    expect(await doma.cekej('config')).toEqual({ typ: 'config', jazyk, vek: '', vysetreni: '' });
    expect(doma.vse.some((z) => z.typ === 'prikaz')).toBe(false);
    expect(JSON.stringify(doma.vse)).not.toContain(dite.CHILD_NAME);
  });

  it('po pádu před vyčištěním zůstane vrácení i po ack, až čisté opakování ho uvolní', async () => {
    const { t, m, token } = await pripojit();
    const puvodni = t.jadro.upravZarizeni(id, dite);
    t.f2.navstevy.vydat(navsteva);
    await m.cekej('config');
    t.spravce.pripravitVraceni(id);
    await m.odpoj();
    const po = await testovaciSpojeni({ dir: t.dir, casy: { ackMs: 2000 } });
    po.zarizeni.set(id, puvodni);
    const znovu = await po.pripoj();
    znovu.hello({ token });
    bezDitete(await znovu.cekej('config'));
    const mazani = await znovu.cekej('prikaz');
    expect(mazani.prikaz).toBe('vratit');
    znovu.posli({ typ: 'ack', id: mazani.id, ok: true });
    znovu.posli({ typ: 'stav', stav: 'klid', v_rozhovoru: false, hlasitost: 46, ts: TS });
    await az(() => po.spravce.spojeni(id)?.hlasitost === 46);
    expect(po.spravce.spojeni(id)?.nepotvrzeno).toBe('vratit');
    expect((await po.spravce.prikaz(id, vydani)).ok).toBe(false);

    async function vratit() {
      const vysledek = po.spravce.prikaz(id, { prikaz: 'vratit' });
      const p = await znovu.cekej('prikaz');
      expect(p.prikaz).toBe('vratit');
      znovu.posli({ typ: 'ack', id: p.id, ok: true });
      return (await vysledek).ok;
    }
    po.jadro.upravZarizeni(id, volny);
    expect(await vratit()).toBe(false); // návštěva ještě neskončila
    po.f2.navstevy.ukoncit(id);
    po.jadro.upravZarizeni(id, dite);
    expect(await vratit()).toBe(false); // v YAML zůstalo dítě
    po.jadro.upravZarizeni(id, volny);
    expect(await vratit()).toBe(true);
    expect(po.spravce.spojeni(id)?.nepotvrzeno).toBeUndefined();
    expect(JSON.stringify(znovu.vse)).not.toContain(dite.CHILD_NAME);
    expect(znovu.vse.filter((z) => z.typ === 'config')).toHaveLength(1);
  });
});

describe('config a příkazy', () => {
  it('posílá účinný hlas oddělení, přepis medvídka a zachovává částečné config zprávy', async () => {
    const t = await testovaciSpojeni();
    const hlasOddeleni = 'hlasOddeleni12345';
    const hlasMedvidka = 'hlasMedvidek1234';
    t.nastaveni.hlas_oddeleni['Odběry'] = { voice_id: hlasOddeleni, rychlost: 0.8 };
    const { m } = await t.sparovany();
    expect(m.vse.filter((z) => z.typ === 'config').at(-1)).toMatchObject({ hlas: hlasOddeleni, rychlost_hlasu: 0.8 });

    expect(t.spravce.posliConfig('hugo-01', { lekce: 'Dýchej pomalu.' })).toBe(true);
    expect(await m.cekej('config')).toEqual({ typ: 'config', lekce: 'Dýchej pomalu.' });

    t.nastaveni.hlas_oddeleni['Odběry'] = { voice_id: 'hlasOddeleni23456', rychlost: 1.1 };
    t.jadro.notifyChange();
    expect(await m.cekej('config')).toMatchObject({ hlas: 'hlasOddeleni23456', rychlost_hlasu: 1.1 });

    t.jadro.upravZarizeni('hugo-01', { hlas_vlastni: true, VOICE_ID: hlasMedvidka, VOICE_SPEED: 0.85 });
    expect(await m.cekej('config')).toMatchObject({ hlas: hlasMedvidka, rychlost_hlasu: 0.85 });
    t.nastaveni.hlas_oddeleni['Odběry'] = { voice_id: 'hlasOddeleni34567', rychlost: 0.9 };
    t.jadro.notifyChange();
    expect(await m.nic('config')).toBe(true);
  });

  it('při legacy neplatném ID zachová varování v datech a do medvídka pošle bezpečný výchozí hlas', async () => {
    const t = await testovaciSpojeni();
    t.nastaveni.vychozi.VOICE_ID = 'GlobalVoice123456';
    const vychoziHlas = t.nastaveni.vychozi.VOICE_ID;
    t.nastaveni.hlas_oddeleni['Odběry'] = { voice_id: 'legacy-invalid-id', rychlost: 0.8 };
    const { m } = await t.sparovany();
    expect(t.nastaveni.hlas_oddeleni['Odběry']?.voice_id).toBe('legacy-invalid-id');
    expect(m.vse.filter((z) => z.typ === 'config').at(-1)).toMatchObject({ hlas: vychoziHlas, rychlost_hlasu: t.nastaveni.vychozi.VOICE_SPEED });

    t.nastaveni.vychozi.VOICE_ID = 'also-invalid';
    t.jadro.notifyChange();
    expect(await m.cekej('config')).toMatchObject({ hlas: 'OAAjJsQDvpg3sVjiLgyl' });
  });

  it('změna živého pole v yaml pošle jen rozdíl; jiná pole nic', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    const zmen = (zmena: Record<string, unknown>) => { t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, ...zmena }); t.jadro.notifyChange(); };
    zmen({ poznamka: 'nová', MIC_GAIN_DB: 30 });
    expect(await m.nic('config')).toBe(true);
    zmen({ DEFAULT_VOLUME: 40, CHILD_NAME: 'Tom', BARGE_IN: 0 });
    // změna jména pošle všechny údaje o dítěti spolu
    const d = t.zarizeni.get('hugo-01')!;
    expect(await m.cekej('config')).toEqual({
      typ: 'config', hlasitost: 40, jmeno: 'Tom', vek: d.CHILD_AGE, vysetreni: d.PROCEDURE, jazyk: d.jazyk ?? 'cs', preruseni: false,
    });
    t.jadro.notifyChange();
    expect(await m.nic('config')).toBe(true);
    zmen({ DEFAULT_VOLUME: 41 });
    expect(await m.cekej('config')).toEqual({ typ: 'config', hlasitost: 41 });
  });

  it('jazyk nebo věk pošle i jméno; smazané jméno se pošle prázdné, ale jen jednou', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    const zmen = (zmena: Record<string, unknown>) => { t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, ...zmena }); t.jadro.notifyChange(); };
    zmen({ CHILD_NAME: 'Olena', CHILD_AGE: '7' });
    await m.cekej('config');
    zmen({ jazyk: 'uk' });
    expect(await m.cekej('config')).toMatchObject({ jmeno: 'Olena', vek: '7', jazyk: 'uk' });
    zmen({ CHILD_NAME: '', CHILD_AGE: '' });
    expect(await m.cekej('config')).toMatchObject({ jmeno: '', vek: '' });
    zmen({ PROCEDURE: 'ekg' });
    const dalsi = await m.cekej('config');
    expect(dalsi).toMatchObject({ vysetreni: 'ekg' });
    expect(dalsi).not.toHaveProperty('jmeno');
  });

  it('chyba soniox/claude → spojeni.posledni_chyba (stt/llm) a zůstane i v přepisu', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    m.posli({ typ: 'chyba', faze: 'soniox', zprava: 'timeout 5 s' });
    await az(() => snimek(t).spojeni!['hugo-01']?.posledni_chyba?.faze === 'stt', 'chyba stt');
    expect(snimek(t).spojeni!['hugo-01'].posledni_chyba).toEqual({ faze: 'stt', zprava: 'Nepodařilo se rozpoznat řeč.', cas: new Date(START).toISOString() });
    m.posli({ typ: 'chyba', faze: 'claude', zprava: '529 overloaded' });
    await az(() => snimek(t).spojeni!['hugo-01']?.posledni_chyba?.faze === 'llm', 'chyba llm');
    expect(snimek(t).spojeni!['hugo-01'].posledni_chyba?.zprava).toBe('Nepodařilo se připravit odpověď.');
    m.posli({ typ: 'chyba', faze: 'constructor', zprava: 'zkušební soukromá zpráva' });
    await az(() => snimek(t).spojeni!['hugo-01']?.posledni_chyba?.faze === 'jine');
    expect(snimek(t).spojeni!['hugo-01'].posledni_chyba).toEqual({ faze: 'jine', zprava: 'Medvídek ohlásil chybu.', cas: new Date(START).toISOString() });
    expect(t.f2.prepisy.nacti('hugo-01').map((u) => u.typ === 'chyba' && u.zprava)).toEqual([
      'Nepodařilo se rozpoznat řeč.', 'Nepodařilo se připravit odpověď.', 'Medvídek ohlásil chybu.',
    ]);
  });

  it('posliConfig: celý nebo jen zadaná pole; offline false', async () => {
    const t = await testovaciSpojeni();
    expect(t.spravce.posliConfig('hugo-01')).toBe(false);
    const { m } = await t.sparovany();
    expect(t.spravce.posliConfig('hugo-01')).toBe(true);
    expect(Object.keys(await m.cekej('config')).sort()).toEqual(CONFIG_KLICE);
    expect(t.spravce.posliConfig('hugo-01', { hlasitost: 10 })).toBe(true);
    expect(await m.cekej('config')).toEqual({ typ: 'config', hlasitost: 10 });
  });

  it('příkaz čeká na ack se stejným id: potvrzení, odmítnutí, ticho, offline, odpojení', async () => {
    const t = await testovaciSpojeni();
    expect(await t.spravce.prikaz('hugo-01', { prikaz: 'najit' })).toEqual({ ok: false, zprava: 'Medvídek je odpojený.' });
    const { m } = await t.sparovany();
    const a = t.spravce.prikaz('hugo-01', { prikaz: 'hlasitost', hodnota: 55 });
    const b = t.spravce.prikaz('hugo-01', { prikaz: 'zacit' });
    const pa = await m.cekej('prikaz');
    const pb = await m.cekej('prikaz');
    expect(pa).toMatchObject({ prikaz: 'hlasitost', hodnota: 55 });
    expect(pa.id).not.toBe(pb.id);
    m.posli({ typ: 'ack', id: pb.id, ok: false, zprava: 'rozhovor už běží' });
    m.posli({ typ: 'ack', id: pa.id, ok: true, zprava: 'zkušební soukromá zpráva' });
    expect(await a).toEqual({ ok: true, zprava: '' });
    expect(await b).toEqual({ ok: false, zprava: 'Medvídek už je v rozhovoru.' });
    expect(await t.spravce.prikaz('hugo-01', { prikaz: 'najit' })).toEqual({ ok: false, zprava: 'Medvídek neodpověděl.' });
    const c = t.spravce.prikaz('hugo-01', { prikaz: 'ukoncit' });
    await m.cekej('prikaz');
    await m.cekej('prikaz');
    await m.odpoj();
    expect(await c).toEqual({ ok: false, zprava: 'Medvídek je odpojený.' });
  });

  it('odmítnutí nepřenese zprávu zařízení a nelze je zaměnit s přerušením spojení', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    for (const zprava of ['', 'rozhovor už běží (interní údaj)', 'Medvídek je odpojený.']) {
      const vysledek = t.spravce.prikaz('hugo-01', { prikaz: 'zacit' });
      const { id } = await m.cekej('prikaz');
      m.posli({ typ: 'ack', id, ok: false, zprava });
      expect(await vysledek).toEqual({ ok: false, zprava: 'Medvídek příkaz odmítl.' });
    }
    expect(t.spravce.pripojeno('hugo-01')).toBe(true);
  });

  it('„vrátit" offline se nezapomene: pošle se po připojení (i po restartu serveru), jen do potvrzení', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    await m.odpoj();
    await az(() => !t.spravce.pripojeno('hugo-01'));
    expect(await t.spravce.prikaz('hugo-01', { prikaz: 'vratit' })).toEqual({ ok: false, zprava: 'Medvídek je odpojený.' });
    expect(t.spravce.spojeni('hugo-01')?.nepotvrzeno).toBe('vratit');

    const po = await testovaciSpojeni({ dir: t.dir });
    expect(po.spravce.spojeni('hugo-01')?.nepotvrzeno).toBe('vratit');
    const odparovat = await po.api.inject({ method: 'POST', url: '/api/zarizeni/hugo-01/odparovat', headers: po.hlavicky, payload: { mac: MAC } });
    expect(odparovat.statusCode).toBe(409);
    const m2 = await po.pripoj();
    m2.hello({ token });
    await m2.cekej('vitej');
    const p = await m2.cekej('prikaz');
    expect(m2.vse.map((z) => z.typ)).toEqual(['vitej', 'config', 'prikaz']);
    expect(p.prikaz).toBe('vratit');
    await m2.odpoj(); // bez ack: musí přijít znovu
    const m3 = await po.pripoj();
    m3.hello({ token });
    const p2 = await m3.cekej('prikaz');
    m3.posli({ typ: 'ack', id: p2.id, ok: true });
    await az(() => !po.spravce.spojeni('hugo-01')?.nepotvrzeno);
    await m3.odpoj();
    const m4 = await po.pripoj();
    m4.hello({ token });
    await m4.cekej('config');
    expect(await m4.nic('prikaz')).toBe(true);
  });

  it('nepotvrzené „vydat" se pošle znovu s aktuálními údaji z yaml, bez zahájení rozhovoru a bez údajů v parovani.json', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    const v = t.spravce.prikaz('hugo-01', { prikaz: 'vydat', jmeno: 'Tajnička', vek: '5', vysetreni: 'ekg', zacit: true });
    await m.cekej('prikaz');
    expect((await v).zprava).toBe('Medvídek neodpověděl.');
    expect(fs.readFileSync(path.join(t.dir, 'parovani.json'), 'utf8')).not.toContain('Tajnička');
    await m.odpoj();
    t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, CHILD_NAME: 'Ondra', CHILD_AGE: '8', PROCEDURE: 'uzv' });
    const m2 = await t.pripoj();
    m2.hello({ token });
    expect(await m2.cekej('prikaz')).toMatchObject({ prikaz: 'vydat', jmeno: 'Ondra', vek: '8', vysetreni: 'uzv', zacit: false });
  });

  it('při opětovném připojení doplní přípravu jen z právě vydané návštěvy, do párování ji neukládá', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    await m.odpoj();
    const d = t.zarizeni.get('hugo-01')!;
    const n = t.f2.navstevy.vydat({
      zarizeni: d.id, nazev_zarizeni: d.nazev, umisteni: d.umisteni, oddeleni: d.oddeleni,
      dite_jmeno: d.CHILD_NAME, dite_vek: d.CHILD_AGE, jazyk: d.jazyk, vysetreni: d.PROCEDURE,
    });
    t.f2.navstevy.plan({ navsteva: n.id }, 'Držet za ruku', 'domov', t.hodiny.ted);
    t.f2.navstevy.pripravenoZDomova(n.id, ['priprava']);
    await t.spravce.prikaz(d.id, { prikaz: 'vydat', jmeno: d.CHILD_NAME, vek: d.CHILD_AGE, vysetreni: d.PROCEDURE, zacit: true });
    const znovu = await t.pripoj();
    znovu.hello({ token });
    expect(await znovu.cekej('prikaz')).toMatchObject({ prikaz: 'vydat', zacit: false, plan: 'Držet za ruku', pripraveno: 'priprava' });
    expect(fs.readFileSync(path.join(t.dir, 'parovani.json'), 'utf8')).not.toContain('Držet za ruku');
  });

  it('po přerušení před odesláním zůstane vrácení uložené až do potvrzení ze stejného zařízení', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    await m.odpoj();
    t.spravce.pripravitVraceni('hugo-01');
    const nacist = () => new Parovani(path.join(t.dir, 'parovani.json'), Date.now).podleMac(MAC)?.ceka_prikaz;
    expect(nacist()?.prikaz).toBe('vratit');
    expect(snimek(t).spojeni!['hugo-01'].nepotvrzeno).toBe('vratit');
    const znovu = await t.pripoj();
    znovu.hello({ token });
    const mazani = await znovu.cekej('prikaz');
    expect(mazani.prikaz).toBe('vratit');
    znovu.posli({ typ: 'ack', id: mazani.id, ok: true });
    await az(() => !nacist(), 'smazání se zaznamená po potvrzení');
    expect(snimek(t).spojeni!['hugo-01'].nepotvrzeno).toBeUndefined();
  });

  it('nepotvrzené smazání paměti zkouší znovu i bez odpojení, ne ale během rozhovoru', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    const v = t.spravce.prikaz('hugo-01', { prikaz: 'vratit' });
    await m.cekej('prikaz');
    await v; // bez ack
    const stav = (vRozhovoru: boolean) => m.posli({ typ: 'stav', stav: 'klid', v_rozhovoru: vRozhovoru, ts: TS });
    stav(false);
    expect(await m.nic('prikaz')).toBe(true); // hned znovu ne
    t.hodiny.ted += 31_000;
    stav(true);
    expect(await m.nic('prikaz')).toBe(true); // rozhovor se nepřeruší
    stav(false);
    const znovu = await m.cekej('prikaz');
    expect(znovu.prikaz).toBe('vratit');
    m.posli({ typ: 'ack', id: znovu.id, ok: true });
    await new Promise((r) => setTimeout(r, 50));
    t.hodiny.ted += 31_000;
    stav(false);
    expect(await m.nic('prikaz')).toBe(true);
  });

  it('bez potvrzení zkusí smazání na jednom spojení nejvýš třikrát', async () => {
    const t = await testovaciSpojeni({ casy: { ackMs: 40, necinnostMs: 20_000 } });
    const { m } = await t.sparovany();
    await t.spravce.prikaz('hugo-01', { prikaz: 'vratit' });
    await m.cekej('prikaz');
    for (let i = 0; i < 6; i++) {
      t.hodiny.ted += 31_000;
      m.posli({ typ: 'stav', stav: 'klid', v_rozhovoru: false, ts: TS });
      await new Promise((r) => setTimeout(r, 80));
    }
    expect(m.vse.filter((z) => z.typ === 'prikaz')).toHaveLength(4);
  });

  it('novější vrácení přebije čekající vydání a starý ack ho nezruší', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    const a = t.spravce.prikaz('hugo-01', { prikaz: 'vydat', jmeno: 'A', vek: '', vysetreni: '', zacit: false });
    const pa = await m.cekej('prikaz');
    expect(t.spravce.spojeni('hugo-01')?.nepotvrzeno).toBe('vydat');
    const b = t.spravce.prikaz('hugo-01', { prikaz: 'vratit' });
    await m.cekej('prikaz');
    m.posli({ typ: 'ack', id: pa.id, ok: true });
    await a;
    await b; // vrácení zůstalo bez odpovědi
    expect(t.spravce.spojeni('hugo-01')?.nepotvrzeno).toBe('vratit');
    await m.odpoj();
    const m2 = await t.pripoj();
    m2.hello({ token });
    expect((await m2.cekej('prikaz')).prikaz).toBe('vratit');
  });

  it('smazání zařízení medvídka odpáruje', async () => {
    const t = await testovaciSpojeni();
    const { m, token } = await t.sparovany();
    t.zarizeni.delete('hugo-01');
    await t.hacky.smazano('hugo-01');
    expect((await m.cekej('prikaz')).prikaz).toBe('odparovat');
    expect(t.spravce.overToken(token)).toBeNull();
    expect(snimek(t).spojeni).toEqual({});
  });

  it('overToken pozná jen token spárovaného medvídka', async () => {
    const t = await testovaciSpojeni();
    const { token } = await t.sparovany();
    expect(t.spravce.overToken(token)).toBe('hugo-01');
    for (const spatny of ['', 'x', `${token}x`, token.slice(1)]) expect(t.spravce.overToken(spatny)).toBeNull();
  });
});

it.each(['production', 'development'])('režim %s nepřepíše poškozený záznam párování ani zapomenutý příkaz', async (rezim) => {
  const t = await testovaciSpojeni();
  const cesta = path.join(t.dir, 'porucha-parovani.json');
  vi.stubEnv('NODE_ENV', rezim);
  const zapis = {
    id: 'hugo-01', token_sha256: '0'.repeat(64), sparovano: new Date().toISOString(),
    ceka_prikaz: { prikaz: 'vratit', cislo: 17 },
  };
  for (const data of ['', '{', '[]', JSON.stringify({ [MAC]: { ...zapis, ceka_prikaz: {} } }), JSON.stringify({ [MAC]: zapis, [MAC2]: zapis })]) {
    fs.writeFileSync(cesta, data);
    expect(() => new Parovani(cesta, Date.now)).toThrow('Párování medvídků nelze načíst');
    expect(fs.readFileSync(cesta, 'utf8')).toBe(data);
  }
  fs.writeFileSync(cesta, JSON.stringify({ [MAC]: zapis }));
  expect(new Parovani(cesta, Date.now).podleMac(MAC)?.ceka_prikaz).toEqual(zapis.ceka_prikaz);
});
