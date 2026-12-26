import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { spustitRelayKlient, type RelayHandler } from './relay-klient.js';

afterEach(() => vi.unstubAllEnvs());

async function zprava(socket: WebSocket): Promise<unknown> {
  const [data] = await once(socket, 'message');
  return JSON.parse(data.toString());
}

it('vypíše chybu nastavení česky bez adresy ani klíče', () => {
  const varovani = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const handler = { http: vi.fn(), wsOtevrit: vi.fn() };
  try {
    vi.stubEnv('RELAY_URL', '');
    vi.stubEnv('RELAY_TOKEN', randomUUID());
    spustitRelayKlient(handler)();
    vi.stubEnv('RELAY_URL', `ws://127.0.0.1/tunel?token=${randomUUID()}`);
    spustitRelayKlient(handler)();
    expect(varovani.mock.calls).toEqual([
      ['Rodičovský tunel není zapnutý. Nastavte RELAY_URL i RELAY_TOKEN.'],
      ['Nastavení rodičovského tunelu není platné. Zkontrolujte RELAY_URL a RELAY_TOKEN.'],
    ]);
  } finally {
    varovani.mockRestore();
  }
});

it('předává HTTP i WS handlerům a po výpadku naváže nový tunel', async () => {
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(relay, 'listening');
  const adresa = relay.address();
  if (typeof adresa === 'string' || !adresa) throw new Error('Chybí adresa testovacího relay');
  vi.stubEnv('RELAY_URL', `ws://127.0.0.1:${adresa.port}`);
  const tokenTunelu = randomUUID();
  const tokenRodice = randomUUID();
  vi.stubEnv('RELAY_TOKEN', tokenTunelu);
  const zpravaRodice = vi.fn();
  const odpojRodice = vi.fn();
  const spojeni = vi.fn();
  const http = vi.fn(async () => ({ status: 200, telo: { ok: true } }));
  const pripojeni = once(relay, 'connection');
  const stop = spustitRelayKlient({
    http, spojeni,
    wsOtevrit(id, token, ip, posli, zavri) {
      expect(token).toBe(tokenRodice);
      expect(ip).toBe('192.0.2.10');
      if (id === 'odmitni') zavri();
      else posli({ typ: 'snapshot' });
      return { zprava: zpravaRodice, zavrit: odpojRodice };
    },
  });
  try {
    const [kanal, req] = await pripojeni;
    expect(req.url).toBe('/tunel');
    expect(req.headers['relay-token']).toBe(tokenTunelu);
    const pozadavek = { t: 'http', id: 'a', metoda: 'GET', cesta: '/api/rodic/navsteva', ip: '192.0.2.10' };
    const odpoved = zprava(kanal);
    kanal.send(JSON.stringify(pozadavek));
    expect(await odpoved).toEqual({ t: 'odpoved', id: 'a', status: 200, telo: { ok: true } });
    expect(http).toHaveBeenCalledWith(pozadavek);
    for (const zmena of [
      { cesta: '/api/navstevy' }, { cesta: '/api/rodic/neznama' }, { cesta: '/api/rodic/ja/' },
      { metoda: 'PUT' }, { metoda: 'PUT', cesta: '/api/rodic/medvidek' },
      { metoda: 'POST', cesta: '/api/rodic/medvidek/nastaveni' },
      { metoda: 'PUT', cesta: '/api/rodic/medvidek/nastaveni' },
      { metoda: 'PUT', cesta: '/api/rodic/medvidek/nastaveni', telo: [] },
      { autorizace: 123 }, { telo: 'chybné' },
    ]) {
      const zamitnuto = zprava(kanal);
      kanal.send(JSON.stringify({ ...pozadavek, id: 'x', ...zmena }));
      expect(await zamitnuto).toMatchObject({ t: 'odpoved', id: 'x', status: 400 });
    }
    expect(http).toHaveBeenCalledTimes(1);

    const otevreni = { t: 'ws-otevrit', id: 'b', token: tokenRodice, ip: '192.0.2.10' };
    const snapshot = zprava(kanal);
    kanal.send(JSON.stringify(otevreni));
    expect(await snapshot).toEqual({ t: 'ws-zprava', id: 'b', data: { typ: 'snapshot' } });
    kanal.send(JSON.stringify({ t: 'ws-zprava', id: 'b', data: { typ: 'test' } }));

    const zavreno = zprava(kanal);
    kanal.send(JSON.stringify({ ...otevreni, id: 'odmitni' }));
    expect(await zavreno).toEqual({ t: 'ws-zavrit', id: 'odmitni' });
    expect(zpravaRodice).toHaveBeenCalledWith({ typ: 'test' });
    expect(odpojRodice).toHaveBeenCalledTimes(1);

    const dalsi = once(relay, 'connection');
    kanal.terminate();
    await dalsi;
    expect(odpojRodice).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(spojeni.mock.calls).toEqual([[true], [false], [true]]));
  } finally {
    stop();
    await new Promise<void>((resolve) => relay.close(() => resolve()));
  }
});

