import 'dotenv/config';
import Fastify from 'fastify';
import { stavRoutes } from './routes/stav.js';
import { zarizeniRoutes } from './routes/zarizeni.js';
import { nastaveniRoutes } from './routes/nastaveni.js';
import { exportRoutes } from './routes/export.js';
import { hlasRoutes } from './hlas/routes.js';
import { spustitFazi2 } from './events/start.js';
import { spustitUcty } from './ucty/index.js';

const PORT = Number(process.env.HUGO_API_PORT ?? 8787);
// Jen localhost: tajemství a zápis do firmwaru nesmí být dostupné ze sítě.
// TODO(WifiTransport): až si medvídci budou stahovat config přes Wi-Fi, otevřít jen GET /api/zarizeni/:id/config.
const HOST = '127.0.0.1';

const app = Fastify({ logger: { level: 'warn' } });

await spustitUcty(app); // musí být první: pojistka přihlášení pak platí pro všechny další cesty
await app.register(stavRoutes);
await spustitFazi2(app); // před cestami zařízení: ochrana zápůjček musí platit i pro ovládání a export
await app.register(zarizeniRoutes);
await app.register(nastaveniRoutes);
await app.register(hlasRoutes);
await app.register(exportRoutes);

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`HUGO Centrum API běží na http://${HOST}:${PORT}`);
} catch (err) {
  console.error('Server se nepodařilo spustit:', (err as Error).message);
  process.exit(1);
}
