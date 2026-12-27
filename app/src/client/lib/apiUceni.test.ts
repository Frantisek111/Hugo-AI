import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lekce, StavUceni } from '@shared/uceni';
import { nastavitPohled } from '../ucty/pohled';
import { apiUceni } from './apiUceni';

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const pohled = uuid(99);
const lekce: Lekce = {
  id: '0123456789ab', druh: 'fungovalo', skupina: 'odber', text: 'počítání nahlas',
  pocet_rozhovoru: 2, efekt: { s: 1, bez: null }, zapnuto: true,
};
const navrh = '- Při odběru nabídni dítěti společné počítání nahlas.';
const vychozi: StavUceni = {
  demo: false, vynechano: false, hodnoceni: { celkem: 2, dulezite: 0, posledni: '2026-04-04T08:30:00Z' },
  lekce: [lekce], navrh, revize: uuid(1), schvaleno: null, historie: [],
};
const prvni = { cislo: 1, kdo: 'Správce', cas: '2026-04-04T08:31:00Z' };
const druha = { ...prvni, cislo: 2, cas: '2026-04-04T08:32:00Z', odvolano: true as const };
const schvaleno = { ...prvni, text: navrh };
const platny = { ...vychozi, revize: uuid(2), schvaleno, historie: [prvni] };
const vypnuto = { ...platny, revize: uuid(3), lekce: [{ ...lekce, zapnuto: false }], navrh: '' };
const odvolano = { ...vypnuto, revize: uuid(4), schvaleno: null, historie: [druha, prvni] };

function odpovedi(...data: unknown[]) {
  const sit = vi.fn();
  for (const d of data) sit.mockResolvedValueOnce(d instanceof Response ? d : Response.json(d));
  vi.stubGlobal('fetch', sit);
  return sit;
}

