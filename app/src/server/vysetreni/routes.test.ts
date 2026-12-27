import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../../shared/schema.js';
import { testovaciServer, type TestovaciServer } from '../routes/testovaci-server.js';
import { tokenZCookie } from '../ucty/pristup.js';
import { snapshotProPohled } from '../ucty/pohled.js';
import { verejny } from '../ucty/uloziste.js';
import { revizeVraceni } from '../ucty/vraceni.js';

const servery: TestovaciServer[] = [];
afterEach(async () => { await Promise.all(servery.splice(0).map((s) => s.app.close())); });
async function server() {
  const s = await testovaciServer({ volny: true });
  servery.push(s);
  s.link.pripojene.add('hugo-01');
  return s;
}
type Hlavicky = Record<string, string>;
const post = (s: TestovaciServer, url: string, payload: object | undefined, headers: Hlavicky = s.sestra) =>
  s.app.inject({ method: 'POST', url, payload, headers });
const get = (s: TestovaciServer, url: string, headers: Hlavicky = s.sestra) => s.app.inject({ method: 'GET', url, headers });
const VYDAT = { jmeno: 'Ola', vek: '7', vysetreni: 'uzv', zacit: false };
const cizi = (s: TestovaciServer) => s.ucty.hlavicky('sestra', ['EKG']); // hugo-01 je na Odběrech
const akce = (s: TestovaciServer, a: string) => s.ucty.zaznamy.filter((z) => z.akce === a);

describe('vydat / vrátit a návštěva', () => {
  it('vydání s jazykem: uloží device.jazyk, pošle ho v příkazu a založí návštěvu dřív, než příkaz odejde', async () => {
    const s = await server();
    let priPrikazu: unknown;
    const puvodni = s.link.prikaz;
    s.link.prikaz = (id, p) => { priPrikazu = s.navstevy.aktivni(id)?.dite_jmeno; return puvodni(id, p); };
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jazyk: 'uk' })).statusCode).toBe(200);
    expect(priPrikazu).toBe('Ola');
    expect(s.zarizeni().jazyk).toBe('uk');
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vydat', ...VYDAT, jazyk: 'uk', pas: false }]]);
    expect(s.navstevy.aktivni('hugo-01')).toMatchObject({
      dite_jmeno: 'Ola', dite_vek: '7', vysetreni: 'uzv', jazyk: 'uk', oddeleni: 'Odběry', umisteni: 'pokoj 1', nazev_zarizeni: 'Bruno',
    });
  });

  it('bez jazyka je to čeština; neznámý jazyk 400 a žádná návštěva', async () => {
    const s = await server();
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jazyk: 'de' })).statusCode).toBe(400);
    expect(s.navstevy.vse()).toEqual([]);
    await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect(s.navstevy.aktivni('hugo-01')!.jazyk).toBe('cs');
    expect(s.link.prikazy[0][1]).toMatchObject({ jazyk: 'cs' });
  });

  it.each(['vratit', 'nove-dite'])('%s ukončí návštěvu a vrátí jazyk na češtinu', async (cesta) => {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jazyk: 'uk' });
    expect((await post(s, `/api/zarizeni/hugo-01/${cesta}`, undefined)).statusCode).toBe(200);
    expect(s.navstevy.aktivni('hugo-01')).toBeUndefined();
    expect(s.navstevy.vse()[0].konec).toBeTruthy();
    expect(s.zarizeni().jazyk).toBe('cs');
  });

  it('smazání zařízení návštěvu ukončí, ale nesmaže', async () => {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    await s.app.inject({ method: 'DELETE', url: '/api/zarizeni/hugo-01', headers: s.spravce });
    expect(s.navstevy.vse()).toMatchObject([{ dite_jmeno: 'Ola', konec: expect.any(String) }]);
  });

  it('oprava údajů o dítěti (PUT) se propíše do probíhající návštěvy', async () => {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    const r = await s.app.inject({ method: 'PUT', url: '/api/zarizeni/hugo-01', headers: s.sestra, payload: { CHILD_NAME: 'Olga', PROCEDURE: 'ekg', jazyk: 'sk' } });
    expect(r.statusCode).toBe(200);
    expect(s.navstevy.aktivni('hugo-01')).toMatchObject({ dite_jmeno: 'Olga', dite_vek: '7', vysetreni: 'ekg', jazyk: 'sk' });
  });
});

