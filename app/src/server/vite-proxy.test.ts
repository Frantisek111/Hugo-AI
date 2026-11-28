import { createServer as createHttp, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';

let ui: ViteDevServer | undefined;
const puvodniPort = process.env.HUGO_API_PORT;
const spojeni: ServerResponse[] = [];
// náhradní server aplikace: pošle jednu událost a spojení nechá otevřené jako /api/udalosti
const api = createHttp((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write('event: snapshot\ndata: {}\n\n');
  spojeni.push(res);
});

afterEach(async () => {
  await ui?.close();
  api.closeAllConnections();
  api.close();
  if (puvodniPort === undefined) delete process.env.HUGO_API_PORT;
  else process.env.HUGO_API_PORT = puvodniPort;
});

describe('živé spojení přes vývojový server UI', () => {
  // Na tomhle stojí stav „Server odpojen“ v liště: kdyby proxy nechala spojení viset,
  // sestra by viděla „Server připojen“ a nová naléhavá upozornění by přestala chodit.
  it('skončí, když spadne server aplikace', { timeout: 30_000 }, async () => {
    await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
    process.env.HUGO_API_PORT = String((api.address() as AddressInfo).port);
    // volný port: nastavený 5173 může zrovna používat běžící aplikace (a port 0 Vite nebere)
    const volny = createHttp();
    await new Promise<void>((ok) => volny.listen(0, '127.0.0.1', ok));
    const uiPort = (volny.address() as AddressInfo).port;
    await new Promise((ok) => volny.close(ok));
    ui = await createServer({ configFile: 'vite.config.ts', logLevel: 'silent', optimizeDeps: { noDiscovery: true, include: [] }, server: { port: uiPort, hmr: false } });
    await ui.listen();
    const { port } = ui.httpServer!.address() as AddressInfo;

    const odpoved = await fetch(`http://127.0.0.1:${port}/api/udalosti`);
    const ctecka = odpoved.body!.getReader();
    await ctecka.read();

    spojeni[0].socket!.destroy(); // pád procesu serveru

    const vysledek = await Promise.race([
      (async () => {
        try {
          while (!(await ctecka.read()).done);
        } catch {
          /* přerušené spojení je v pořádku: prohlížeč to také pozná */
        }
        return 'ukončeno';
      })(),
      new Promise((ok) => setTimeout(() => ok('zůstalo otevřené'), 4000)),
    ]);
    await ctecka.cancel().catch(() => {});
    expect(vysledek).toBe('ukončeno');
  });
});