beforeEach(() => nastavitPohled(pohled));
afterEach(() => {
  nastavitPohled(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Rady pro medvídky', () => {
  it('přepínač zachová schválení až do výslovného odvolání, každý krok používá novou revizi', async () => {
    const sit = odpovedi(vychozi, platny, vypnuto, odvolano, schvaleno, { ...druha, text: '' });
    const stav = await apiUceni.stav();
    const schvaleny = await apiUceni.schvalit(stav);
    expect(schvaleny).toEqual(platny);
    const navrhBezRad = await apiUceni.upravitLekci(schvaleny, lekce.id, false);
    expect(navrhBezRad).toEqual(vypnuto);
    const konec = await apiUceni.schvalit(navrhBezRad);
    expect(konec).toEqual(odvolano);
    expect(await apiUceni.verze(konec, 1)).toEqual(schvaleno);
    expect(await apiUceni.verze(konec, 2)).toEqual({ ...druha, text: '' });
    expect(sit.mock.calls.map(([url, o]) => [url, o.method, o.body && JSON.parse(o.body)])).toEqual([
      ['/api/uceni', 'GET', undefined],
      ['/api/uceni/schvalit', 'POST', { text: navrh, revize: uuid(1) }],
      ['/api/uceni/lekce/' + lekce.id, 'PUT', { zapnuto: false, revize: uuid(2) }],
      ['/api/uceni/schvalit', 'POST', { text: '', revize: uuid(3) }],
      ['/api/uceni/verze/1', 'GET', undefined],
      ['/api/uceni/verze/2', 'GET', undefined],
    ]);
    for (const [, o] of sit.mock.calls) {
      expect(new Headers(o.headers).get('X-Hugo-Pohled')).toBe(pohled);
      expect(o).toMatchObject({ cache: 'no-store', mode: 'same-origin', redirect: 'error' });
    }
  });

  it('neukáže soukromý text, cizí postup, poškozený výběr ani rozpornou historii', async () => {
    for (const data of [
      {}, null, { navrh: 'Soukromá věta' }, { revize: '' }, { lekce: [lekce, lekce] },
      { lekce: [{ ...lekce, pocet_rozhovoru: 3 }] }, { lekce: [{ ...lekce, efekt: { s: -6, bez: 1 } }] },
      { lekce: [{ ...lekce, text: 'Soukromá věta' }] },
      { lekce: [{ ...lekce, zapnuto: false, text: 'upozornit předem na studený gel' }], navrh: '' },
      { historie: [prvni] }, { schvaleno }, { historie: [{ ...druha, cislo: 1 }] },
      { historie: [prvni], schvaleno: { ...schvaleno, kdo: 'Jiný' } },
      { historie: [prvni], schvaleno: { ...schvaleno, text: 'Soukromá věta' } },
      { historie: [prvni, prvni], schvaleno }, { historie: [druha, prvni], schvaleno },
    ]) {
      odpovedi(data === null || !Object.keys(data).length ? data : { ...vychozi, ...data });
      await expect(apiUceni.stav()).rejects.toThrow(/^Obsah návrhu nelze ověřit/);
    }
  });

  it('nepřijme cizí nebo dodatečně upravené znění uložené verze', async () => {
    const sit = odpovedi(platny, { ...schvaleno, cas: druha.cas }, { ...schvaleno, text: 'Změna' }, { ...druha, text: '' });
    const stav = await apiUceni.stav();
    await expect(apiUceni.verze(stav, 9)).rejects.toMatchObject({ status: 409 });
    for (let i = 0; i < 3; i++) await expect(apiUceni.verze(stav, 1)).rejects.toThrow(/^Verzi nelze ověřit/);
    expect(sit).toHaveBeenCalledTimes(4);
  });

  it('neoznačí prázdnou či jinou odpověď za schválení ani odvolání a neopakuje zápis', async () => {
    for (const [stav, data] of [
      [vychozi, {}], [vychozi, new Response(null, { status: 204 })],
      [vychozi, Response.json(platny, { status: 202 })], [vychozi, vypnuto],
      [vychozi, { ...platny, revize: vychozi.revize }], [vychozi, { ...platny, hodnoceni: { ...platny.hodnoceni, celkem: 4 } }],
      [vypnuto, {}], [vypnuto, { ...vypnuto, revize: uuid(4) }], [vypnuto, { ...odvolano, historie: [] }],
      [vypnuto, { ...odvolano, historie: [druha, { ...prvni, kdo: 'Někdo jiný' }] }],
    ]) {
      const sit = odpovedi(stav, data);
      const nacteno = await apiUceni.stav();
      const pokus = apiUceni.schvalit(nacteno);
      await expect(apiUceni.schvalit(nacteno)).rejects.toMatchObject({ status: 409 });
      await expect(pokus).rejects.toThrow(/^Centrum nepotvrdilo změnu/);
      await expect(apiUceni.schvalit(nacteno)).rejects.toMatchObject({ status: 409 });
      expect(sit).toHaveBeenCalledTimes(2);
    }
  });

  it('nepřijme nesprávný přepínač ani změnu už schválených rad', async () => {
    for (const data of [{ ...platny, revize: uuid(3) }, odvolano, { ...vypnuto, historie: [], schvaleno: null }]) {
      const sit = odpovedi(platny, data);
      const stav = await apiUceni.stav();
      await expect(apiUceni.upravitLekci(stav, 'fedcba987654', false)).rejects.toMatchObject({ status: 409 });
      await expect(apiUceni.upravitLekci(stav, lekce.id, false)).rejects.toThrow(/^Centrum nepotvrdilo/);
      expect(sit).toHaveBeenCalledTimes(2);
    }
  });

  it('zastaví potvrzení po změně účtu nebo lokální změně textu před odesláním', async () => {
    const sit = odpovedi(vychozi);
    const stav = await apiUceni.stav();
    await expect(apiUceni.schvalit({ ...stav })).rejects.toMatchObject({ status: 409 });
    stav.navrh = 'Změna mimo zobrazený návrh';
    await expect(apiUceni.schvalit(stav)).rejects.toMatchObject({ status: 409 });
    stav.navrh = navrh;
    nastavitPohled(uuid(100));
    await expect(apiUceni.schvalit(stav)).rejects.toThrow(/^Přihlášení se změnilo/);
    await expect(apiUceni.upravitLekci(stav, lekce.id, false)).rejects.toThrow(/^Přihlášení se změnilo/);
    nastavitPohled(undefined);
    await expect(apiUceni.stav()).rejects.toMatchObject({ status: 409 });
    expect(sit).toHaveBeenCalledTimes(1);
  });

  it('nepřevezme odpověď po změně přihlášení a nerozšíří chybový text prostředníka', async () => {
    const sit = odpovedi(vychozi, platny, vychozi, Response.json({ chyba: 'Internal details' }, { status: 409 }));
    const prvni = await apiUceni.stav();
    const zmena = apiUceni.schvalit(prvni);
    nastavitPohled(uuid(100));
    await expect(zmena).rejects.toMatchObject({ status: 409 });
    const novy = await apiUceni.stav();
    await expect(apiUceni.schvalit(novy)).rejects.toThrow(/^Návrh se mezitím změnil/);
    expect(sit).toHaveBeenCalledTimes(4);
  });

  it('ukončí i čekání na tělo odpovědi a nikdy nespustí náhradní zápis', async () => {
    const pomala = () => {
      const odpoved = Response.json({});
      vi.spyOn(odpoved, 'json').mockImplementation(() => new Promise<never>(() => {}));
      return odpoved;
    };
    vi.useFakeTimers();
    const sit = odpovedi(pomala(), vychozi, pomala());
    const cteni = expect(apiUceni.stav()).rejects.toThrow(/^Lekce se nepodařilo načíst/);
    await vi.advanceTimersByTimeAsync(10_000);
    await cteni;
    const stav = await apiUceni.stav();
    const potvrzeni = expect(apiUceni.schvalit(stav)).rejects.toThrow(/^Centrum nepotvrdilo/);
    await vi.advanceTimersByTimeAsync(12_000);
    await potvrzeni;
    expect(sit.mock.calls.map(([, o]) => o.signal.aborted)).toEqual([true, false, true]);
  });

  it('zastaví zrušené čtení a ověří i odpověď ukázky', async () => {
    const sit = odpovedi({}, { pridano: 12 });
    const rizeni = new AbortController();
    rizeni.abort();
    await expect(apiUceni.stav(rizeni.signal)).rejects.toMatchObject({ status: 0 });
    await expect(apiUceni.demo()).rejects.toThrow(/^Centrum nepotvrdilo přidání/);
    await expect(apiUceni.demo()).resolves.toEqual({ pridano: 12 });
    expect(sit).toHaveBeenCalledTimes(2);
  });
});