describe('POST faze / souhrn / rict / jazyk', () => {
  it('faze pošle krok vyšetření probíhající návštěvy a zapíše ho', async () => {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT); // uzv
    s.link.prikazy.length = 0;
    const r = await post(s, '/api/zarizeni/hugo-01/faze', { faze: 'gel' });
    expect([r.statusCode, r.json()]).toEqual([200, { ok: true, zprava: '' }]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'faze', faze: 'gel' }]]);
    expect(akce(s, 'faze')).toMatchObject([{ popis: 'Bruno: krok vyšetření Gel', zarizeni: 'hugo-01', uzivatel: { id: expect.any(String) } }]);
    // krok jiného vyšetření a nesmysl neprojdou
    for (const telo of [{ faze: 'vpich' }, { faze: 'x' }, {}, { faze: 'gel', navic: 1 }]) {
      expect((await post(s, '/api/zarizeni/hugo-01/faze', telo)).statusCode).toBe(400);
    }
    expect(s.link.prikazy).toHaveLength(1);
  });

  it('faze bez vydání se řídí vyšetřením zařízení', async () => {
    const s = await server(); // yaml: PROCEDURE ekg
    expect((await post(s, '/api/zarizeni/hugo-01/faze', { faze: 'nalepky' })).statusCode).toBe(200);
    expect((await post(s, '/api/zarizeni/hugo-01/faze', { faze: 'gumicka' })).statusCode).toBe(400);
  });

  it('souhrn pošle příkaz souhrn', async () => {
    const s = await server();
    expect((await post(s, '/api/zarizeni/hugo-01/souhrn', undefined)).json()).toEqual({ ok: true, zprava: '' });
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'souhrn' }]]);
    expect(akce(s, 'souhrn_vyzadan')).toHaveLength(1);
  });

  it('rict pošle zprávu; do záznamu činností ani historie nejde text', async () => {
    const s = await server();
    const text = 'Ahoj Emo, za pět minut pro tebe přijdu.';
    expect((await post(s, '/api/zarizeni/hugo-01/rict', { text: `  ${text}  `, hlas: 'sestra' })).statusCode).toBe(200);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'rict', text, hlas: 'sestra' }]]);
    expect(akce(s, 'zprava_diteti')).toMatchObject([{ popis: 'Bruno: zpráva dítěti (hlas sestry)', zarizeni: 'hugo-01' }]);
    expect(JSON.stringify([s.ucty.zaznamy, s.historie])).not.toContain('pět minut');
    expect((await post(s, '/api/zarizeni/hugo-01/rict', { text: 'x'.repeat(500), hlas: 'hugo' })).statusCode).toBe(200);
  });

  it('rict: prázdný, dlouhý text a neznámý hlas 400', async () => {
    const s = await server();
    for (const telo of [{ text: '  ', hlas: 'sestra' }, { text: 'x'.repeat(501), hlas: 'sestra' }, { text: 'a', hlas: 'robot' }, { text: 'a' }, { hlas: 'hugo' }]) {
      expect((await post(s, '/api/zarizeni/hugo-01/rict', telo)).statusCode).toBe(400);
    }
    expect(s.link.prikazy).toEqual([]);
  });

  it('offline medvídek: 409 a nic v záznamu', async () => {
    const s = await server();
    s.link.pripojene.clear();
    for (const [cesta, telo] of [['faze', { faze: 'priprava' }], ['souhrn', undefined], ['rict', { text: 'a', hlas: 'sestra' }]] as const) {
      const r = await post(s, `/api/zarizeni/hugo-01/${cesta}`, telo);
      expect([r.statusCode, r.json().chyba]).toEqual([409, 'Medvídek je odpojený.']);
    }
    expect(s.link.prikazy).toEqual([]);
    expect(s.ucty.zaznamy.filter((z) => ['faze', 'souhrn_vyzadan', 'zprava_diteti'].includes(z.akce))).toEqual([]);
  });

  it('odpojení během žádosti o souhrn vrátí 409 bez zápisu do činností', async () => {
    const s = await server();
    s.link.odpoved = { ok: false, zprava: 'Medvídek je odpojený.' };
    const r = await post(s, '/api/zarizeni/hugo-01/souhrn', undefined);
    expect(s.link.prikazy).toHaveLength(1);
    expect([r.statusCode, r.json().chyba]).toEqual([409, 'Medvídek je odpojený.']);
    expect(akce(s, 'souhrn_vyzadan')).toEqual([]);
  });

  it('odmítnutí medvídkem se vrátí a v záznamu je „nepotvrzeno"', async () => {
    const s = await server();
    s.link.odpoved = { ok: false, zprava: 'Medvídek neodpověděl.' };
    expect((await post(s, '/api/zarizeni/hugo-01/souhrn', undefined)).json()).toEqual({ ok: false, zprava: 'Medvídek neodpověděl.' });
    expect(akce(s, 'souhrn_vyzadan')[0].popis).toContain('nepotvrzeno');
  });

  it('jazyk: uloží, pošle config, upraví návštěvu, zapíše; funguje i offline', async () => {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    s.link.pripojene.clear();
    const r = await post(s, '/api/zarizeni/hugo-01/jazyk', { jazyk: 'en' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: 'hugo-01', jazyk: 'en' });
    expect(s.zarizeni().jazyk).toBe('en');
    expect(s.link.configy).toEqual([['hugo-01', { jazyk: 'en' }]]);
    expect(s.navstevy.aktivni('hugo-01')!.jazyk).toBe('en');
    expect(akce(s, 'jazyk')).toMatchObject([{ popis: 'Bruno: jazyk dítěte Angličtina' }]);
    for (const telo of [{ jazyk: 'de' }, {}]) expect((await post(s, '/api/zarizeni/hugo-01/jazyk', telo)).statusCode).toBe(400);
  });

  it.each(['faze', 'souhrn', 'rict', 'jazyk'])('%s: sestra cizího oddělení 403, bez přihlášení 401, neznámé zařízení 404, cizí web 403', async (cesta) => {
    const s = await server();
    const telo = { faze: { faze: 'priprava' }, souhrn: undefined, rict: { text: 'a', hlas: 'sestra' }, jazyk: { jazyk: 'uk' } }[cesta];
    const url = `/api/zarizeni/hugo-01/${cesta}`;
    expect((await post(s, url, telo, cizi(s))).statusCode).toBe(403);
    expect((await post(s, url, telo, {})).statusCode).toBe(401);
    expect((await post(s, `/api/zarizeni/hugo-09/${cesta}`, telo)).statusCode).toBe(404);
    expect((await post(s, url, telo, { ...s.sestra, origin: 'http://evil.example' })).statusCode).toBe(403);
    expect(s.link.prikazy).toEqual([]);
    expect(s.link.configy).toEqual([]);
    expect(s.zarizeni().jazyk).toBe('cs');
  });
});

