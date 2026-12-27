import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { nastavitPohled } from '../ucty/pohled';

const pohled = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
const revize = '00000000-0000-4000-8000-000000000003';
const jina = '00000000-0000-4000-8000-000000000004';
const novy = { jmeno: 'Tereza Dvořáková', dite: 'Žofie', oddeleni: 'Odběry' };
const ucet = {
  ...novy, id, revize, vytvoreno: '2031-02-01T10:00:00Z', pripojen: false, aktivace_do: null, zarizeni: null,
};
const aktivni = { ...ucet, pripojen: true };
const cil = { id: 'hugo-01', mac: '02:00:00:00:00:01', oddeleni: novy.oddeleni, nazev: 'Bruno', umisteni: 'Pokoj 12' };
const zapujcka = {
  ...novy, ucet: id, nazev: 'Bruno', online: true, pripraven: true, vyprsela: false,
  od: '2031-02-02T10:00:00.000Z', do: '2031-02-16T22:59:59.999Z', den: '2031-02-16',
};
const predani = { ...zapujcka, zarizeni: cil.id };
const prehled = {
  dnes: '2031-02-02', vychoziDo: '2031-02-16', pristup: 'pripojeno',
  ucty: [{ ...aktivni, zarizeni: cil.id }], zapujcky: { [cil.id]: zapujcka },
};
const aktivace = {
  ucet: id, revize: jina, vyprsi: new Date(Date.now() + 72 * 3_600_000).toISOString(),
  kod: 'ABC234', qr: { url: 'https://rodice.example', kod: 'ABC234', typ: 'domov' },
};

function jednou(odpoved: Response) {
  const sit = vi.fn().mockResolvedValueOnce(odpoved);
  vi.stubGlobal('fetch', sit);
  return sit;
}

