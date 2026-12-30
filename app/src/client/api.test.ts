import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Device, Settings } from '@shared/schema';
import { NEPREVZATE_PRIVOLANI, ZMENA_UPOZORNENI } from '@shared/udalosti';
import { api, odebiratZmenyRelace } from './api';
import { upravaZarizeni } from './lib/upravaZarizeni';
import { nastavitPohled } from './ucty/pohled';

afterEach(() => {
  nastavitPohled(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('změna uložených klíčů a hesel', () => {
  const pohled = '00000000-0000-4000-8000-000000000001';
  const profil = { nazev: 'Odběr', ssid: ' Síť A ' };
  const puvodni = { klic: 'WIFI_PASS_ODBER', profil, maska: '', nastaveno: false, revize: 'b'.repeat(64) };
  const ulozeno = { ...puvodni, maska: '•••••', nastaveno: true, revize: 'a'.repeat(64) };
  const ukazka = '  pouze syntetický příklad  ';

  it('bez pohledu nebo verze neodesílá a v ověřeném zápisu zachová všechny mezery', async () => {
    const sit = vi.fn().mockResolvedValueOnce(Response.json(ulozeno));
    vi.stubGlobal('fetch', sit);
    await expect(api.tajne([profil])).rejects.toMatchObject({ status: 401 });
    await expect(api.zmenitTajne(puvodni, ukazka)).rejects.toMatchObject({ status: 401 });
    nastavitPohled(pohled);
    await expect(api.zmenitTajne({ ...puvodni, revize: 'vadna' }, ukazka)).rejects.toMatchObject({ status: 409 });
    for (const data of ['   ', 'dva\nradky', 'x'.repeat(4097)]) {
      await expect(api.zmenitTajne(puvodni, data)).rejects.toMatchObject({ status: 400 });
    }
    expect(sit).not.toHaveBeenCalled();
    await expect(api.zmenitTajne(puvodni, ukazka)).resolves.toEqual(ulozeno);
    const [url, req] = sit.mock.calls[0];
    expect(url).toBe('/api/tajne/WIFI_PASS_ODBER');
    expect(req).toMatchObject({ method: 'PUT', cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
    expect(req.headers.get('X-Hugo-Pohled')).toBe(pohled);
    expect(req.headers.get('X-Hugo-Tajne')).toBe(puvodni.revize);
    expect(JSON.parse(req.body)).toEqual({ hodnota: ukazka });
  });

  it('odmítne jiný profil, prázdnou odpověď i odpověď pro předchozí přihlášení', async () => {
    nastavitPohled(pohled);
    const sit = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...ulozeno, profil: { ...profil, ssid: 'Jiná' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockImplementationOnce(async () => { nastavitPohled('00000000-0000-4000-8000-000000000002'); return Response.json(ulozeno); });
    vi.stubGlobal('fetch', sit);
    for (const status of [0, 0, 409]) {
      await expect(api.zmenitTajne(puvodni, ukazka)).rejects.toMatchObject({ status });
    }
    expect(sit).toHaveBeenCalledTimes(3);
  });

  it('chybovou odpověď s vloženou hodnotou nepředá ani ve skrytých datech', async () => {
    nastavitPohled(pohled);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () =>
      Response.json({ chyba: ukazka, pole: { hodnota: ukazka } }, { status: 409 })));
    await expect(api.tajne([profil])).rejects.toMatchObject({ data: { chyba: 'Stav klíčů a hesel se nepodařilo ověřit. Zkontrolujte připojení a načtěte stav znovu.' } });
    const chyba = await api.zmenitTajne(puvodni, ukazka).catch((e) => e);
    expect(chyba.status).toBe(409);
    expect(chyba.message).toMatch(/mezitím/);
    expect(JSON.stringify(chyba)).not.toContain(ukazka.trim());
  });

  it('po pomalém čtení a zápisu ukončí požadavky bez automatického opakování', async () => {
    vi.useFakeTimers();
    nastavitPohled(pohled);
    const sit = vi.fn().mockResolvedValue({ status: 200, ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', sit);
    const nacteni = expect(api.tajne([profil])).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(10_000);
    await nacteni;
    const zapis = expect(api.zmenitTajne(puvodni, ukazka)).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(12_000);
    await zapis;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sit).toHaveBeenCalledTimes(2);
    for (const [, init] of sit.mock.calls) expect(init.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('nastavení Centra na více stanicích', () => {
  const pohled = '00000000-0000-4000-8000-000000000001';
  const nastaveni = Settings.parse(YAML.parse(readFileSync('data/nastaveni.example.yaml', 'utf8')));
  const verze = { oddeleni: 'a'.repeat(64), hlas_oddeleni: 'b'.repeat(64), vychozi: 'c'.repeat(64) };
  const zmena = { oddeleni: ['Odběry', 'Echo'] };

  it('ověří pohled i revizi před odesláním a hlavička obsahuje jen upravované skupiny', async () => {
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ ...nastaveni, ...zmena }));
    vi.stubGlobal('fetch', sit);
    await expect(api.ulozitNastaveni(zmena, verze)).rejects.toMatchObject({ status: 401 });
    nastavitPohled(pohled);
    await expect(api.ulozitNastaveni(zmena, {})).rejects.toMatchObject({ status: 409 });
    await expect(api.ulozitNastaveni({ ...zmena, vychozi: nastaveni.vychozi }, { oddeleni: verze.oddeleni })).rejects.toMatchObject({ status: 409 });
    expect(sit).not.toHaveBeenCalled();
    await expect(api.ulozitNastaveni(zmena, verze)).resolves.toMatchObject(zmena);
    const [url, req] = sit.mock.calls[0];
    expect(url).toBe('/api/nastaveni');
    expect(req.method).toBe('PUT');
    expect(req.headers.get('X-Hugo-Pohled')).toBe(pohled);
    expect(JSON.parse(req.headers.get('X-Hugo-Nastaveni'))).toEqual({ oddeleni: verze.oddeleni });
    expect(JSON.parse(req.body)).toEqual(zmena);
  });

  it('hlas mění v samostatné cestě a výsledek kontroluje i pro ostatní oddělení', async () => {
    nastavitPohled(pohled);
    const hlas = { voice_id: 'PuvodniHlas000000', rychlost: 1.15 };
    const pozadavek = { oddeleni: 'Odběry', ...hlas };
    const hlasy = { hlas_oddeleni: { Echo: hlas, Odběry: hlas } };
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ ...nastaveni, hlas_oddeleni: { Odběry: hlas } }))
      .mockResolvedValueOnce(Response.json({ ...nastaveni, ...hlasy }));
    vi.stubGlobal('fetch', sit);
    await expect(api.ulozitNastaveni(hlasy, verze, undefined, pozadavek)).rejects.toMatchObject({ status: 0 });
    await expect(api.ulozitNastaveni(hlasy, verze, undefined, pozadavek)).resolves.toMatchObject(hlasy);
    const [url, req] = sit.mock.calls[0];
    expect(url).toBe('/api/nastaveni/hlas-oddeleni');
    expect(JSON.parse(req.headers.get('X-Hugo-Nastaveni'))).toEqual({ hlas_oddeleni: verze.hlas_oddeleni });
    expect(JSON.parse(req.body)).toEqual(pozadavek);
  });

  it('časový limit zahrnuje neúplné tělo, po něm proběhne jen výslovná kontrola', async () => {
    vi.useFakeTimers();
    nastavitPohled(pohled);
    const stav = { nastaveni, revize_pohledu: pohled, revize_nastaveni: verze };
    const sit = vi.fn().mockResolvedValueOnce({ status: 200, ok: true, json: () => new Promise(() => {}) })
      .mockResolvedValueOnce(Response.json(stav));
    vi.stubGlobal('fetch', sit);
    const vysledek = expect(api.ulozitNastaveni(zmena, verze)).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(12_000);
    await vysledek;
    expect(sit.mock.calls[0][1].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sit).toHaveBeenCalledTimes(1);
    await expect(api.zkontrolovatNastaveni(['oddeleni'])).resolves.toEqual({ nastaveni, verze: { oddeleni: verze.oddeleni } });
    expect(sit.mock.calls[1][0]).toBe('/api/stav');
    expect(sit.mock.calls[1][1].method).toBe('GET');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('neuzná prázdné potvrzení, zachová konflikt a nepřevezme odpověď jiné relace', async () => {
    nastavitPohled(pohled);
    const stav = { nastaveni, revize_pohledu: pohled, revize_nastaveni: verze };
    const sit = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ chyba: 'Novější změna.' }, { status: 409 }));
    vi.stubGlobal('fetch', sit);
    await expect(api.ulozitNastaveni(zmena, verze)).rejects.toMatchObject({ status: 0 });
    await expect(api.ulozitNastaveni(zmena, verze)).rejects.toMatchObject({ status: 409, message: 'Novější změna.' });
    for (const rozdil of [{ zamceno: true }, { revize_nastaveni: {} }, { revize_pohledu: 'jiný' }, { nastaveni: {} }]) {
      sit.mockResolvedValueOnce(Response.json({ ...stav, ...rozdil }));
      await expect(api.zkontrolovatNastaveni(['oddeleni'])).rejects.toMatchObject({ status: 0 });
    }
  });

  it('odmítne dvojí ID hlasu i chybný seznam a zahodí nepovolený odkaz na ukázku', async () => {
    const hlas = { voice_id: 'PuvodniHlas000000', jmeno: 'Tereza', preview_url: 'https://odkaz.example/test.mp3',
      pohlavi: null, vek: null, prizvuk: 'czech', popis: null };
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ klic: true, hlasy: [hlas] }))
      .mockResolvedValueOnce(Response.json({ klic: true, hlasy: [hlas, hlas] }))
      .mockResolvedValueOnce(Response.json({ klic: true, hlasy: [{}] }));
    vi.stubGlobal('fetch', sit);
    await expect(api.hlasy()).resolves.toEqual({ klic: true, hlasy: [{ ...hlas, preview_url: null }] });
    await expect(api.hlasy()).rejects.toMatchObject({ status: 0 });
    await expect(api.hlasy()).rejects.toMatchObject({ status: 0 });
  });
});

