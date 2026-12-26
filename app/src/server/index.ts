import 'dotenv/config';
import Fastify from 'fastify';
import { sendApiError, stavRoutes } from './routes/stav.js';
import { zarizeniRoutes } from './routes/zarizeni.js';
import { nastaveniRoutes } from './routes/nastaveni.js';
import { exportRoutes } from './routes/export.js';
import { hlasRoutes } from './hlas/routes.js';
import { spustitFazi2 } from './events/start.js';
import { spustitUcty } from './ucty/index.js';
import { produkce } from './podminky.js';
import { webCentra } from './provoz/web.js';

const PORT = Number(process.env.HUGO_API_PORT ?? 8787);
// Správa zůstává na tomto počítači. Případný přístup sester z telefonů jde přes HTTPS.
const HOST = '127.0.0.1';

if (produkce() && process.platform !== 'win32') process.umask(0o077);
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
if (produkce()) await app.register(webCentra);

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`HUGO Centrum běží na http://${HOST}:${PORT}`);
} catch (err) {
  console.error(`Server se nepodařilo spustit na portu ${PORT} (${(err as NodeJS.ErrnoException).code ?? 'chyba'}).`);
  process.exit(1);
}

const ukoncit = () => {
  void app.close().catch(() => {
    console.error('Centrum se nepodařilo řádně ukončit. Zkontrolujte datovou složku.');
    process.exitCode = 1;
  });
};
process.once('SIGINT', ukoncit);
process.once('SIGTERM', ukoncit);