describe('GET /api/navstevy a /api/vysledky', () => {
  /** dvě návštěvy: Odběry (hugo-01, 4 → 1) a EKG (hugo-02, 5 → 3) */
  async function sDaty() {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jmeno: 'Ema', vek: '6', vysetreni: 'odber' });
    const odbery = { zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: '', vysetreni: 'odber', jazyk: 'cs' as const };
    s.navstevy.strach(odbery, { hodnota: 4, kdy: 'pred' }, s.hodiny.ted);
    s.navstevy.souhrn(odbery, { text: 'Pozor: jehly', strach_po: 1 }, s.hodiny.ted);
    s.hodiny.ted += 60_000;
    await post(s, '/api/zarizeni/hugo-02/vydat', { ...VYDAT, jmeno: 'Petr', vek: '9', vysetreni: 'ekg' });
    const ekg = { ...odbery, zarizeni: 'hugo-02', nazev_zarizeni: 'Ťapka', oddeleni: 'EKG', vysetreni: 'ekg' };
    s.navstevy.strach(ekg, { hodnota: 5, kdy: 'pred' }, s.hodiny.ted);
    s.navstevy.strach(ekg, { hodnota: 3, kdy: 'po' }, s.hodiny.ted);
    return s;
  }

  it('odmítne smyšlená data, obrácené meze i neznámé nebo opakované parametry', async () => {
    const s = await server();
    for (const q of [
      'od=2026-04-31', 'do=2025-02-29T13:00:00Z', 'od=2024-02-29T25:00:00', 'do=',
      'od=2026-03-02&do=2026-03-01', 'od=1970-01-01T00:00:00.001Z&do=1970-01-01T00:00:00Z',
      'oddelen=EKG', 'od=2026-02-01&od=2026-02-01', 'stav=ceka&stav=hotovo',
    ]) {
      const r = await get(s, '/api/navstevy?' + q);
      expect(r.statusCode, q).toBe(400);
      expect(r.json().chyba).toMatch(/Zkontrolujte datum|Konec období/);
    }
  });

  it('místní den zahrne obě meze a přesný čas přijme i s posunem', async () => {
    const s = await server();
    const ted = s.hodiny.ted;
    const plan = { vek: '8', vysetreni: 'odber', oddeleni: 'Odběry' } as const;
    for (const [jmeno, cas] of [
      ['Včera', '2024-02-28T23:59:59.999'], ['Ráno', '2024-02-29T00:00:00'],
      ['Večer', '2024-02-29T23:59:59.999'], ['Zítra', '2024-03-01T00:00:00'],
      ['Čas', '2024-04-01T12:00:00+02:00'],
    ]) {
      s.hodiny.ted = Date.parse(cas);
      s.navstevy.naplanovat({ ...plan, jmeno });
    }
    s.hodiny.ted = ted;
    const den = await get(s, '/api/navstevy?od=2024-02-29&do=2024-02-29');
    expect(den.json()).toMatchObject([{ dite_jmeno: 'Večer' }, { dite_jmeno: 'Ráno' }]);
    const q = new URLSearchParams({ od: '2024-04-01T12:00:00+02:00', do: '2024-04-01T10:00:00Z' });
    expect((await get(s, '/api/navstevy?' + q)).json()).toMatchObject([{ dite_jmeno: 'Čas' }]);
    expect((await get(s, '/api/navstevy?od=2024-02-29T00:00:00&do=2024-02-29T00:00:00')).json())
      .toMatchObject([{ dite_jmeno: 'Ráno' }]);
  });

  it('ověří oddělení, stav i čas také při čtení z knihy, která ignoruje filtr', async () => {
    const s = await sDaty();
    const vse = s.navstevy.vse();
    vi.spyOn(s.navstevy, 'vse').mockReturnValue(vse);
    const headers = cizi(s);
    expect((await get(s, '/api/navstevy?stav=ceka', headers)).json()).toEqual([]);
    const pred = new Date(s.hodiny.ted - 1).toISOString();
    expect((await get(s, '/api/navstevy?do=' + pred, headers)).json()).toEqual([]);
    expect((await get(s, '/api/vysledky', headers)).json().radky).toMatchObject([{ popisek: 'Petr, 9 let' }]);
    expect((await get(s, '/api/vysledky?vysetreni=odber', headers)).json().radky).toEqual([]);
  });

  it('nevydá jména ani nezapíše export, pokud nelze rozlišit dvě návštěvy', async () => {
    const s = await sDaty();
    const [prvni, druha] = s.navstevy.vse();
    vi.spyOn(s.navstevy, 'vse').mockReturnValue([prvni, { ...druha, id: prvni.id }]);
    const p = s.ucty.sluzba.prihlaseny(tokenZCookie({ headers: s.spravce }))!;
    const headers = { ...s.spravce, 'x-hugo-pohled': p.relace.revizePohledu };
    for (const format of ['json', 'csv']) {
      const r = await get(s, '/api/vysledky?format=' + format, headers);
      expect(r.statusCode).toBe(500);
      expect(r.headers['content-disposition']).toBeUndefined();
      expect(r.body).not.toMatch(/Ema|Petr|jehly/);
    }
    expect(akce(s, 'export_vysledku')).toHaveLength(0);
  });

  it('čekárna neobsahuje návštěvy cizího oddělení ani ty s přiděleným medvídkem', async () => {
    const s = await sDaty();
    const n = { jmeno: 'Iva', vek: '8', vysetreni: 'odber', oddeleni: 'Odběry' } as const;
    s.navstevy.naplanovat(n);
    s.navstevy.naplanovat({ ...n, jmeno: 'Jakub', oddeleni: 'EKG' });
    const odpoved = await get(s, '/api/navstevy?stav=ceka', cizi(s));
    expect(odpoved.json()).toMatchObject([{ dite_jmeno: 'Jakub', stav: 'ceka' }]);
    expect(odpoved.headers['cache-control']).toBe('no-store');
  });

  it('správce vidí vše, sestra jen svá oddělení; nejnovější první', async () => {
    const s = await sDaty();
    const vse = (await get(s, '/api/navstevy', s.spravce)).json();
    expect(vse.map((n: { dite_jmeno: string }) => n.dite_jmeno)).toEqual(['Petr', 'Ema']);
    const jenEkg = (await get(s, '/api/navstevy', cizi(s))).json();
    expect(jenEkg.map((n: { dite_jmeno: string }) => n.dite_jmeno)).toEqual(['Petr']);
    const v = (await get(s, '/api/vysledky', cizi(s))).json();
    expect(v).toMatchObject({ obdobi: 'vse', pocet_vysetreni: 1, prumer_pred: 5, prumer_po: 3, snizeni_body: 2, snizeni_procent: 40 });
    expect(JSON.stringify(v)).not.toContain('Ema');
    expect(JSON.stringify(v)).not.toContain('jehly');
  });

  it('filtry a průměry', async () => {
    const s = await sDaty();
    expect((await get(s, '/api/vysledky?obdobi=den', s.spravce)).json()).toMatchObject({
      obdobi: 'den', pocet_vysetreni: 2, pocet_s_merenim: 2, prumer_pred: 4.5, prumer_po: 2, snizeni_body: 2.5, snizeni_procent: 56,
      radky: [{ popisek: 'Petr, 9 let' }, { popisek: 'Ema, 6 let', souhrn: 'Pozor: jehly' }],
    });
    expect((await get(s, '/api/vysledky?oddeleni=Odb%C4%9Bry', s.spravce)).json().radky).toHaveLength(1);
    expect((await get(s, '/api/vysledky?vysetreni=ekg&oddeleni=', s.spravce)).json().radky).toMatchObject([{ popisek: 'Petr, 9 let' }]);
    expect((await get(s, '/api/vysledky?vysetreni=uzv', s.spravce)).json()).toMatchObject({ pocet_vysetreni: 0, prumer_pred: null, radky: [] });
    expect((await get(s, '/api/navstevy?zarizeni=hugo-01', s.spravce)).json()).toHaveLength(1);
    const od = new Date(s.hodiny.ted - 30_000).toISOString();
    expect((await get(s, `/api/navstevy?od=${od}`, s.spravce)).json()).toMatchObject([{ dite_jmeno: 'Petr' }]);
    expect((await get(s, `/api/navstevy?do=${od}`, s.spravce)).json()).toMatchObject([{ dite_jmeno: 'Ema' }]);
  });

  it('cizí oddělení nebo zařízení 403, bez přihlášení 401, špatné parametry 400', async () => {
    const s = await sDaty();
    const e = cizi(s);
    for (const url of ['/api/vysledky?oddeleni=Odb%C4%9Bry', '/api/navstevy?oddeleni=Odb%C4%9Bry', '/api/navstevy?zarizeni=hugo-01', '/api/vysledky?format=csv&oddeleni=Odb%C4%9Bry']) {
      expect((await get(s, url, e)).statusCode).toBe(403);
    }
    for (const url of ['/api/vysledky', '/api/navstevy']) expect((await get(s, url, {})).statusCode).toBe(401);
    for (const url of ['/api/vysledky?obdobi=rok', '/api/vysledky?format=xml', '/api/vysledky?vysetreni=rtg', '/api/navstevy?od=vcera', '/api/vysledky?obdobi=den&obdobi=vse']) {
      expect((await get(s, url, s.spravce)).statusCode).toBe(400);
    }
    expect((await s.app.inject({ method: 'GET', url: '/api/vysledky', headers: { ...s.spravce, 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
  });

  it('nevydá ani nezaeviduje soubor pro jiný účet, zámek nebo neplatný dotaz', async () => {
    const s = await sDaty();
    const headers = cizi(s);
    const p = s.ucty.sluzba.prihlaseny(tokenZCookie({ headers }))!;
    const platne = { ...headers, 'x-hugo-pohled': p.relace.revizePohledu };
    const url = '/api/vysledky?format=csv&obdobi=tyden';
    for (const h of [headers, { ...s.spravce, 'x-hugo-pohled': p.relace.revizePohledu }]) {
      const odmitnuto = await get(s, url, h);
      expect(odmitnuto.statusCode).toBe(409);
      expect(odmitnuto.headers['x-hugo-obnovit-ucet']).toBe('1');
      expect(odmitnuto.headers['content-disposition']).toBeUndefined();
      expect(odmitnuto.body).not.toMatch(/Ema|Petr|jehly/);
    }
    const head = await s.app.inject({ method: 'HEAD', url, headers: platne });
    expect(head.statusCode).toBe(405);
    expect(head.headers.allow).toBe('GET');
    for (const chybny of ['&oddelen=EKG', '&format=csv', '&vysetreni=ekg&vysetreni=uzv']) {
      expect((await get(s, url + chybny, platne)).statusCode).toBe(400);
    }
    s.ucty.sluzba.zamknout(p);
    expect((await get(s, url, platne)).statusCode).toBe(423);
    s.ucty.sluzba.odhlasit(p.token);
    expect((await get(s, url, platne)).statusCode).toBe(401);
    expect(akce(s, 'export_vysledku')).toEqual([]);
  });

  it('CSV: přílohou, jen povolená oddělení, a zapíše export_vysledku', async () => {
    const s = await sDaty();
    const headers = cizi(s);
    const p = s.ucty.sluzba.prihlaseny(tokenZCookie({ headers }))!;
    const r = await get(s, '/api/vysledky?format=csv&obdobi=tyden', { ...headers, 'x-hugo-pohled': p.relace.revizePohledu });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toBe('attachment; filename="vysledky.csv"');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.startsWith('﻿Datum a čas;')).toBe(true);
    expect(r.body).toContain('Petr, 9 let;EKG');
    expect(r.body).not.toContain('Ema');
    expect(akce(s, 'export_vysledku')).toMatchObject([{ popis: 'Export výsledků do CSV (období: týden, řádků: 1)' }]);
    await get(s, '/api/vysledky', s.spravce);
    expect(akce(s, 'export_vysledku')).toHaveLength(1);
  });

  it('prázdná data: nuly a null', async () => {
    const s = await server();
    expect((await get(s, '/api/vysledky', s.spravce)).json()).toEqual({
      obdobi: 'vse', pocet_vysetreni: 0, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
      snizeni_body: null, snizeni_procent: null, radky: [],
    });
    expect((await get(s, '/api/navstevy', s.spravce)).json()).toEqual([]);
  });
});

describe('snapshot.navstevy', () => {
  it('přepočítá revizi vrácení jen pro viditelné medvídky, i bez návštěvy, a při zamčení ji skryje', async () => {
    const s = await server();
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT)).statusCode).toBe(200);
    const vstup = {
      ...s.store.getSnapshot(), navstevy: s.navstevy.aktivniVsechny(),
      revize_vraceni: { 'hugo-01': 'stará', 'hugo-02': 'cizí', jiny: 'neznámá' },
    };
    const sestra = verejny(s.ucty.uzivatel('sestra', ['Odběry']));
    const spravce = verejny(s.ucty.uzivatel('spravce'));
    const prvni = { 'hugo-01': revizeVraceni(s.zarizeni(), vstup.navstevy['hugo-01'].id) };
    expect(snapshotProPohled(vstup, { uzivatel: sestra, zamceno: false }).revize_vraceni).toEqual(prvni);
    expect(snapshotProPohled(vstup, { uzivatel: spravce, zamceno: false }).revize_vraceni).toEqual({
      ...prvni, 'hugo-02': revizeVraceni(s.zarizeni('hugo-02'), null),
    });
    for (const uzivatel of [sestra, spravce]) {
      expect(snapshotProPohled(vstup, { uzivatel, zamceno: true }).revize_vraceni).toEqual({});
    }
    expect(vstup.revize_vraceni['hugo-01']).toBe('stará');
  });

  async function snimek() {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jmeno: 'Ema', vek: '6' });
    await post(s, '/api/zarizeni/hugo-02/vydat', { ...VYDAT, jmeno: 'Petr' });
    const info = { zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: '', vysetreni: 'uzv', jazyk: 'cs' as const };
    s.navstevy.strach(info, { hodnota: 4, kdy: 'pred' }, s.hodiny.ted);
    s.navstevy.souhrn(info, { text: 'Ema se bála jehly' }, s.hodiny.ted);
    const cely: Snapshot = { ...s.store.getSnapshot(), navstevy: s.navstevy.aktivniVsechny() };
    const pohled = (oddeleni: string[], zamceno: boolean) =>
      snapshotProPohled(cely, { uzivatel: verejny(s.ucty.uzivatel('sestra', oddeleni)), zamceno }).navstevy!;
    return pohled;
  }

  it('sestra vidí návštěvy jen svých oddělení', async () => {
    const pohled = await snimek();
    expect(Object.keys(pohled(['Odběry'], false))).toEqual(['hugo-01']);
    expect(pohled(['Odběry'], false)['hugo-01']).toMatchObject({ dite_jmeno: 'Ema', souhrn: { text: 'Ema se bála jehly' } });
  });

  it('zamčená obrazovka nedostane žádnou návštěvu ani měření', async () => {
    const pohled = await snimek();
    const v = pohled(['Odběry', 'EKG'], true);
    expect(v).toEqual({});
    for (const tajne of ['Ema', 'Petr', 'jehly']) expect(JSON.stringify(v)).not.toContain(tajne);
  });
});