const signal = () => new AbortController().signal;
beforeEach(() => nastavitPohled(pohled));
afterEach(() => {
  nastavitPohled(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('společný přehled zápůjček', () => {
  it('ponechá účet obsazený i bez dostupných podrobností o medvídkovi', async () => {
    for (const data of [prehled, { ...prehled, pristup: 'odpojeno', zapujcky: {} }]) {
      jednou(Response.json(data));
      await expect(api.domov.prehled(signal())).resolves.toEqual(data);
    }
  });

  it('nezobrazí smíšené rodiny, neplatná data, duplicitní vazby ani neověřené údaje', async () => {
    const obsazeny = prehled.ucty[0];
    for (const zmena of [
      { dnes: '2031-02-31' }, { vychoziDo: '2031-02-01' }, { pristup: 'online' }, { ucty: [] },
      { ucty: [obsazeny, ucet] }, { ucty: [obsazeny, { ...obsazeny, id: jina }] },
      { ucty: [{ ...obsazeny, revize: null }] }, { ucty: [{ ...obsazeny, dite: 'Petr' }] },
      { ucty: [{ ...obsazeny, oddeleni: 'EKG' }] }, { ucty: [aktivni] }, { ucty: [{ ...obsazeny, kod: 'ABC234' }] },
      { zapujcky: { [cil.id]: { ...zapujcka, ucet: jina } } },
      { zapujcky: { [cil.id]: { ...zapujcka, do: zapujcka.od } } },
      { zapujcky: { [cil.id]: { ...zapujcka, online: false } } },
    ]) {
      jednou(Response.json({ ...prehled, ...zmena }));
      await expect(api.domov.prehled(signal())).rejects.toMatchObject({ status: 200, message: expect.stringContaining('ověřit') });
    }
  });

  it('po deseti sekundách přeruší i čtení těla', async () => {
    vi.useFakeTimers();
    const sit = vi.fn().mockResolvedValueOnce({ status: 200, ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', sit);
    const vysledek = expect(api.domov.prehled(signal())).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(10_000);
    await vysledek;
    expect(sit.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('potvrzení zápisu pro konkrétní rodinu', () => {
  it('po založení účtu přijme jen shodné údaje bez telefonu a zápůjčky', async () => {
    jednou(Response.json(ucet));
    await expect(api.domov.vytvorit(novy, signal())).resolves.toEqual(ucet);
    for (const zmena of [{ id: '' }, { revize: undefined }, { dite: 'Jana' }, { oddeleni: 'EKG' }, { pripojen: true },
      { aktivace_do: aktivace.vyprsi }, { zarizeni: cil.id }, { token: 'nezobrazovat' }]) {
      jednou(Response.json({ ...ucet, ...zmena }));
      await expect(api.domov.vytvorit(novy, signal())).rejects.toMatchObject({ status: 0, message: expect.stringContaining('založení účtu') });
    }
  });

  it('ověří nový kód podle účtu, nové revize, typu domov, adresy a čitelného kódu', async () => {
    const sit = jednou(Response.json(aktivace));
    const a = await api.domov.aktivace(ucet, signal());
    expect(a).toEqual({ revize: jina, vyprsi: aktivace.vyprsi, kod: aktivace.kod, qr: aktivace.qr });
    expect(JSON.parse(sit.mock.calls[0][1].body)).toEqual({ revize });
    const qr = aktivace.qr;
    for (const zmena of [{ revize }, { ucet: jina }, { vyprsi: new Date(0).toISOString() }, { kod: 'XYZ789' },
      { qr: { ...qr, typ: undefined } }, { qr: { ...qr, ucet: id } }, { qr: { ...qr, url: 'http://rodice.example' } }]) {
      jednou(Response.json({ ...aktivace, ...zmena }));
      await expect(api.domov.aktivace(ucet, signal())).rejects.toMatchObject({ status: 0, message: expect.stringContaining('Kód zatím nepředávejte') });
    }
  });

  it('při předání posílá původní výběr bez soukromých poznámek a ověří medvídka, účet i sjednaný den', async () => {
    const sit = jednou(Response.json(predani));
    const vybrany = { ...cil, poznamka: 'Soukromá poznámka' };
    await expect(api.domov.pujcit(vybrany, aktivni, predani.den, signal())).resolves.toEqual(zapujcka);
    const [url, volby] = sit.mock.calls[0];
    expect(url).toBe('/api/zarizeni/hugo-01/domov');
    expect(volby.headers.get('X-Hugo-Pohled')).toBe(pohled);
    expect(volby.redirect).toBe('error');
    expect(JSON.parse(volby.body)).toEqual({
      ucet: id, revize, do: predani.den,
      cil: { mac: cil.mac, oddeleni: cil.oddeleni, nazev: cil.nazev, umisteni: cil.umisteni },
    });
    for (const zmena of [{ ucet: jina }, { oddeleni: 'EKG' }, { jmeno: 'Jana' }, { dite: 'Jana' }, { den: prehled.dnes },
      { zarizeni: 'hugo-02' }, { nazev: 'Eda' }, { zarizeni: undefined }, { od: predani.do }, { vyprsela: true }, { online: 'ano' }]) {
      jednou(Response.json({ ...predani, ...zmena }));
      await expect(api.domov.pujcit(cil, aktivni, predani.den, signal()))
        .rejects.toMatchObject({ status: 0, message: expect.stringContaining('Medvídka zatím nepředávejte') });
    }
  });

  it('nespustí neplatné předání a bez přihlášení nevytvoří účet ani neodebere telefon', async () => {
    const sit = jednou(Response.json(predani));
    for (const u of [ucet, { ...aktivni, oddeleni: 'EKG' }, { ...aktivni, zarizeni: 'hugo-02' }, { ...aktivni, zamceno_do: predani.do }]) {
      await expect(api.domov.pujcit(cil, u, predani.den, signal())).rejects.toMatchObject({ status: 409 });
    }
    await expect(api.domov.pujcit({ ...cil, mac: '' }, aktivni, predani.den, signal())).rejects.toMatchObject({ status: 409 });
    nastavitPohled(undefined);
    await expect(api.domov.vytvorit(novy, signal())).rejects.toMatchObject({ status: 401 });
    await expect(api.domov.odhlasit(aktivni, signal())).rejects.toMatchObject({ status: 401 });
    expect(sit).not.toHaveBeenCalled();
  });

  it('odhlášení, smazání i vrácení musí mít výslovné potvrzení původní akce', async () => {
    for (const akce of [
      () => api.domov.odhlasit(aktivni, signal()), () => api.domov.smazat(ucet, signal()),
      () => api.domov.vratit(cil.id, zapujcka, signal()),
    ]) {
      for (const odpoved of [new Response(null, { status: 204 }), Response.json({ ok: false }),
        Response.json({ ok: true }, { status: 202 }), Response.json({ chyba: 'Skrytý údaj' }, { status: 500 })]) {
        const sit = jednou(odpoved);
        await expect(akce()).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/^Centrum nepotvrdilo/) });
        expect(sit).toHaveBeenCalledTimes(1);
      }
    }
    const sit = jednou(Response.json({ ok: true }));
    await expect(api.domov.vratit(cil.id, zapujcka, signal())).resolves.toBe(true);
    expect(JSON.parse(sit.mock.calls[0][1].body)).toEqual({ ucet: id, od: zapujcka.od });
  });

  it('po 20 sekundách zastaví čekání na potvrzení a zápis neopakuje', async () => {
    vi.useFakeTimers();
    const sit = vi.fn().mockResolvedValueOnce({ status: 200, ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', sit);
    const vysledek = expect(api.domov.pujcit(cil, aktivni, predani.den, signal())).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(19_999);
    expect(sit.mock.calls[0][1].signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vysledek;
    expect(sit.mock.calls[0][1].signal.aborted).toBe(true);
    expect(sit).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