it('skutečný relay předá nastavení, přivolání a návštěvu bez míchání rodičů', async () => {
  const { vytvorRelay } = await vi.importActual<{ vytvorRelay(volby: { token: string }): Server }>('../../../relay/relay.mjs');
  const token = randomUUID();
  const relay = vytvorRelay({ token });
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const adresa = relay.address();
  if (typeof adresa === 'string' || !adresa) throw new Error('Chybí adresa testovacího relay');
  const host = `127.0.0.1:${adresa.port}`;
  vi.stubEnv('RELAY_URL', `ws://${host}/tunel`);
  vi.stubEnv('RELAY_TOKEN', token);
  const doma = randomUUID();
  const navsteva = randomUUID();
  const porucha = randomUUID();
  const odhlasit = vi.fn();
  const zpravy = new Map<string, { posli: (data: unknown) => void; zavri: () => void }>();
  const proNavstevu = (cesta: string) => ['pripojit', 'navsteva', 'priprava'].includes(cesta);
  const http = vi.fn<RelayHandler['http']>(async ({ autorizace, cesta }) => {
    const ocekavany = proNavstevu(cesta.slice('/api/rodic/'.length)) ? navsteva : doma;
    if (autorizace !== `Bearer ${ocekavany}`) return { status: 401, telo: { chyba: 'Přístup skončil.' } };
    return { status: 200, telo: { ok: true } };
  });
  const pripojeni = once(relay, 'upgrade');
  const stop = spustitRelayKlient({
    http,
    wsOtevrit(_id, klic, _ip, posli, zavri) {
      if (klic === porucha) throw new Error('Zkušební chyba');
      zpravy.set(klic, { posli, zavri });
      posli(klic === doma ? { typ: 'stav', medvidek: null } : { typ: 'snapshot' });
      return { zavrit: () => odhlasit(klic), zprava: () => {} };
    },
  });
  const sockety: WebSocket[] = [];
  function otevrit(klic: string) {
    const ws = new WebSocket(`ws://${host}/ws/rodic?token=${klic}`);
    sockety.push(ws);
    return ws;
  }
  try {
    await pripojeni;
    for (const [metoda, cesta, telo] of [
      ['GET', 'navsteva', undefined], ['POST', 'priprava', { plan: 'Dýchání' }], ['POST', 'pripojit', { kod: 'K7M4QX' }],
      ['POST', 'aktivovat', { kod: 'test', pin: '123456' }], ['POST', 'prihlasit', { ucet: 'test', pin: '123456' }],
      ['GET', 'ja', undefined], ['GET', 'medvidek', undefined], ['GET', 'medvidek/nastaveni', undefined],
      ['PUT', 'medvidek/nastaveni', { jas: 0, hlasitost: 22 }], ['POST', 'medvidek/najit', null],
      ['GET', 'upozorneni', undefined], ['POST', 'upozorneni/precteno', { id: 'test' }],
    ] as const) {
      const autorizace = `Bearer ${proNavstevu(cesta) ? navsteva : doma}`;
      const res = await fetch(`http://${host}/api/rodic/${cesta}`, {
        method: metoda, headers: { Authorization: autorizace, 'Content-Type': 'application/json' },
        body: telo == null ? undefined : JSON.stringify(telo),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(http).toHaveBeenLastCalledWith({
        t: 'http', id: expect.any(String), metoda, cesta: `/api/rodic/${cesta}`,
        autorizace, ip: '127.0.0.1', ...(metoda !== 'GET' ? { telo } : {}),
      });
    }
    const chyba = await fetch(`http://${host}/api/rodic/ja`, { headers: { Authorization: `Bearer ${navsteva}` } });
    expect(chyba.status).toBe(401);
    expect(await chyba.json()).toEqual({ chyba: 'Přístup skončil.' });

    expect((await once(otevrit(porucha), 'close'))[0]).toBe(1011);
    const prvni = otevrit(doma);
    expect(await zprava(prvni)).toEqual({ typ: 'stav', medvidek: null });
    const druhy = otevrit(navsteva);
    expect(await zprava(druhy)).toEqual({ typ: 'snapshot' });
    const udalost = { typ: 'upozorneni', polozka: { id: 'test', nalehave: true } };
    const doruceno = zprava(prvni);
    const sledovani = zprava(druhy);
    const puvodni = zpravy.get(doma)!;
    puvodni.posli(udalost);
    expect(await doruceno).toEqual(udalost);
    const konec = once(prvni, 'close');
    puvodni.zavri();
    expect((await konec)[0]).toBe(4001);
    expect(odhlasit.mock.calls).toEqual([[doma]]);

    const novy = otevrit(doma);
    expect(await zprava(novy)).toEqual({ typ: 'stav', medvidek: null });
    const nove = zprava(novy);
    puvodni.posli({ typ: 'pozdní' });
    puvodni.zavri();
    zpravy.get(doma)!.posli({ typ: 'souhrn' });
    zpravy.get(navsteva)!.posli({ typ: 'krok' });
    expect(await nove).toEqual({ typ: 'souhrn' });
    expect(await sledovani).toEqual({ typ: 'krok' });
    const uzavreni = [once(novy, 'close'), once(druhy, 'close')];
    stop();
    expect((await Promise.all(uzavreni)).map(([kod]) => kod)).toEqual([1012, 1012]);
    expect(odhlasit).toHaveBeenCalledTimes(3);
    expect(odhlasit).toHaveBeenCalledWith(navsteva);
  } finally {
    stop();
    for (const socket of sockety) socket.terminate();
    await new Promise<void>((ok) => relay.close(() => ok()));
  }
}, 10_000);
