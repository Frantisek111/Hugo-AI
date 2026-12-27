import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, odebiratZmenyRelace } from './api';
import { nastavitPohled } from './ucty/pohled';

afterEach(() => {
  nastavitPohled(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('obnovení účtu na sdíleném zařízení', () => {
  const sestra = {
    id: 's1', osobni_cislo: 'SESTRA1', role: 'sestra', jmeno: 'Eva', oddeleni: ['Odběry'],
    aktivni: true, ma_pin: true, musi_zmenit_heslo: false, vytvoreno: '2025-01-01', posledni_prihlaseni: null,
  };
  const platny = { prvniSpusteni: false, uzivatel: sestra, zamceno: false, revize_pohledu: '00000000-0000-4000-8000-000000000001' };

  it('přenáší označení otevřené stránky jen v hlavičce chráněných dotazů', async () => {
    const revize = '00000000-0000-4000-8000-000000000001';
    nastavitPohled(revize);
    const sit = vi.fn().mockImplementation(async () => Response.json(platny));
    vi.stubGlobal('fetch', sit);
    await api.ucet.stav();
    await api.ucet.prihlasit('test', 'test');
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
  it('při vrácení pošle původní návštěvu, i když původně žádná nebyla', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    await api.vratit('bruno', 'navsteva-1');
    await api.vratit('bruno', null);
    expect(fetch.mock.calls.map(([, options]) => options.body)).toEqual([
      '{"navsteva":"navsteva-1"}', '{"navsteva":null}',
    ]);
  });

  it('nabídne krok při výpadku sítě pro čtení, zápis i soubor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
    for (const volat of [api.stav, () => api.noveDite('bruno', null), () => api.firmwareNahrat(new File(['test'], 'hugo.bin'))]) {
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
      await expect(api.noveDite('bruno', null)).rejects.toMatchObject({ status: 400, message: data.chyba, data });
      await expect(api.stav()).rejects.toMatchObject({ status: 423, message: 'Obrazovka je zamčená.' });
      expect(zmena).toHaveBeenCalledWith(423);
      await expect(api.stav()).rejects.toMatchObject({ message: expect.stringMatching(/^Odpověď HUGO Centra/) });
    } finally { odhlasit(); }
  });
});

describe('potvrzení upozornění', () => {
  const cas = '2026-03-03T08:30:00Z';
  const u = {
    id: 'a', zarizeni: 'bruno', nazev_zarizeni: 'Bruno', umisteni: 'Pokoj 1', cas,
    uroven: 'nalehave', popis: '', citace: '', zdroj: 'medvidek', volat: true, eskalovano: false, ponechat: false,
  };
  const prijato = { ...u, stav: 'jde', jde_kdo: 'Eva', jde_cas: cas };
  const vyreseno = { ...prijato, stav: 'vyreseno', vyreseno_kdo: 'Eva', vyreseno_cas: cas, poznamka: 'Hotovo' };

  it('přijme odpovídající změnu se jménem a časem ze serveru', async () => {
    const sit = vi.fn().mockResolvedValueOnce(Response.json(prijato))
      .mockResolvedValueOnce(Response.json(vyreseno))
      .mockResolvedValueOnce(Response.json({ ...vyreseno, ponechat: true }));
    vi.stubGlobal('fetch', sit);
    await expect(api.jduTam('a')).resolves.toEqual(prijato);
    await expect(api.vyreseno('a', '  Hotovo  ')).resolves.toEqual(vyreseno);
    await expect(api.ponechat('a', true)).resolves.toEqual({ ...vyreseno, ponechat: true });
    expect(sit.mock.calls.map(([url, o]) => [url, o.method, o.body])).toEqual([
      ['/api/upozorneni/a/jdu', 'POST', undefined],
      ['/api/upozorneni/a/vyreseno', 'POST', '{"poznamka":"Hotovo"}'],
      ['/api/upozorneni/a/ponechat', 'POST', '{"ponechat":true}'],
    ]);
  });

  it('bez stejného ID, podpisu, času a výsledku nehlásí úspěch', async () => {
    for (const data of [null, {}, { ...prijato, id: 'b' }, vyreseno, { ...prijato, jde_kdo: ' ' }, { ...prijato, jde_cas: 'x' }]) {
      vi.stubGlobal('fetch', async () => Response.json(data));
      await expect(api.jduTam('a')).rejects.toThrow(/^Centrum nepotvrdilo převzetí/);
    }
    for (const data of [prijato, { ...vyreseno, vyreseno_kdo: undefined }, { ...vyreseno, poznamka: 'Jiná' }]) {
      vi.stubGlobal('fetch', async () => Response.json(data));
      await expect(api.vyreseno('a', 'Hotovo')).rejects.toThrow(/^Centrum nepotvrdilo změnu/);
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
