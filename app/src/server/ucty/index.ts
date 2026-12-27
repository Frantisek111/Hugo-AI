/** Účty: veřejné rozhraní pro ostatní části serveru. */
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { DATA_DIR } from '../paths.js';
import { getSettings, storage } from '../storage/index.js';
import { overitPredZpracovanim, pouzitUcty, strazceApi } from './pristup.js';
import { uctyRoutes } from './routes.js';
import { SluzbaUctu } from './sluzba.js';

export {
  BEZ_OPRAVNENI, pouzitUcty, requireSpravce, requireUzivatel, uzivatelZRelace, vidiOddeleni, vidiUpozorneni,
  zaznamenatCinnost, zaznamenatPovinne,
} from './pristup.js';

function aktualniOddeleni() {
  // Ruční změna YAML může předběhnout oznámení ze sledování souborů.
  storage.reload();
  return getSettings().oddeleni;
}

/**
 * Volat na kořenové aplikaci PŘED registrací ostatních cest: pojistka `strazceApi` pak platí i pro ně.
 */
export async function spustitUcty(app: FastifyInstance, sluzba = new SluzbaUctu({
  soubor: path.join(DATA_DIR, 'uzivatele.json'), oddeleni: aktualniOddeleni,
})): Promise<SluzbaUctu> {
  pouzitUcty(sluzba);
  app.addHook('onRequest', strazceApi);
  app.addHook('preHandler', overitPredZpracovanim);
  const zastavit = sluzba.spustit();
  app.addHook('onClose', async () => zastavit());
  await app.register(uctyRoutes(sluzba));
  return sluzba;
}
