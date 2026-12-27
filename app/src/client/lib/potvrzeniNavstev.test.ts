import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { nastavitPohled } from '../ucty/pohled';
import { adresaProRodice } from './kodRodice';

const pohled = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
const revize = '00000000-0000-4000-8000-000000000003';
const jina = '00000000-0000-4000-8000-000000000004';
const nova = {
  jmeno: 'Týna', vek: '7', oddeleni: 'Odběry', vysetreni: '', cas: '2031-02-01T14:00:00.000Z',
  fhir_patient: 'test-42', fhir_vyber: jina,
} as const;
const prijata = {
  id, stav: 'ceka', oddeleni: nova.oddeleni, dite_jmeno: nova.jmeno, dite_vek: nova.vek, vysetreni: '', jazyk: 'cs',
  zarizeni: '', nazev_zarizeni: '', umisteni: '', zacatek: '2031-01-31T09:00:00.000Z', konec: null, planovano: nova.cas,
  faze_aktualni: null, casova_osa: [], priprava: [], plan: null, strach: { pred: null, po: null, behem: [] },
  souhrn: null, anonymizovano: false, fhir_patient: nova.fhir_patient,
};
const uzavrena = { ...prijata, stav: 'uzavreno', konec: '2031-02-01T14:20:00.000Z' };
const kod = 'ABC234';
const qr = { kod, url: 'https://rodice.example' };
const pozvanka = { navsteva: id, revize, kod, qr, vyprsi: new Date(Date.now() + 86_400_000).toISOString() };

function jednou(odpoved: Response) {
  const sit = vi.fn().mockResolvedValueOnce(odpoved);
  vi.stubGlobal('fetch', sit);
  return sit;
}