describe('uložení nastavení medvídka', () => {
  const pred = Device.parse({
    ...Settings.parse(YAML.parse(readFileSync('data/nastaveni.example.yaml', 'utf8'))).vychozi,
    id: 'hugo-01', nazev: 'Medvídek Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 1', poznamka: 'Jiný údaj',
    mac: '02:48:55:47:4F:01', stav: 'offline', aktivita: 'klid', firmware_verze: '', posledni_aktivita: '',
    wifi_profil: '', pamet: ['Jen u návštěvy.'],
  });
  const pohled = '00000000-0000-4000-8000-000000000001';
  const navsteva = '00000000-0000-4000-8000-000000000002';
  const revizeVraceni = '4c'.repeat(32);
  const uprava = upravaZarizeni(pred, { umisteni: 'Pokoj 2', DEFAULT_VOLUME: 0 }, navsteva);
  const po = { ...pred, umisteni: uprava.umisteni, DEFAULT_VOLUME: 0, poznamka: 'Nová poznámka' };

  const puvodni = { nazev: pred.nazev, oddeleni: pred.oddeleni, umisteni: pred.umisteni };
  const priradit = { mac: '02:48:55:47:4F:02', ceka_od: '2026-03-04T10:11:12.000Z', puvodni_mac: '',
    nazev: 'Eda', oddeleni: 'Odběry', umisteni: 'Pokoj 3' };

  it('uzná jen spárování správného zařízení na správném místě bez údajů dítěte', async () => {
    const d = { ...pred, nazev: priradit.nazev, umisteni: priradit.umisteni, mac: priradit.mac, pamet: [] };
    const vymena = { ...priradit, id: pred.id, puvodni, puvodni_mac: pred.mac };
    const sit = vi.fn();
    vi.stubGlobal('fetch', sit);
    await expect(api.sparovat(vymena, [pred.id])).rejects.toMatchObject({ status: 401 });
    expect(sit).not.toHaveBeenCalled();
    nastavitPohled(pohled);
    for (const zmena of [{ id: 'hugo-99' }, { mac: pred.mac }, { nazev: 'Jiný' }, { umisteni: '' },
      { oddeleni: 'Jiné' }, { CHILD_NAME: 'Zorka' }, { CHILD_AGE: '0' }, { pas: true }, { pamet: ['Údaj'] }]) {
      sit.mockResolvedValueOnce(Response.json({ ...d, ...zmena }));
      await expect(api.sparovat(vymena, [pred.id])).rejects.toMatchObject({
        status: 0, message: expect.stringMatching(/^Centrum nepotvrdilo spárování/),
      });
    }
    sit.mockResolvedValueOnce(Response.json(d)).mockResolvedValueOnce(Response.json(d))
      .mockResolvedValueOnce(Response.json({ ...d, id: 'hugo-99' }));
    await expect(api.sparovat(vymena, [pred.id])).resolves.toEqual(d);
    await expect(api.sparovat(priradit, [pred.id])).rejects.toMatchObject({ status: 0 });
    await expect(api.sparovat(priradit, [pred.id])).resolves.toMatchObject({ id: 'hugo-99' });
  });

  it('při nedokončené výměně zachová pokyn k obnově seznamu a skryje technickou chybu', async () => {
    nastavitPohled(pohled);
    const chyba = 'Původní přístup byl zrušen. Záznam zůstal bez párování. Obnovte seznam a ověřte medvídka i jeho umístění.';
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ chyba }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ chyba: 'Service Unavailable' }, { status: 503 }));
    vi.stubGlobal('fetch', sit);
    const vymena = { ...priradit, id: pred.id, puvodni, puvodni_mac: pred.mac };
    await expect(api.sparovat(vymena, [pred.id])).rejects.toMatchObject({ status: 503, message: chyba });
    await expect(api.sparovat(vymena, [pred.id])).rejects.toMatchObject({
      status: 0, message: expect.stringMatching(/^Centrum nepotvrdilo spárování/),
    });
  });

  it('bez úplného potvrzení nepovažuje odmítnutí ani odpárování za úspěšné', async () => {
    nastavitPohled(pohled);
    for (const odeslat of [() => api.odmitnout(priradit.mac, priradit.ceka_od), () => api.odparovat(pred.id, pred.mac, puvodni)]) {
      const sit = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(Response.json({ ok: true }, { status: 202 }))
        .mockResolvedValueOnce(Response.json({ ok: true, zprava: 'Zorka' }))
        .mockResolvedValueOnce(Response.json({ ok: false }))
        .mockResolvedValueOnce(Response.json({ ok: true }));
      vi.stubGlobal('fetch', sit);
      for (let i = 0; i < 4; i++) await expect(odeslat()).rejects.toMatchObject({ status: 0 });
      await expect(odeslat()).resolves.toBe(true);
      expect(sit).toHaveBeenCalledTimes(5);
    }
  });

  it('párování, odmítnutí i odpárování mají lhůtu včetně těla odpovědi a neopakují se', async () => {
    vi.useFakeTimers();
    nastavitPohled(pohled);
    const sit = vi.fn().mockResolvedValue({ status: 200, ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', sit);
    for (const odeslat of [() => api.sparovat(priradit, []), () => api.odmitnout(priradit.mac, priradit.ceka_od),
      () => api.odparovat(pred.id, pred.mac, puvodni)]) {
      const chyba = expect(odeslat()).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/^Centrum nepotvrdilo/) });
      const { signal, headers } = sit.mock.calls.at(-1)![1];
      expect(headers.get('X-Hugo-Pohled')).toBe(pohled);
      await vi.advanceTimersByTimeAsync(11_999);
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await chyba;
      expect(signal.aborted).toBe(true);
    }
    expect(sit).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('při vydání rozliší původní místnost od nové a cizí údaje z odpovědi nezobrazí', async () => {
    const req = { jmeno: 'Týna', vek: '7', vysetreni: 'odber', zacit: false, umisteni: 'Pokoj 7' } as const;
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ ok: true, zprava: 'Tajný text', odlozeno: true }))
      .mockResolvedValueOnce(Response.json({ ok: true, zprava: '', odlozeno: false }))
      .mockResolvedValueOnce(Response.json({ ok: true, zprava: '', odlozeno: true }));
    vi.stubGlobal('fetch', sit);
    await expect(api.vydat(pred.id, req, pred)).rejects.toMatchObject({ status: 401 });
    expect(sit).not.toHaveBeenCalled();
    nastavitPohled(pohled);
    const vydani = await api.vydat(pred.id, req, pred);
    expect(vydani).toEqual({ ok: true, zprava: expect.stringMatching(/^Vydání je uložené v Centru/), odlozeno: true });
    expect(vydani.zprava).not.toContain('Tajný text');
    expect(JSON.parse(sit.mock.calls[0][1].body)).toEqual({ ...req, cil: { mac: pred.mac, ...puvodni } });
    expect(sit.mock.calls[0][1].headers.get('X-Hugo-Pohled')).toBe(pohled);
    await expect(api.vratit(pred.id, navsteva, revizeVraceni)).resolves.toEqual({ ok: true, zprava: '', odlozeno: false });
    await expect(api.vratit(pred.id, navsteva, revizeVraceni)).resolves.toMatchObject({ odlozeno: true, zprava: expect.stringContaining('Nepředávejte') });
  });

  it('neprohlásí vrácení za potvrzené bez výslovného výsledku, 409 zachová', async () => {
    nastavitPohled(pohled);
    for (const odpoved of [
      new Response(null, { status: 204 }), Response.json({ ok: true, zprava: '' }),
      Response.json({ ok: true, odlozeno: 'false', zprava: '' }), Response.json({ ok: false, zprava: '', odlozeno: true }),
      Response.json({ ok: true, odlozeno: false, zprava: '' }, { status: 202 }),
      Response.json({ chyba: 'Neveřejný údaj' }, { status: 500 }),
    ]) {
      const sit = vi.fn().mockResolvedValueOnce(odpoved);
      vi.stubGlobal('fetch', sit);
      await expect(api.vratit(pred.id, navsteva, revizeVraceni)).rejects.toMatchObject({
        status: 0, message: expect.stringMatching(/^Centrum nepotvrdilo vrácení\./),
      });
      expect(sit).toHaveBeenCalledTimes(1);
    }
    const chyba = 'Počkejte, až medvídek potvrdí předchozí příkaz.';
    vi.stubGlobal('fetch', async () => Response.json({ chyba }, { status: 409 }));
    await expect(api.vratit(pred.id, navsteva, revizeVraceni)).rejects.toMatchObject({ status: 409, message: chyba });
  });

  it('neopakuje příkaz při pomalé síti ani při nedokončeném těle odpovědi', async () => {
    vi.useFakeTimers();
    nastavitPohled(pohled);
    const sit = vi.fn().mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce({ status: 200, ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', sit);
    for (const klik of [() => api.faze(pred.id, 'priprava', navsteva), () => api.rict(pred.id, 'Ahoj', 'sestra', navsteva)]) {
      const vysledek = expect(klik()).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/^Centrum nepotvrdilo/) });
      const { signal, body } = sit.mock.calls.at(-1)![1];
      expect(JSON.parse(body).navsteva).toBe(navsteva);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await vysledek;
      expect(signal.aborted).toBe(true);
    }
    expect(sit).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('odliší přijetí od odmítnutí, nepřebírá volný text ani neúplný výsledek', async () => {
    nastavitPohled(pohled);
    const odmitnuti = { ok: false, zprava: 'Medvídek už je v rozhovoru.' };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json(odmitnuti))
      .mockResolvedValueOnce(Response.json({ ok: false, zprava: 'Tajný údaj' }))
      .mockResolvedValueOnce(Response.json({ ok: true, zprava: '', odlozeno: true }))
      .mockResolvedValueOnce(Response.json({ ok: 'true', zprava: '' }))
      .mockResolvedValueOnce(Response.json({ ok: true, zprava: 'Tajný údaj' })));
    const odeslat = () => api.prikaz(pred.id, { prikaz: 'zacit' }, navsteva);
    await expect(odeslat()).resolves.toEqual(odmitnuti);
    await expect(odeslat()).resolves.toEqual({ ok: false, zprava: 'Medvídek příkaz nepotvrdil.' });
    await expect(odeslat()).rejects.toThrow(/^Centrum nepotvrdilo příkaz/);
    await expect(odeslat()).rejects.toThrow(/^Centrum nepotvrdilo příkaz/);
    await expect(odeslat()).resolves.toEqual({ ok: true, zprava: '' });
  });

  it('ověří medvídka i skutečně uložený jazyk', async () => {
    nastavitPohled(pohled);
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ ...pred, jazyk: 'sk' }))
      .mockResolvedValueOnce(Response.json({ ...pred, jazyk: 'sk', id: 'hugo-02' }))
      .mockResolvedValueOnce(Response.json({ ...pred, jazyk: 'cs' }))
      .mockResolvedValueOnce(Response.json({ ...pred, jazyk: undefined })));
    await expect(api.jazyk(pred.id, 'sk', navsteva)).resolves.toEqual({ ...pred, jazyk: 'sk' });
    for (const jazyk of ['sk', 'sk', 'cs'] as const) {
      await expect(api.jazyk(pred.id, jazyk, navsteva)).rejects.toThrow(/^Centrum nepotvrdilo změnu jazyka/);
    }
  });

  it('pošle původní hodnoty právě upravovaných polí, návštěvu a pohled, zachová cizí poznámku', async () => {
    const sit = vi.fn().mockResolvedValueOnce(Response.json(po));
    vi.stubGlobal('fetch', sit);
    await expect(api.ulozit(pred.id, uprava)).rejects.toMatchObject({ status: 401 });
    expect(sit).not.toHaveBeenCalled();
    nastavitPohled(pohled);
    await expect(api.ulozit(pred.id, uprava)).resolves.toEqual(po);
    const [url, volby] = sit.mock.calls[0];
    expect(url).toBe('/api/zarizeni/hugo-01');
    expect(volby.method).toBe('PUT');
    expect(volby.headers.get('X-Hugo-Pohled')).toBe(pohled);
    expect(JSON.parse(volby.body)).toEqual({
      navsteva, umisteni: 'Pokoj 2', DEFAULT_VOLUME: 0,
      pred_zmenou: { mac: pred.mac, oddeleni: pred.oddeleni, hodnoty: {
        umisteni: 'Pokoj 1', DEFAULT_VOLUME: pred.DEFAULT_VOLUME,
      } },
    });
  });

  it('neprůkaznou odpověď ani jiného medvídka nevydává za úspěch a zápis neopakuje', async () => {
    nastavitPohled(pohled);
    for (const odpoved of [
      new Response(null, { status: 204 }), Response.json({ ok: true }), Response.json({ ...po, id: 'hugo-02' }),
      Response.json({ ...po, DEFAULT_VOLUME: 10 }), Response.json({ ...po, mac: '' }),
      Response.json({ ...po, umisteni: pred.umisteni }), Response.json({ ...po, oddeleni: 'EKG' }),
      Response.json({ chyba: 'Neveřejný údaj' }, { status: 500 }),
    ]) {
      const sit = vi.fn().mockResolvedValueOnce(odpoved);
      vi.stubGlobal('fetch', sit);
      await expect(api.ulozit(pred.id, uprava)).rejects.toThrow(/^Centrum nepotvrdilo uložení\./);
      expect(sit).toHaveBeenCalledTimes(1);
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ...pred, VOICE_ID: null })));
    await expect(api.ulozit(pred.id, upravaZarizeni(pred, { VOICE_ID: '' }, null))).rejects.toThrow(/nepotvrdilo/);
  });

  it('oddělí výslovný konflikt od přerušeného přenosu a po deseti sekundách přeruší i čtení odpovědi', async () => {
    vi.useFakeTimers();
    nastavitPohled(pohled);
    const chyba = 'Nastavení medvídka se mezitím změnilo.';
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ chyba }, { status: 409 }))
      .mockRejectedValueOnce(new Error('Neveřejný údaj'))
      .mockResolvedValueOnce({ status: 200, ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', sit);
    await expect(api.ulozit(pred.id, uprava)).rejects.toMatchObject({ message: chyba, status: 409 });
    await expect(api.ulozit(pred.id, uprava)).rejects.toThrow(/nepotvrdilo/);
    const vysledek = expect(api.ulozit(pred.id, uprava)).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(10_000);
    await vysledek;
    expect(sit.mock.calls[2][1].signal.aborted).toBe(true);
    expect(sit).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('diagnostika medvídka', () => {
  const cas = '2026-11-27T09:05:08.000Z';
  const mereni = {
    firmware_verze: 'verze 1', pripojeno: true, posledni_kontakt: cas, posledni_restart: null,
    wifi_signal_dbm: -61, ram_kb: null, prumerna_odezva_ms: 0, rozhovoru_dnes: 0,
    posledni_chyby: [{ cas, zprava: 'Medvídek ohlásil chybu zvuku.' }],
  };

  it('ověří naměřené nuly a nevydá volný text staršího serveru', async () => {
    const controller = new AbortController();
    const data = { ...mereni, posledni_chyby: [...mereni.posledni_chyby, { cas, zprava: 'HTTP 529 interní', detail: 'interní' }] };
    const sit = vi.fn().mockResolvedValueOnce(Response.json(data));
    vi.stubGlobal('fetch', sit);
    const vysledek = await api.diagnostika('hugo-01', controller.signal);
    expect(sit).toHaveBeenCalledWith('/api/zarizeni/hugo-01/diagnostika', expect.objectContaining({ signal: controller.signal }));
    expect(vysledek).toEqual({ ...mereni, posledni_chyby: [...mereni.posledni_chyby, { cas, zprava: 'Medvídek ohlásil chybu.' }] });
  });

  it('při neúplných, ukázkových nebo chybných datech nedoplní prázdný přehled', async () => {
    for (const zmena of [
      { ukazkova: true }, { rozhovoru_dnes: -1 }, { posledni_chyby: null },
      { posledni_chyby: Array(11).fill(mereni.posledni_chyby[0]) }, { posledni_restart: 'včera' },
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ...mereni, ...zmena })));
      await expect(api.diagnostika('hugo-01')).rejects.toThrow('Údaje z diagnostiky nelze ověřit.');
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ chyba: 'interní údaj' }, { status: 500 })));
    await expect(api.diagnostika('hugo-01')).rejects.toMatchObject({ status: 500, message: 'Diagnostiku se nepodařilo načíst.' });
  });
});

