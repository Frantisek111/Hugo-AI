import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, odebiratZmenyRelace } from './api';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('obnovení účtu na sdíleném zařízení', () => {
  const sestra = {
    id: 's1', osobni_cislo: 'SESTRA1', role: 'sestra', jmeno: 'Eva', oddeleni: ['Odběry'],
    aktivni: true, ma_pin: true, musi_zmenit_heslo: false, vytvoreno: '2025-01-01', posledni_prihlaseni: null,
  };
  const platny = { prvniSpusteni: false, uzivatel: sestra, zamceno: false };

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
      null, {}, { prvniSpusteni: true }, { ...platny, zamceno: undefined }, { ...platny, prvniSpusteni: true },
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
