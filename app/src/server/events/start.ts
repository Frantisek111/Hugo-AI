/** Spuštění fáze 2 nad skutečným jádrem: háčky do storage, místní cesty, brána pro medvídky a časovače. */
import type { FastifyInstance } from 'fastify';
import { onRozhovorKonec, zrusSouhrn } from '../ai/souhrn.js';
import { vytvorBranu } from '../brana.js';
import { appendHistory } from '../history.js';
import { DATA_DIR } from '../paths.js';
import { requireRelace } from '../relace.js';
import { dnesRoutes } from '../routes/dnes.js';
import { publishSse, requireLocalRequest } from '../routes/stav.js';
import { getSecret } from '../secrets.js';
import { zaznamenej, zaznamenejUpozorneni } from '../statistiky.js';
import { getDevice, getSettings, notifyChange, pridatFakt } from '../storage/index.js';
import { vytvorFazi2 } from './faze2.js';
import { registerFaze2 } from './hooks.js';
import type { Jadro } from './jadro.js';

/** volat před app.listen() */
export async function spustitFazi2(app: FastifyInstance): Promise<void> {
  const jadro: Jadro = { getDevice, getSettings, pridatFakt, notifyChange, publishSse, appendHistory, getSecret };
  const f2 = vytvorFazi2({ dataDir: DATA_DIR, jadro });
  f2.registrujDalsi({ zaznamenej, zaznamenejUpozorneni, onRozhovorKonec, zrusSouhrn });
  registerFaze2(f2.hooks);

  await app.register(async (mistni) => {
    // přepisy a upozornění jen pro místní aplikaci (i proti cizí stránce přes DNS rebinding)
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
    await mistni.register(f2.routes);
  });
  await app.register(dnesRoutes, { requireRelace, getUpozorneni: f2.getUpozorneni, nactiPrepis: (id) => f2.prepisy.nacti(id) });

  const brana = vytvorBranu({ jadro, f2 });
  const { port } = getSettings().brana;
  try {
    await brana.listen({ port, host: '0.0.0.0' });
    console.log(`Brána pro medvídky běží na portu ${port}${getSecret('DEVICE_TOKEN') ? '' : ' (vypnutá, dokud v .env nebude DEVICE_TOKEN)'}`);
  } catch (e) {
    console.error(`Bránu pro medvídky se nepodařilo spustit na portu ${port} (${(e as NodeJS.ErrnoException).code ?? 'chyba'}). Aplikace běží dál bez ní.`);
  }

  const zastavit = f2.spustit();
  app.addHook('onClose', async () => {
    zastavit();
    await brana.close();
  });
}