describe('obnovení účtu na sdíleném zařízení', () => {
  const sestra = {
    id: 's1', osobni_cislo: 'SESTRA1', role: 'sestra', jmeno: 'Eva', oddeleni: ['Odběry'],
    aktivni: true, ma_pin: true, musi_zmenit_heslo: false, vytvoreno: '2025-01-01', posledni_prihlaseni: null,
  };
  const platny = { prvniSpusteni: false, uzivatel: sestra, zamceno: false, revize_pohledu: '00000000-0000-4000-8000-000000000001' };

  describe('předání účtu zaměstnanci', () => {
    const cil = { ...sestra, role: 'sestra' as const, revize_uctu: '00000000-0000-4000-8000-000000000002' };
    const novy = { ...cil, ma_pin: false, musi_zmenit_heslo: true, revize_uctu: '00000000-0000-4000-8000-000000000003' };
    const odpoved = { uzivatel: novy, docasne_heslo: 'x'.repeat(12) };

    it('pošle revizi účtu i pohled správce a ověří nový záznam', async () => {
      nastavitPohled(platny.revize_pohledu);
      const sit = vi.fn().mockResolvedValueOnce(Response.json([cil])).mockResolvedValueOnce(Response.json(odpoved));
      vi.stubGlobal('fetch', sit);
      const [u] = await api.uzivatele.seznam();
      expect(await api.uzivatele.resetHesla(u)).toEqual(odpoved);
      const [url, volby] = sit.mock.calls[1];
      expect(url).toBe('/api/uzivatele/s1/reset-hesla');
      expect(volby).toMatchObject({ method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
      expect(new Headers(volby.headers).get('X-Hugo-Pohled')).toBe(platny.revize_pohledu);
      expect(new Headers(volby.headers).get('X-Hugo-Ucet')).toBe(cil.revize_uctu);
      expect(volby.body).toBeUndefined();
    });

    it('bez pohledu ani po zrušení neposílá změnu a nečte seznam', async () => {
      const sit = vi.fn();
      vi.stubGlobal('fetch', sit);
      await expect(api.uzivatele.seznam()).rejects.toMatchObject({ status: 401 });
      await expect(api.uzivatele.deaktivovat(cil)).rejects.toMatchObject({ status: 401 });
      nastavitPohled(platny.revize_pohledu);
      const rizeni = new AbortController();
      rizeni.abort();
      await expect(api.uzivatele.resetHesla(cil, rizeni.signal)).rejects.toThrow();
      expect(sit).not.toHaveBeenCalled();
    });

    it('odmítne opakované účty i chybějící revizi', async () => {
      nastavitPohled(platny.revize_pohledu);
      for (const data of [[sestra], [cil, cil], [cil, { ...cil, id: 's2', osobni_cislo: 'sestra1' }]]) {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(data)));
        await expect(api.uzivatele.seznam()).rejects.toThrow('Seznam uživatelů se nepodařilo ověřit.');
      }
    });

    it('nespojí heslo s jiným zaměstnancem, oprávněním ani starým účtem', async () => {
      nastavitPohled(platny.revize_pohledu);
      for (const zmena of [
        { id: 's2' }, { osobni_cislo: 'SESTRA2' }, { jmeno: 'Jana' }, { aktivni: false },
        { revize_uctu: cil.revize_uctu }, { role: 'spravce' }, { oddeleni: ['EKG'] }, { ma_pin: true }, { musi_zmenit_heslo: false },
      ]) {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ...odpoved, uzivatel: { ...novy, ...zmena } })));
        await expect(api.uzivatele.resetHesla(cil)).rejects.toMatchObject({
          status: 200, data: { chyba: 'Centrum změnu nepotvrdilo. Než budete pokračovat, zkontrolujte účet v seznamu.' },
        });
      }
      const { role, jmeno, osobni_cislo, oddeleni } = cil;
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(odpoved)).mockResolvedValueOnce(Response.json(odpoved)));
      await expect(api.uzivatele.pridat({ role, jmeno, osobni_cislo: 'SESTRA2', oddeleni })).rejects.toThrow('Centrum změnu nepotvrdilo.');
      await expect(api.uzivatele.pridat({ role, jmeno, osobni_cislo, oddeleni })).resolves.toEqual(odpoved);
    });

    it.each(['zavření', 'časový limit'])('přeruší i čtení odpovědi a neopakuje reset při události %s', async (duvod) => {
      vi.useFakeTimers();
      nastavitPohled(platny.revize_pohledu);
      const rizeni = new AbortController();
      const sit = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: () => new Promise(() => {}) });
      vi.stubGlobal('fetch', sit);
      const vysledek = expect(api.uzivatele.resetHesla(cil, rizeni.signal)).rejects.toThrow('Centrum změnu nepotvrdilo.');
      await vi.advanceTimersByTimeAsync(1);
      if (duvod === 'zavření') rizeni.abort();
      else await vi.advanceTimersByTimeAsync(10_000);
      await vysledek;
      expect(sit.mock.calls[0][1].signal.aborted).toBe(true);
      expect(sit).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('stažení potvrzeného souboru', () => {
    const url = api.vysledkyCsvUrl({ obdobi: 'den', oddeleni: 'Odběry' });
    const soubor = 'vysledky.csv';
    const priloha = (nazev: string = soubor, data = 'Datum;Čas') => new Response(data, { headers: {
      'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${nazev}"`,
    } });

    it('po přenosu ověří účet samostatným dotazem bez použití mezipaměti', async () => {
      nastavitPohled(platny.revize_pohledu);
      for (const [cesta, jmeno] of [[url, soubor], [api.zaznamCsvUrl(), 'zaznam-cinnosti.csv']] as const) {
        const sit = vi.fn().mockResolvedValueOnce(priloha(jmeno)).mockResolvedValueOnce(Response.json(platny));
        vi.stubGlobal('fetch', sit);
        const { signal } = new AbortController();
        const data = await api.stahnoutCsv(cesta, jmeno, signal);
        expect(await data.text()).toBe('Datum;Čas');
        expect(sit.mock.calls.map(([adresa]) => adresa)).toEqual([cesta, '/api/ucet/stav']);
        for (const [, volby] of sit.mock.calls) {
          expect(volby).toMatchObject({ cache: 'no-store', credentials: 'same-origin', mode: 'same-origin', redirect: 'error' });
          expect(volby.signal).toBe(signal);
        }
        expect(new Headers(sit.mock.calls[0][1].headers).get('X-Hugo-Pohled')).toBe(platny.revize_pohledu);
      }
    });

    it('bez pohledu nebo s jinou cílovou adresou neodešle žádost', async () => {
      const sit = vi.fn();
      vi.stubGlobal('fetch', sit);
      const { signal } = new AbortController();
      await expect(api.stahnoutCsv(url, soubor, signal)).rejects.toThrow();
      nastavitPohled(platny.revize_pohledu);
      for (const adresa of [api.zaznamCsvUrl(), 'https://jinde.example' + url, url + '&format=csv', url + '#x',
        '/api/vysledky?format=json', '/api/zarizeni/1/config.h?format=csv']) {
        await expect(api.stahnoutCsv(adresa, soubor, signal)).rejects.toThrow();
      }
      expect(sit).not.toHaveBeenCalled();
    });

    it('nevydá chybu, prázdnou odpověď ani přílohu jiného typu', async () => {
      nastavitPohled(platny.revize_pohledu);
      for (const res of [
        new Response('podrobnosti serveru', { status: 500 }), new Response(null, { status: 204 }),
        new Response('podrobnosti serveru', { headers: { 'Content-Type': 'text/csv' } }),
        priloha(soubor, ''), priloha('zaznam-cinnosti.csv'), Response.json({ chyba: 'podrobnosti serveru' }),
      ]) {
        const sit = vi.fn().mockResolvedValueOnce(res);
        vi.stubGlobal('fetch', sit);
        await expect(api.stahnoutCsv(url, soubor, new AbortController().signal)).rejects.toThrow(/^Centrum nemohlo/);
        expect(sit).toHaveBeenCalledTimes(1);
      }
    });

    it('ohlásí změnu sdíleného účtu nebo zámek i těsně po přenosu', async () => {
      nastavitPohled(platny.revize_pohledu);
      const zmena = vi.fn();
      const konec = odebiratZmenyRelace(zmena);
      try {
        for (const stav of [
          { ...platny, zamceno: true }, { ...platny, revize_pohledu: '00000000-0000-4000-8000-000000000002' },
          { prvniSpusteni: false, uzivatel: null, zamceno: false }, { neplatne: true },
        ]) {
          vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(priloha()).mockResolvedValueOnce(Response.json(stav)));
          await expect(api.stahnoutCsv(url, soubor, new AbortController().signal)).rejects.toThrow();
        }
        const nesoulad = new Response(null, { status: 409, headers: { 'X-Hugo-Obnovit-Ucet': '1' } });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(nesoulad));
        await expect(api.stahnoutCsv(url, soubor, new AbortController().signal)).rejects.toThrow();
        expect(zmena.mock.calls).toEqual([[423], ['jinyPohled'], [401], ['jinyPohled']]);
      } finally { konec(); }
    });

    it('po zrušení nebo výměně výběru zahodí i právě dočtený soubor', async () => {
      for (const zrusit of [true, false]) {
        nastavitPohled(platny.revize_pohledu);
        const rizeni = new AbortController();
        const res = priloha();
        vi.spyOn(res, 'blob').mockImplementation(async () => {
          if (zrusit) rizeni.abort();
          else nastavitPohled('00000000-0000-4000-8000-000000000002');
          return new Blob(['Řádek']);
        });
        const sit = vi.fn().mockResolvedValueOnce(res);
        vi.stubGlobal('fetch', sit);
        await expect(api.stahnoutCsv(url, soubor, rizeni.signal)).rejects.toThrow();
        expect(sit).toHaveBeenCalledTimes(1);
      }
    });
  });

  it('připojí jednorázovou revizi nastavení a při nejasném výsledku neopakuje zápis', async () => {
    const revize = '00000000-0000-4000-8000-000000000003';
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal('fetch', sit);
    expect(api.configHUrl('hugo-01', revize)).toBe('/api/zarizeni/hugo-01/config.h?stahnout=1&revize_exportu=' + revize);
    await expect(api.zapsatFirmware('hugo-01', revize)).rejects.toThrow(/^Odpověď HUGO Centra/);
    expect(sit).toHaveBeenCalledTimes(1);
    expect(sit).toHaveBeenCalledWith('/api/zarizeni/hugo-01/zapsat-firmware', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ revize_exportu: revize }),
    }));
  });

  it('přenáší označení otevřené stránky jen v hlavičce chráněných dotazů', async () => {
    const revize = '00000000-0000-4000-8000-000000000001';
    nastavitPohled(revize);
    const sit = vi.fn().mockImplementation(async () => Response.json(platny));
    vi.stubGlobal('fetch', sit);
    await api.ucet.stav();
    await api.ucet.prihlasit('sestra1', 'test');
    await api.ucet.odemknout({ pin: '1234' });
    await api.stav();
    const hlavicky = sit.mock.calls.map(([, volby]) => new Headers(volby.headers));
    expect(hlavicky.map((h) => h.get('X-Hugo-Pohled'))).toEqual([null, null, revize, revize]);
    expect(hlavicky[2].get('Content-Type')).toBe('application/json');
    for (const [url, volby] of sit.mock.calls) expect(JSON.stringify([url, volby.body])).not.toContain(revize);
  });

  it('odliší změnu účtu od běžného konfliktu a od opožděné odpovědi jiné relace', async () => {
    const zmena = vi.fn();
    const konec = odebiratZmenyRelace(zmena);
    const nesoulad = () => Response.json({ chyba: 'Přihlášení se změnilo.' }, { status: 409, headers: { 'X-Hugo-Obnovit-Ucet': '1' } });
    try {
      nastavitPohled('00000000-0000-4000-8000-000000000001');
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(Response.json({ chyba: 'Změna návštěvy.' }, { status: 409 }))
        .mockResolvedValueOnce(nesoulad())
        .mockResolvedValueOnce(nesoulad())
        .mockResolvedValueOnce(Response.json({ soukrome: 'jiná relace' })));
      await expect(api.stav()).rejects.toMatchObject({ status: 409 });
      expect(zmena).not.toHaveBeenCalled();
      await expect(api.stav()).rejects.toMatchObject({ status: 409 });
      expect(zmena).toHaveBeenCalledWith('jinyPohled');
      const staraChyba = api.stav();
      const staraData = api.stav();
      nastavitPohled('00000000-0000-4000-8000-000000000002');
      await expect(staraChyba).rejects.toMatchObject({ status: 409 });
      await expect(staraData).rejects.toMatchObject({ status: 409 });
      expect(zmena).toHaveBeenCalledTimes(1);
    } finally { konec(); }
  });

  it.each(['hlavičky', 'tělo'])('přeruší neúplné čtení po 10 s (%s) a další čtení může pokračovat', async (kde) => {
    vi.useFakeTimers();
    const ceka = new Promise<never>(() => {});
    const fetch = vi.fn()
      .mockReturnValueOnce(kde === 'hlavičky' ? ceka : Promise.resolve({ status: 200, ok: true, json: () => ceka }))
      .mockResolvedValueOnce(Response.json(platny));
    vi.stubGlobal('fetch', fetch);
    const vysledek = expect(api.ucet.stav()).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/Centrum neodpovídá/) });
    const signal = fetch.mock.calls[0][1].signal as AbortSignal;
    await vi.advanceTimersByTimeAsync(9999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vysledek;
    expect(signal.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(api.ucet.stav()).resolves.toEqual(platny);
    expect(vi.getTimerCount()).toBe(0);
    expect(fetch.mock.calls.map(([url, o]) => [url, o.method])).toEqual([
      ['/api/ucet/stav', 'GET'], ['/api/ucet/stav', 'GET'],
    ]);
  });

  const spravce = { jmeno: 'Eva', osobni_cislo: 'SESTRA1', heslo: 'zkouska1', heslo2: 'zkouska1' };
  const zapisy = [
    ['prvni-spravce', () => api.ucet.prvniSpravce(spravce)],
    ['prihlasit', () => api.ucet.prihlasit('SESTRA1', 'zkouska1')],
    ['odemknout', () => api.ucet.odemknout({ pin: '1234' })],
    ['zamknout', () => api.ucet.zamknout()],
    ['aktivita', () => api.ucet.aktivita()],
    ['odhlasit', () => api.ucet.odhlasit()],
    ['zmenit-heslo', () => api.ucet.zmenitHeslo('zkouska1', 'zkouska2')],
    ['pin', () => api.ucet.nastavitPin(null, 'zkouska1')],
  ] as const;

  it.each(zapisy)('neopakuje POST %s po 10 s bez hlaviček ani při zpoždění těla', async (cesta, odeslat) => {
    vi.useFakeTimers();
    const ceka = new Promise<never>(() => {});
    const sit = vi.fn()
      .mockReturnValueOnce(ceka)
      .mockResolvedValueOnce({ status: 200, ok: true, json: () => ceka });
    vi.stubGlobal('fetch', sit);
    for (const i of [0, 1]) {
      const odmitnuto = expect(odeslat()).rejects.toMatchObject({ status: 408 });
      const signal = sit.mock.calls[i][1].signal as AbortSignal;
      expect(sit.mock.calls[i]).toMatchObject(['/api/ucet/' + cesta, { method: 'POST' }]);
      await vi.advanceTimersByTimeAsync(9999);
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await odmitnuto;
      expect(signal.aborted).toBe(true);
    }
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sit).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('účet, zámek, PIN a povinná změna hesla musí odpovídat žádosti', async () => {
    const sit = vi.fn()
      .mockResolvedValueOnce(Response.json(platny))
      .mockResolvedValueOnce(Response.json(platny))
      .mockResolvedValueOnce(Response.json({ ...platny, zamceno: true }))
      .mockResolvedValueOnce(Response.json({ ...platny, zamceno: true }))
      .mockResolvedValueOnce(Response.json(platny))
      .mockResolvedValueOnce(Response.json({ ...platny, uzivatel: { ...sestra, musi_zmenit_heslo: true } }))
      .mockResolvedValueOnce(Response.json(platny));
    vi.stubGlobal('fetch', sit);
    await expect(api.ucet.prvniSpravce(spravce)).rejects.toMatchObject({ status: 200 });
    await expect(api.ucet.prihlasit('SESTRA2', 'test')).rejects.toMatchObject({ status: 200 });
    await expect(api.ucet.prihlasit('SESTRA1', 'test')).rejects.toMatchObject({ status: 200 });
    await expect(api.ucet.odemknout({ pin: '1234' })).rejects.toMatchObject({ status: 200 });
    await expect(api.ucet.nastavitPin(null, 'test')).rejects.toMatchObject({ status: 200 });
    await expect(api.ucet.zmenitHeslo('stare', 'nove')).rejects.toMatchObject({ status: 200 });
    await expect(api.ucet.prihlasit('  sestra1  ', 'test')).resolves.toEqual(platny);
  });

  it.each(['aktivita', 'odhlasit'] as const)('přijme jako potvrzení %s pouze 204', async (akce) => {
    const sit = vi.fn().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', sit);
    await expect(api.ucet[akce]()).rejects.toMatchObject({ status: 200 });
    await expect(api.ucet[akce]()).resolves.toBeUndefined();
  });

  it('přijímá úplné stavy pro přihlášení, první spuštění i zamčenou obrazovku', async () => {
    for (const data of [
      { prvniSpusteni: false, uzivatel: null, zamceno: false },
      { prvniSpusteni: true, uzivatel: null, zamceno: false },
      { ...platny, zamceno: true },
    ]) {
      vi.stubGlobal('fetch', async () => Response.json(data));
      await expect(api.ucet.stav()).resolves.toEqual(data);
    }
  });

  it('nepřijme neúplnou odpověď, rozporný stav účtu ani prázdnou odpověď', async () => {
    for (const data of [
      null, {}, { prvniSpusteni: true }, { ...platny, revize_pohledu: undefined }, { ...platny, revize_pohledu: 'cizí' },
      { ...platny, uzivatel: null }, { ...platny, zamceno: undefined }, { ...platny, prvniSpusteni: true },
      { ...platny, uzivatel: { ...sestra, aktivni: false } }, { ...platny, uzivatel: { ...sestra, oddeleni: 'Odběry' } },
      { ...platny, uzivatel: null, zamceno: true }, { ...platny, uzivatel: { ...sestra, role: 'neznama' } },
    ]) {
      vi.stubGlobal('fetch', async () => Response.json(data));
      await expect(api.ucet.stav()).rejects.toThrow(/^Odpověď HUGO Centra/);
    }
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    await expect(api.ucet.stav()).rejects.toThrow(/^Odpověď HUGO Centra/);
  });

  it('nepovažuje odemčenou odpověď za potvrzení zámku a zápis automaticky neopakuje', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(Response.json(platny));
    vi.stubGlobal('fetch', fetch);
    await expect(api.ucet.zamknout()).rejects.toThrow(/^Odpověď HUGO Centra/);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/ucet/zamknout', expect.objectContaining({ method: 'POST' }));
  });
});

