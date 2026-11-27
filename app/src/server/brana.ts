/**
 * Brána pro medvídky: samostatný server na celé síti (0.0.0.0:<nastaveni.brana.port>) jen se třemi
 * cestami, každá s hlavičkou X-Hugo-Token = DEVICE_TOKEN z .env. Nic dalšího z aplikace tu není.
 */
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { DeviceMeta, FirmwareConfig, type Device } from '../shared/schema.js';
import { ZivaKonfigurace } from '../shared/udalosti.js';
import type { Faze2Sluzby } from './events/faze2.js';
import type { Jadro } from './events/jadro.js';
import { stejneTajemstvi } from './events/soubory.js';

const MAX_TELO = 256 * 1024;

export function vytvorBranu({ jadro, f2 }: { jadro: Jadro; f2: Pick<Faze2Sluzby, 'prijmout' | 'zive'> }): FastifyInstance {
  // bez logování požadavků: těla obsahují slova dětí
  const app = Fastify({ logger: false, bodyLimit: MAX_TELO, requestTimeout: 15_000 });

  // před čtením těla, ať neověřený klient nedostane nic zpracovat
  app.addHook('onRequest', async (request, reply) => {
    const token = jadro.getSecret('DEVICE_TOKEN').trim();
    if (!token) return reply.code(503).send({ chyba: 'Brána je vypnutá: v .env chybí DEVICE_TOKEN.' });
    const zadany = request.headers['x-hugo-token'];
    if (typeof zadany !== 'string' || !stejneTajemstvi(zadany, token)) return reply.code(401).send({ chyba: 'Neplatný token.' });
    return undefined;
  });

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ chyba: 'Neznámá cesta.' }));
  app.setErrorHandler((error: { statusCode?: number; code?: string; name: string }, _request, reply) => {
    const kod = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    if (kod === 500) console.error(`Brána: požadavek se nepodařilo zpracovat (${error.code ?? error.name}).`);
    // text chyby se neposílá ani neloguje: u rozbitého JSON obsahuje kus těla
    void reply.code(kod).send({ chyba: kod === 413 ? 'Dávka je příliš velká.' : kod === 500 ? 'Chyba serveru.' : 'Požadavek má neplatný formát.' });
  });

  const sZarizenim = (id: string, reply: FastifyReply, odpoved: (d: Device) => unknown) => {
    const d = DeviceMeta.shape.id.safeParse(id).success ? jadro.getDevice(id) : undefined;
    return d ? odpoved(d) : reply.code(404).send({ chyba: 'Neznámé zařízení.' });
  };
  type P = { Params: { id: string } };

  app.post<P>('/api/zarizeni/:id/udalosti', async (request, reply) => sZarizenim(request.params.id, reply, (d) => {
    const vysledek = f2.prijmout(d.id, request.body);
    return vysledek.ok ? vysledek : reply.code(400).send({ chyba: vysledek.chyba });
  }));

  app.get<P>('/api/zarizeni/:id/nastaveni-zive', async (request, reply) => sZarizenim(request.params.id, reply,
    (d) => ZivaKonfigurace.parse({ ...d, nove_dite_seq: f2.zive.seq(d.id) })));

  app.get<P>('/api/zarizeni/:id/config', async (request, reply) => sZarizenim(request.params.id, reply,
    (d) => FirmwareConfig.parse(d)));

  return app;
}