describe('když zápis knihy návštěv selže', () => {
  async function rozbita() {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    s.volaniFaze2.length = 0;
    s.link.prikazy.length = 0;
    s.ucty.zaznamy.length = 0;
    const selhat = () => { throw new Error('disk plný'); };
    s.navstevy.ukoncit = selhat;
    s.navstevy.upravit = selhat;
    return s;
  }

  it.each(['vratit', 'nove-dite'])('%s: data předchozího dítěte se přesto smažou a medvídek dostane vratit', async (cesta) => {
    const s = await rozbita();
    expect((await post(s, `/api/zarizeni/hugo-01/${cesta}`, undefined)).statusCode).toBe(500);
    expect(s.volaniFaze2.map(([co]) => co)).toEqual(['noveDite']);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vratit' }]]);
  });

  it('smazání zařízení medvídka přesto odpáruje a uklidí', async () => {
    const s = await rozbita();
    await s.app.inject({ method: 'DELETE', url: '/api/zarizeni/hugo-01', headers: s.spravce });
    expect(s.volaniFaze2.map(([co]) => co)).toEqual(['smazano']);
  });

  it('úprava a změna jazyka jsou i tak v záznamu činností a jazyk se pošle medvídkovi', async () => {
    const s = await rozbita();
    await s.app.inject({ method: 'PUT', url: '/api/zarizeni/hugo-01', headers: s.sestra, payload: { CHILD_NAME: 'Olga' } });
    await post(s, '/api/zarizeni/hugo-01/jazyk', { jazyk: 'uk' });
    expect(s.ucty.zaznamy.map((z) => z.akce)).toEqual(['nastaveni_zmeneno', 'jazyk']);
    expect(s.link.configy).toEqual([['hugo-01', { jazyk: 'uk' }]]);
  });
});
