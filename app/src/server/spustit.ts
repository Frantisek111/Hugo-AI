import { ChybaProvozu, produkce } from './podminky.js';
import type { OverenyWeb } from './provoz/vydani.js';

/** Volat až po rezervaci dat. Už import cest API může otevřít úložiště. */
export async function spustitCentrum(web?: OverenyWeb): Promise<void> {
  if (produkce() !== Boolean(web)) {
    throw new ChybaProvozu('Ověřte sestavení webu a režim spuštění Centra. Pro provoz použijte npm start.');
  }
  const { default: Fastify } = await import('fastify');
  const { sendApiError, stavRoutes } = await import('./routes/stav.js');
  const { zarizeniRoutes } = await import('./routes/zarizeni.js');
  const { nastaveniRoutes } = await import('./routes/nastaveni.js');
  const { exportRoutes } = await import('./routes/export.js');
  const { hlasRoutes } = await import('./hlas/routes.js');
  const { spustitFazi2 } = await import('./events/start.js');
  const { spustitUcty } = await import('./ucty/index.js');

  const PORT = Number(process.env.HUGO_API_PORT ?? 8787);
  // Správa zůstává na tomto počítači. Případný přístup sester z telefonů jde přes HTTPS.
  const HOST = '127.0.0.1';

  const app = Fastify({ logger: false, requestTimeout: 30_000 });
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.url?.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  await spustitUcty(app); // musí být první: pojistka přihlášení pak platí pro všechny další cesty
  await app.register(stavRoutes);
  const { vyberPacienta } = await spustitFazi2(app); // před cestami zařízení: ochrana zápůjček musí platit i pro ovládání a export
  await app.register(zarizeniRoutes, { vyberPacienta });
  await app.register(nastaveniRoutes);
  await app.register(hlasRoutes);
  await app.register(exportRoutes);
  if (web) {
    // Po celou dobu služby používáme přesně ty soubory, které prošly kontrolou při spuštění.
    const { webCentra } = await import('./provoz/web.js');
    await app.register(webCentra, { web });
  }

  try {
    await app.listen({ port: PORT, host: HOST });
    console.log(`HUGO Centrum běží na http://${HOST}:${PORT}`);
  } catch {
    throw new ChybaProvozu('Centrum se nepodařilo spustit. Zkontrolujte HUGO_API_PORT a ověřte, že je port volný.');
  }

  const ukoncit = () => {
    void app.close().catch(() => {
      console.error('Centrum se nepodařilo řádně ukončit. Zkontrolujte datovou složku.');
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', ukoncit);
  process.once('SIGTERM', ukoncit);
}