describe('česká odezva pro Centrum a mobil', () => {
  const revize = '3b'.repeat(32);
  it('při vrácení pošle původní návštěvu, i když původně žádná nebyla', async () => {
    nastavitPohled('00000000-0000-4000-8000-000000000001');
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true, zprava: '', odlozeno: false }));
    vi.stubGlobal('fetch', fetch);
    const nova = '8d'.repeat(32);
    await api.vratit('bruno', 'navsteva-1', revize);
    await api.vratit('bruno', null, nova);
    await api.noveDite('bruno', 'navsteva-1', revize);
    expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body)))).toEqual([
      { navsteva: 'navsteva-1', revize_vraceni: revize },
      { navsteva: null, revize_vraceni: nova },
      { navsteva: 'navsteva-1', revize_vraceni: revize },
    ]);
  });

  it('nabídne krok při výpadku sítě pro čtení, zápis i soubor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
    for (const volat of [api.stav, () => api.noveDite('bruno', null, revize), () => api.firmwareNahrat(new File(['test'], 'hugo.bin'))]) {
      await expect(volat()).rejects.toMatchObject({ status: 0, message: 'HUGO Centrum neodpovídá. Zkontrolujte připojení a zkuste to znovu.' });
    }
  });

  it.each(['', '<h1>Gateway error</h1>', 'null', '{"message":"Bad request"}', '{"chyba":42}', '{"chyba":" "}', '{"chyba":"Bad Gateway"}'])(
    'nedá personálu chybu prostředníka %s', async (telo) => {
      vi.stubGlobal('fetch', async () => new Response(telo, { status: 502, statusText: 'Bad Gateway' }));
      await expect(api.stav()).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/^Požadavek se nepodařilo/) });
    },
  );

  it('zachová chyby formuláře a ohlásí zámek i při nečitelném těle', async () => {
    const data = { chyba: 'Zkontrolujte hodnoty.', pole: { jmeno: 'Doplňte jméno.' } };
    const zmena = vi.fn();
    const odhlasit = odebiratZmenyRelace(zmena);
    try {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(Response.json(data, { status: 400 }))
        .mockResolvedValueOnce(new Response('', { status: 423 }))
        .mockResolvedValueOnce(new Response('<html>')));
      await expect(api.noveDite('bruno', null, revize)).rejects.toMatchObject({ status: 400, message: data.chyba, data });
      await expect(api.stav()).rejects.toMatchObject({ status: 423, message: 'Obrazovka je zamčená.' });
      expect(zmena).toHaveBeenCalledWith(423);
      await expect(api.stav()).rejects.toMatchObject({ message: expect.stringMatching(/^Odpověď HUGO Centra/) });
    } finally { odhlasit(); }
  });
});

