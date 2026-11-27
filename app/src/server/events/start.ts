/** Spuštění fáze 2 a spojení s medvídky nad skutečným jádrem: háčky, místní cesty, brána, hledání a časovače. */
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { onRozhovorKonec, zrusSouhrn } from '../ai/souhrn.js';
import { vytvorBranu } from '../brana.js';
import { appendHistory } from '../history.js';
import { registerLink } from '../link/index.js';
import { inzerovatMdns } from '../link/mdns.js';
import { SpravceSpojeni } from '../link/spravce.js';
import { spustitHledani } from '../link/udp.js';
import { DATA_DIR } from '../paths.js';
import { requireRelace } from '../relace.js';
import { dnesRoutes } from '../routes/dnes.js';
import { parovaniRoutes } from '../routes/parovani.js';
import { publishSse, requireLocalRequest, sendApiError } from '../routes/stav.js';
import { getSecret } from '../secrets.js';
import { zaznamenej, zaznamenejUpozorneni } from '../statistiky.js';
import { getDevice, getSettings, notifyChange, onChange, pridatFakt, storage } from '../storage/index.js';
import { vytvorFazi2 } from './faze2.js';
import { registerFaze2 } from './hooks.js';
import type { Jadro } from './jadro.js';

const jadro: Jadro = {
  getDevice, getSettings, pridatFakt, notifyChange, onChange, publishSse, appendHistory, getSecret,
  seznamZarizeni: () => storage.getSnapshot().zarizeni,
  pridejZarizeni: (zadani) => storage.add(zadani),
  upravZarizeni: (id, zmena) => storage.patch(id, zmena),
  smazatPamet: (id) => { if (getDevice(id)) storage.patch(id, { pamet: [] }); },
};

/** volat před app.listen() */
export async function spustitFazi2(app: FastifyInstance): Promise<void> {
  const f2 = vytvorFazi2({ dataDir: DATA_DIR, jadro });
  f2.registrujDalsi({ zaznamenej, zaznamenejUpozorneni, onRozhovorKonec, zrusSouhrn });
  const spravce = new SpravceSpojeni({ jadro, f2, soubor: path.join(DATA_DIR, 'parovani.json') });
  registerLink(spravce);
  registerFaze2(spravce.hacky(f2.hooks));

  await app.register(async (mistni) => {
    // přepisy, upozornění a párování jen pro místní aplikaci (i proti cizí stránce přes DNS rebinding)
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
    await mistni.register(f2.routes);
    await mistni.register(async (parovani) => {
      parovani.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
      // úkol #16 (role): požadovat roli technika
      await parovani.register(parovaniRoutes, { spravce, pristup: requireRelace });
    });
  });
  await app.register(dnesRoutes, { requireRelace, getUpozorneni: f2.getUpozorneni, nactiPrepis: (id) => f2.prepisy.nacti(id) });

  const zavirani: (() => unknown)[] = [() => spravce.zastavit()];
  const { port } = getSettings().brana;
  const brana = vytvorBranu({ naSpojeni: (ws, ip) => spravce.prijmout(ws, ip) });
  try {
    await brana.listen({ port, host: '0.0.0.0' });
    console.log(`Brána pro medvídky běží na portu ${port}`);
    zavirani.push(inzerovatMdns(port));
    try {
      zavirani.push((await spustitHledani({ portBrany: port })).zavrit);
    } catch (e) {
      console.error(`Hledání medvídků (UDP 47800) se nepodařilo spustit (${(e as NodeJS.ErrnoException).code ?? 'chyba'}).`);
    }
  } catch (e) {
    console.error(`Bránu pro medvídky se nepodařilo spustit na portu ${port} (${(e as NodeJS.ErrnoException).code ?? 'chyba'}). Aplikace běží dál bez ní.`);
  }

  zavirani.push(f2.spustit());
  app.addHook('onClose', async () => {
    for (const zavrit of zavirani.reverse()) await zavrit();
    await brana.close();
  });
}