beforeEach(() => nastavitPohled(pohled));
afterEach(() => {
  nastavitPohled(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('čekající návštěva', () => {
  it('odešle pouze v aktuálním pohledu a ponechá volbu bez vyšetření', async () => {
    const sit = jednou(Response.json(prijata));
    nastavitPohled(undefined);
    await expect(api.navstevy.nova(nova)).rejects.toMatchObject({ status: 401 });
    expect(sit).not.toHaveBeenCalled();
    nastavitPohled(pohled);
    await expect(api.navstevy.nova(nova)).resolves.toEqual(prijata);
    const [url, volby] = sit.mock.calls[0];
    expect(url).toBe('/api/navstevy');
    expect(volby.headers.get('X-Hugo-Pohled')).toBe(pohled);
    expect(JSON.parse(volby.body)).toEqual(nova);
    expect(volby.redirect).toBe('error');
  });

  it('přijme i ručně zapsané dítě bez termínu a bez nemocničního čísla', async () => {
    jednou(Response.json({ ...prijata, planovano: null, fhir_patient: undefined, vysetreni: 'odber' }));
    await expect(api.navstevy.nova({ jmeno: 'Týna', vek: '7', oddeleni: 'Odběry', vysetreni: 'odber' }))
      .resolves.toMatchObject({ id, vysetreni: 'odber', planovano: null });
  });

  it('nepotvrdí jiné dítě, čas, oddělení, vyšetření ani neúplný zápis a nedělá druhý pokus', async () => {
    for (const odpoved of [
      ...[{ id: 'chyba' }, { dite_jmeno: 'Jana' }, { dite_vek: '8' }, { oddeleni: 'Jiné' }, { fhir_patient: 'test-41' },
        { vysetreni: 'odber' }, { planovano: null }, { stav: 'probiha' }, { zarizeni: 'bruno' }, { fhir_vyber: jina },
        { priprava: [{}] }, { rodic: { revize } }, { anonymizovano: true }].map((zmena) => Response.json({ ...prijata, ...zmena })),
      new Response(null, { status: 204 }), Response.json(prijata, { status: 202 }), new Response('{'),
      Response.json({ chyba: 'Nezobrazovat' }, { status: 500 }), new Response(null, { status: 408 }),
    ]) {
      const sit = jednou(odpoved);
      await expect(api.navstevy.nova(nova)).rejects.toMatchObject({
        status: 0, message: expect.stringMatching(/^Centrum nepotvrdilo založení návštěvy/),
      });
      expect(sit).toHaveBeenCalledTimes(1);
    }
  });

  it('při odmítnutí zachová chyby formuláře a konflikt pozvánky', async () => {
    const chyba = { chyba: 'Zkontrolujte údaje.', pole: { vek: 'Zadejte věk.' } };
    jednou(Response.json(chyba, { status: 400 }));
    await expect(api.navstevy.nova(nova)).rejects.toMatchObject({ status: 400, data: chyba });
    jednou(Response.json({ chyba: 'Přístup se změnil.' }, { status: 409 }));
    await expect(api.navstevy.uzavrit(id, revize)).rejects.toMatchObject({ status: 409, message: 'Přístup se změnil.' });
  });

  it('ověří přípravu, stav pozvánky a jedinečnost návštěvy při obnově čekárny', async () => {
    const n = {
      ...prijata, vysetreni: 'odber',
      plan: { text: 'Táta mě drží za ruku.', zdroj: 'domov', cas: prijata.zacatek },
      priprava: [{ krok: 'vpich', jak: 'vysvetleno', cas: prijata.zacatek }],
      rodic: { revize, pozvan: true, pripojen: true, vyprsi: pozvanka.vyprsi },
    };
    jednou(Response.json([n, { ...uzavrena, id: jina }]));
    await expect(api.navstevy.seznam('ceka')).resolves.toEqual([n]);
    for (const seznam of [null, {}, [n, { ...n, dite_jmeno: 'Dana' }], [n, null], [{ ...n, vysetreni: 'ekg' }],
      [{ ...n, rodic: { ...n.rodic, kod } }], [{ ...n, plan: { text: [] } }], [{ ...n, zarizeni: 'bruno' }]]) {
      jednou(Response.json(seznam));
      await expect(api.navstevy.seznam('ceka')).rejects.toMatchObject({ status: 200, message: expect.stringContaining('ověřit') });
    }
  });

  it('uzavření je vázané na návštěvu bez medvídka a původní revizi', async () => {
    const sit = jednou(Response.json(uzavrena));
    await expect(api.navstevy.uzavrit(id, revize)).resolves.toBe(true);
    expect(JSON.parse(sit.mock.calls[0][1].body)).toEqual({ revize });
    for (const zmena of [{ id: jina }, { stav: 'ceka' }, { konec: null }, { zarizeni: 'bruno' }, { anonymizovano: true }]) {
      jednou(Response.json({ ...uzavrena, ...zmena }));
      await expect(api.navstevy.uzavrit(id, null)).rejects.toMatchObject({ status: 0, message: expect.stringContaining('uzavření') });
    }
  });

  it('zastaví i čtení těla a respektuje zrušení při zamčení', async () => {
    vi.useFakeTimers();
    const sit = vi.fn().mockResolvedValueOnce({ status: 200, ok: true, json: () => new Promise(() => {}) })
      .mockReturnValueOnce(new Promise(() => {}));
    vi.stubGlobal('fetch', sit);
    const zalozeni = expect(api.navstevy.nova(nova)).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(11_999);
    expect(sit.mock.calls[0][1].signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await zalozeni;
    expect(sit.mock.calls[0][1].signal.aborted).toBe(true);
    const dotaz = new AbortController();
    const zruseni = expect(api.navstevy.pozvat(id, null, dotaz.signal)).rejects.toMatchObject({ status: 0 });
    dotaz.abort();
    await zruseni;
    expect(sit.mock.calls[1][1].signal.aborted).toBe(true);
    await expect(api.navstevy.uzavrit(id, null, dotaz.signal)).rejects.toMatchObject({ status: 0 });
    expect(sit).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('ověření přístupu rodiče', () => {
  it('přijme stejný čitelný i strojový kód jen pro vybranou návštěvu', async () => {
    const sit = jednou(Response.json(pozvanka));
    await expect(api.navstevy.pozvat(id, jina)).resolves.toEqual({ revize, kod, qr, vyprsi: pozvanka.vyprsi });
    expect(JSON.parse(sit.mock.calls[0][1].body)).toEqual({ revize: jina });
    for (const zmena of [
      { navsteva: jina }, { navsteva: undefined }, { revize: jina }, { kod: 'XYZ789' }, { vyprsi: new Date(0).toISOString() },
      { qr: { ...qr, typ: 'domov' } }, { qr: { ...qr, url: 'https://rodice.example/?jmeno=Tyna' } },
      { qr: { ...qr, kod: 'ABC000' }, kod: 'ABC000' }, { qr: { ...qr, ucet: id } },
    ]) {
      jednou(Response.json({ ...pozvanka, ...zmena }));
      await expect(api.navstevy.pozvat(id, jina)).rejects.toMatchObject({ status: 0, message: expect.stringContaining('Kód zatím nepředávejte') });
    }
    const chyba = 'Přístup pro rodiče není nastavený. Požádejte správce Centra.';
    jednou(Response.json({ chyba }, { status: 503 }));
    await expect(api.navstevy.pozvat(id, null)).rejects.toMatchObject({ status: 503, message: chyba });
  });

  it('vyžaduje základní zabezpečenou adresu, místní ukázka je oddělená', () => {
    expect(adresaProRodice('https://rodice.example:8443', false)).toBe(true);
    for (const vstup of ['http://127.0.0.1:3001', 'http://[::1]:3001', 'http://192.168.1.1', 'http://centrum.local']) {
      expect(adresaProRodice(vstup, false)).toBe(false);
      expect(adresaProRodice(vstup, true)).toBe(true);
    }
    for (const vstup of ['http://127.ex.cz', 'http://172.32.0.1', 'https://a@b.cz', 'https://b.cz/heslo', 'https://b.cz#tajne',
      'https://b.cz:0', 'https://a..cz', 'https://b.cz/', 'https://b.cz?kod=123', 'file:///test', 'b.cz']) {
      expect(adresaProRodice(vstup, true)).toBe(false);
    }
  });

  it('neoznamuje konec přístupu bez výslovného potvrzení', async () => {
    for (const odpoved of [new Response(null, { status: 204 }), Response.json({ ok: false }),
      Response.json({ ok: true, tajne: 'xxx' }), Response.json({ ok: true }, { status: 202 })]) {
      jednou(odpoved);
      await expect(api.navstevy.zneplatnit(id, revize)).rejects.toMatchObject({ status: 0, message: expect.stringContaining('odebrání přístupu') });
    }
    const sit = jednou(Response.json({ ok: true }));
    await expect(api.navstevy.zneplatnit(id, revize)).resolves.toBe(true);
    expect(sit.mock.calls[0][1].method).toBe('DELETE');
    expect(JSON.parse(sit.mock.calls[0][1].body)).toEqual({ revize });
  });
});