describe('potvrzení upozornění', () => {
  const revize = 'a'.repeat(64);
  const pohled = '00000000-0000-4000-8000-000000000001';
  const cas = '2026-03-03T08:30:00Z';
  const u = {
    id: 'a', zarizeni: 'bruno', nazev_zarizeni: 'Bruno', umisteni: 'Pokoj 1', cas,
    uroven: 'nalehave', popis: '', citace: '', zdroj: 'medvidek', volat: true, eskalovano: false, ponechat: false,
  };
  const prijato = { ...u, stav: 'jde', jde_kdo: 'Eva', jde_cas: cas };
  const vyreseno = { ...prijato, stav: 'vyreseno', vyreseno_kdo: 'Eva', vyreseno_cas: cas, poznamka: 'Hotovo' };

  it('přijme odpovídající změnu se jménem a časem ze serveru', async () => {
    nastavitPohled(pohled);
    const sit = vi.fn().mockResolvedValueOnce(Response.json(prijato))
      .mockResolvedValueOnce(Response.json(vyreseno))
      .mockResolvedValueOnce(Response.json({ ...vyreseno, ponechat: true }));
    vi.stubGlobal('fetch', sit);
    await expect(api.jduTam('a')).resolves.toEqual(prijato);
    await expect(api.vyreseno('a', '  Hotovo  ', revize)).resolves.toEqual(vyreseno);
    await expect(api.ponechat('a', true)).resolves.toEqual({ ...vyreseno, ponechat: true });
    expect(sit.mock.calls.map(([url, o]) => [url, o.method, o.body])).toEqual([
      ['/api/upozorneni/a/jdu', 'POST', undefined],
      ['/api/upozorneni/a/vyreseno', 'POST', JSON.stringify({ revize, poznamka: 'Hotovo' })],
      ['/api/upozorneni/a/ponechat', 'POST', '{"ponechat":true}'],
    ]);
    expect(sit.mock.calls[1][1].headers.get('X-Hugo-Pohled')).toBe(pohled);
  });

  it('neodešle poznámku bez původní revize a přihlášení ani po překročení limitu', async () => {
    const sit = vi.fn();
    vi.stubGlobal('fetch', sit);
    await expect(api.vyreseno('a', 'Hotovo', revize)).rejects.toMatchObject({ status: 401 });
    nastavitPohled(pohled);
    for (const spatna of [undefined, '', 'b'.repeat(63), 'x'.repeat(64)]) {
      await expect(api.vyreseno('a', 'Hotovo', spatna)).rejects.toMatchObject({ status: 409, message: ZMENA_UPOZORNENI });
    }
    await expect(api.vyreseno('a', 'ř'.repeat(301), revize)).rejects.toMatchObject({ status: 400 });
    expect(sit).not.toHaveBeenCalled();
  });

  it('prázdnou poznámku neodesílá a nepřijme cizí poznámku ani nepotvrzený zápis', async () => {
    nastavitPohled(pohled);
    const bez = { ...vyreseno, poznamka: undefined };
    const sit = vi.fn().mockResolvedValueOnce(Response.json(vyreseno))
      .mockResolvedValueOnce(Response.json(bez, { status: 202 }))
      .mockResolvedValueOnce(Response.json(bez));
    vi.stubGlobal('fetch', sit);
    for (let n = 0; n < 2; n++) await expect(api.vyreseno('a', '   ', revize)).rejects.toThrow(/^Centrum nepotvrdilo změnu/);
    await expect(api.vyreseno('a', undefined, revize)).resolves.toMatchObject({ stav: 'vyreseno' });
    expect(sit.mock.calls.map(([, o]) => JSON.parse(o.body))).toEqual([{ revize }, { revize }, { revize }]);
  });

  it('potvrdí jen čitelný seznam s jednoznačnými řádky a nezveřejní obsah chyby', async () => {
    nastavitPohled(pohled);
    const zive = { ...prijato, revize_vyreseni: revize };
    const sit = vi.fn().mockResolvedValueOnce(Response.json([zive]))
      .mockResolvedValueOnce(Response.json({ chyba: 'Soukromá poznámka' }, { status: 500 }));
    vi.stubGlobal('fetch', sit);
    await expect(api.upozorneni()).resolves.toEqual([zive]);
    await expect(api.upozorneni()).rejects.toMatchObject({ message: expect.stringMatching(/^Seznam upozornění/) });
    for (const data of [null, {}, [prijato, zive], [{ ...zive, id: ' ' }], [{ ...zive, revize_vyreseni: 'vadná' }]]) {
      sit.mockResolvedValueOnce(Response.json(data));
      await expect(api.upozorneni()).rejects.toThrow(/^Seznam upozornění/);
    }
  });

  it('u změny a čekajícího přivolání předá jen českou výzvu bez cizích údajů', async () => {
    nastavitPohled(pohled);
    for (const chyba of [ZMENA_UPOZORNENI, NEPREVZATE_PRIVOLANI]) {
      const sit = vi.fn().mockResolvedValueOnce(Response.json({ chyba, citace: 'Tajná věta' }, { status: 409 }));
      vi.stubGlobal('fetch', sit);
      const e = await api.vyreseno('a', 'Hotovo', revize).catch((e) => e);
      expect(e.data).toEqual({ chyba });
      expect(sit).toHaveBeenCalledOnce();
    }
  });

  it('bez stejného ID, podpisu, času a výsledku nehlásí úspěch', async () => {
    nastavitPohled(pohled);
    for (const data of [null, {}, { ...prijato, id: 'b' }, vyreseno, { ...prijato, jde_kdo: ' ' }, { ...prijato, jde_cas: 'x' }]) {
      vi.stubGlobal('fetch', async () => Response.json(data));
      await expect(api.jduTam('a')).rejects.toThrow(/^Centrum nepotvrdilo převzetí/);
    }
    for (const data of [prijato, { ...vyreseno, vyreseno_kdo: undefined }, { ...vyreseno, poznamka: 'Jiná' }]) {
      vi.stubGlobal('fetch', async () => Response.json(data));
      await expect(api.vyreseno('a', 'Hotovo', revize)).rejects.toThrow(/^Centrum nepotvrdilo změnu/);
    }
    vi.stubGlobal('fetch', async () => Response.json(vyreseno));
    await expect(api.ponechat('a', true)).rejects.toThrow(/Ponechat pro hlášení/);
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    await expect(api.jduTam('a')).rejects.toThrow(/^Centrum nepotvrdilo převzetí/);
  });

  it.each(['hlavičky', 'tělo'])('neopakujeme zápis po neúplné odpovědi (%s)', async (kde) => {
    vi.useFakeTimers();
    const ceka = new Promise<never>(() => {});
    const sit = vi.fn().mockResolvedValue(kde === 'hlavičky' ? ceka : { status: 200, ok: true, json: () => ceka });
    vi.stubGlobal('fetch', sit);
    const vysledek = expect(api.jduTam('a')).rejects.toMatchObject({
      status: 408, message: expect.stringContaining('Ověřte s ostatními na oddělení'),
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await vysledek;
    expect(sit.mock.calls[0][1].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sit).toHaveBeenCalledOnce();
  });

  it('vysvětlí souběžné potvrzení a nezobrazí cizí údaje z chybové odpovědi', async () => {
    for (const chyba of ['Upozornění už bylo převzato.', 'Upozornění už bylo vyřešeno.']) {
      vi.stubGlobal('fetch', async () => Response.json({ chyba, poznamka: 'soukromá' }, { status: 409 }));
      await expect(api.jduTam('a')).rejects.toMatchObject({ status: 409, message: chyba });
    }
    for (const status of [409, 502]) {
      vi.stubGlobal('fetch', async () => Response.json({ chyba: 'soukromá' }, { status }));
      await expect(api.jduTam('a')).rejects.toThrow(/^Centrum nepotvrdilo převzetí/);
    }
  });
});

describe('odebrání údaje z aktuální paměti v Centru', () => {
  const pohled = '00000000-0000-4000-8000-000000000001';
  const navsteva = '00000000-0000-4000-8000-000000000002';
  const revize = 'b7'.repeat(32);

  it('odešle jen vybranou návštěvu a verzi, ani jeden údaj se nevrací do žádosti', async () => {
    const sit = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
    vi.stubGlobal('fetch', sit);
    await expect(api.smazatPamet('bruno', navsteva, revize, 0)).rejects.toMatchObject({ status: 401 });
    nastavitPohled(pohled);
    await expect(api.smazatPamet('bruno', navsteva, '', 0)).rejects.toMatchObject({ status: 409 });
    await expect(api.smazatPamet('bruno', navsteva, revize, -1)).rejects.toMatchObject({ status: 409 });
    expect(sit).not.toHaveBeenCalled();
    await api.smazatPamet('bruno', navsteva, revize, 0);
    await api.smazatPamet('bruno', null, revize);
    expect(sit.mock.calls.map(([url]) => url)).toEqual(['/api/zarizeni/bruno/pamet/0', '/api/zarizeni/bruno/pamet']);
    for (const [i, [, init]] of sit.mock.calls.entries()) {
      expect(init.method).toBe('DELETE');
      expect(new Headers(init.headers).get('X-Hugo-Pohled')).toBe(pohled);
      expect(JSON.parse(init.body)).toEqual({ navsteva: i === 0 ? navsteva : null, revize_pameti: revize });
    }
  });

  it('nepovažuje přijetí ani prázdnou či poškozenou odpověď za důkaz smazání', async () => {
    nastavitPohled(pohled);
    const odpovedi = [
      new Response(null, { status: 204 }), Response.json({ ok: true }, { status: 202 }),
      Response.json({ ok: true, pamet: ['Soukromý údaj'] }), Response.json({ ok: 'true' }),
      Response.json({ ok: false }), Response.json({ chyba: 'Soukromý údaj' }, { status: 500 }),
    ];
    const sit = vi.fn();
    vi.stubGlobal('fetch', sit);
    for (const odpoved of odpovedi) {
      sit.mockResolvedValueOnce(odpoved);
      await expect(api.smazatPamet('bruno', navsteva, revize)).rejects.toThrow(/^Centrum nepotvrdilo smazání\./);
    }
    expect(sit).toHaveBeenCalledTimes(odpovedi.length);
  });

  it('rozliší změnu seznamu od výpadku při čtení odpovědi a neopakuje mazání', async () => {
    vi.useFakeTimers();
    nastavitPohled(pohled);
    const chyba = 'Paměť se mezitím změnila. Zkontrolujte aktuální seznam.';
    const sit = vi.fn().mockResolvedValueOnce(Response.json({ chyba }, { status: 409 }))
      .mockResolvedValueOnce({ status: 200, ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', sit);
    await expect(api.smazatPamet('bruno', navsteva, revize)).rejects.toMatchObject({ status: 409, message: chyba });
    const vysledek = expect(api.smazatPamet('bruno', navsteva, revize, 0)).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(10_000);
    await vysledek;
    expect(sit.mock.calls[1][1].signal.aborted).toBe(true);
    expect(sit).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
