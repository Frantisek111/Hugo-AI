import { once } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import type { TunelZprava } from '../../shared/rodic.js';
import { spustitRelayKlient } from './relay-klient.js';

afterEach(() => vi.unstubAllEnvs());

async function zprava(socket: WebSocket): Promise<TunelZprava> {
  const [data] = await once(socket, 'message');
  return JSON.parse(data.toString());
}

it('předává HTTP i WS handlerům a po výpadku naváže nový tunel', async () => {
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(relay, 'listening');
  const adresa = relay.address();
  if (typeof adresa === 'string' || !adresa) throw new Error('Chybí adresa testovacího relay');
  vi.stubEnv('RELAY_URL', `ws://127.0.0.1:${adresa.port}`);
  vi.stubEnv('RELAY_TOKEN', 'pouze-test');
  const zpravaRodice = vi.fn();
  const odpojRodice = vi.fn();
  const http = vi.fn(async () => ({ status: 200, telo: { ok: true } }));
  const pripojeni = once(relay, 'connection');
  const stop = spustitRelayKlient({
    http,
    wsOtevrit(id, token, ip, posli, zavri) {
      expect(token).toBe('test-rodic');
      expect(ip).toBe('192.0.2.10');
      if (id === 'odmitni') zavri();
      else posli({ typ: 'snapshot' });
      return { zprava: zpravaRodice, zavrit: odpojRodice };
    },
  });
  try {
    const [kanal, req] = await pripojeni;
    expect(req.url).toBe('/tunel');
    expect(req.headers['relay-token']).toBe('pouze-test');
    const pozadavek = { t: 'http', id: 'a', metoda: 'GET', cesta: '/api/rodic/navsteva', ip: '192.0.2.10' };
    const odpoved = zprava(kanal);
    kanal.send(JSON.stringify(pozadavek));
    expect(await odpoved).toEqual({ t: 'odpoved', id: 'a', status: 200, telo: { ok: true } });
    expect(http).toHaveBeenCalledWith(pozadavek);
    const zamitnuto = zprava(kanal);
    kanal.send(JSON.stringify({ ...pozadavek, id: 'x', cesta: '/api/navstevy' }));
    expect(await zamitnuto).toMatchObject({ t: 'odpoved', id: 'x', status: 400 });
    expect(http).toHaveBeenCalledTimes(1);

    const otevreni = { t: 'ws-otevrit', id: 'b', token: 'test-rodic', ip: '192.0.2.10' };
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
  } finally {
    stop();
    await new Promise<void>((resolve) => relay.close(() => resolve()));
  }
});
