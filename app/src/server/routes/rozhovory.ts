/** Přepisy rozhovorů pro přihlášený personál. Každé zobrazení se zapíše do historie (kdo, kdy, který medvídek). */
import type { FastifyPluginAsync } from 'fastify';
import type { Jadro } from '../events/jadro.js';
import type { Prepisy } from '../events/prepisy.js';
import { requireRelace } from '../relace.js';

/**
 * Otevřený přepis se sám obnovuje s každou novou replikou (SSE "rozhovor"). Obnovení stejným
 * přihlášením do minuty je pořád totéž zobrazení, jinak by historii zaplavil jeden rozhovor.
 */
const STEJNE_ZOBRAZENI_MS = 60_000;

export const rozhovoryRoutes = (d: { jadro: Jadro; prepisy: Prepisy; now: () => number }): FastifyPluginAsync => async (app) => {
  const zapsane = new Map<string, number>();
  app.addHook('preHandler', requireRelace);

  app.get<{ Params: { id: string }; Querystring: { jen_dulezite?: string } }>('/api/zarizeni/:id/rozhovory', async (request, reply) => {
    const { id } = request.params;
    if (!d.jadro.getDevice(id)) return reply.code(404).send({ chyba: 'Zařízení nebylo nalezeno.' });

    // audit před vydáním dat: když zápis selže, přepis se neukáže
    const klic = `${String(request.headers['x-hugo-relace'])} ${id}`;
    const ted = d.now();
    if (ted - (zapsane.get(klic) ?? -Infinity) >= STEJNE_ZOBRAZENI_MS) {
      d.jadro.appendHistory([{ zarizeni: id, pole: 'ZOBRAZENI_PREPISU', stara: '', nova: request.relace!.jmeno }]);
      for (const [k, t] of zapsane) if (ted - t >= STEJNE_ZOBRAZENI_MS) zapsane.delete(k);
      zapsane.set(klic, ted);
    }

    const repliky = d.prepisy.nacti(id).filter((u) => u.typ === 'replika' || u.typ === 'rozhovor_start' || u.typ === 'rozhovor_konec');
    return request.query.jen_dulezite === '1' ? repliky.filter((u) => u.uroven) : repliky;
  });
};
