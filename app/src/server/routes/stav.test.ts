import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, it, vi } from 'vitest';

vi.mock('../storage/index.js', () => ({
  storage: { start: () => async () => {} },
  getSnapshot: () => ({ zarizeni: [], upozorneni: [], nastaveni: { oddeleni: [], vychozi: {} } }),
  getDevice: () => undefined,
  onChange: () => () => {},
  StorageError: class extends Error {},
}));

import { testovaciUcty } from '../ucty/testovaci.js';
import { stavRoutes } from './stav.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await app?.close();
});

describe('/api/udalosti', () => {
  // Komentář „: ping“ prohlížeč skriptu neukáže, takže by klient nepoznal mrtvé spojení (výpadek Wi-Fi tabletu).
  it('posílá každých 15 s pojmenovanou událost ping', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    app = Fastify();
    await app.register(stavRoutes);
    const adresa = await app.listen({ host: '127.0.0.1', port: 0 });
    const odpoved = await fetch(`${adresa}/api/udalosti`, { headers: testovaciUcty().hlavicky() });
    const ctecka = odpoved.body!.getReader();
    let prijato = '';
    const docist = async (hledane: string) => {
      // po 2 s to vzdá: bez toho by test při chybě jen visel
      const konec = setTimeout(() => void ctecka.cancel(), 2_000);
      while (!prijato.includes(hledane)) {
        const { value, done } = await ctecka.read();
        if (done) throw new Error(`nepřišlo „${hledane}“, přijato: ${prijato}`);
        prijato += new TextDecoder().decode(value);
      }
      clearTimeout(konec);
    };
    await docist('event: snapshot');

    await vi.advanceTimersByTimeAsync(15_000);
    await docist('event: ping\ndata: {}\n\n');

    await vi.advanceTimersByTimeAsync(15_000);
    await docist('event: ping\ndata: {}\n\nevent: ping');
    await ctecka.cancel();
  }, 10_000);
});
