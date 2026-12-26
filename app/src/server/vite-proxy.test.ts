import { createServer as createHttp, type ServerResponse } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let ui: ViteDevServer | undefined;
let cacheDir: string | undefined;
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
  ui = undefined;
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
  cacheDir = undefined;
  api.closeAllConnections();
  api.close();
  if (puvodniPort === undefined) delete process.env.HUGO_API_PORT;
  else process.env.HUGO_API_PORT = puvodniPort;
});

describe('živé spojení přes vývojový server UI', () => {
  let url: string;
  beforeEach(async () => {
    await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
    process.env.HUGO_API_PORT = String((api.address() as AddressInfo).port);
    // volný port: nastavený 5173 může zrovna používat běžící aplikace (a port 0 Vite nebere)
    const volny = createHttp();
    await new Promise<void>((ok) => volny.listen(0, '127.0.0.1', ok));
    const uiPort = (volny.address() as AddressInfo).port;
    await new Promise((ok) => volny.close(ok));
    // Test nesmí přepsat předpřipravené závislosti současně spuštěného vývojového serveru.
    cacheDir = await mkdtemp(join(tmpdir(), 'hugo-vite-test-'));
    ui = await createServer({
      configFile: 'vite.config.ts', logLevel: 'silent', cacheDir,
      optimizeDeps: { noDiscovery: true },
      // @vitejs/plugin-react doplní svůj seznam i po nastavení include: [].
      // Testuje se HTTP a obsah HTML, ne spouštění Reactu. Nedokončená optimalizace
      // by po zavření serveru zbytečně vypisovala „The build was canceled“.
      plugins: [{
        name: 'test-jen-proxy-a-html',
        enforce: 'post',
        config(config) {
          if (config.optimizeDeps) config.optimizeDeps.include = [];
        },
      }],
      server: { host: '127.0.0.1', port: uiPort, hmr: false, preTransformRequests: false },
    });
    await ui.listen();
    const { port } = ui.httpServer!.address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
  }, 30_000);

  it('obslouží obě rozhraní, soukromé soubory přes web nevydá', async () => {
    expect(await (await fetch(url)).text()).toContain('/src/client/main.tsx');
    expect(await (await fetch(url + '/mobile-v2/web/')).text()).toContain('name="hugo-mobil"');
    for (const cesta of ['/data/nastaveni.example.yaml', '/src/server/index.ts', '/.env.example']) {
      const odpoved = await fetch(url + cesta);
      expect([403, 404], cesta).toContain(odpoved.status);
    }
  });

  // Na tomhle stojí stav „Server odpojen“ v liště: kdyby proxy nechala spojení viset,
  // sestra by viděla „Server připojen“ a nová naléhavá upozornění by přestala chodit.
  it('skončí, když spadne server aplikace', { timeout: 30_000 }, async () => {
    const odpoved = await fetch(url + '/api/udalosti');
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
