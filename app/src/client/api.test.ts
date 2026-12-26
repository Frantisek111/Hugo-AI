import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, odebiratZmenyRelace } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('česká odezva pro Centrum a mobil', () => {
  it('při vrácení pošle původní návštěvu, i když původně žádná nebyla', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    await api.vratit('bruno', 'navsteva-1');
    await api.vratit('bruno', null);
    await api.vratit('bruno');
    expect(fetch.mock.calls.map(([, options]) => options.body)).toEqual([
      '{"navsteva":"navsteva-1"}', '{"navsteva":null}', undefined,
    ]);
  });

  it('nabídne krok při výpadku sítě pro čtení, zápis i soubor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
    for (const volat of [api.stav, () => api.noveDite('bruno'), () => api.firmwareNahrat(new File(['test'], 'hugo.bin'))]) {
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
      await expect(api.noveDite('bruno')).rejects.toMatchObject({ status: 400, message: data.chyba, data });
      await expect(api.stav()).rejects.toMatchObject({ status: 423, message: 'Obrazovka je zamčená.' });
      expect(zmena).toHaveBeenCalledWith(423);
      await expect(api.stav()).rejects.toMatchObject({ message: expect.stringMatching(/^Odpověď HUGO Centra/) });
    } finally { odhlasit(); }
  });
});
