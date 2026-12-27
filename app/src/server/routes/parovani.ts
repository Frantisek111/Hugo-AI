/**
 * Párování medvídků (jen správce): POST /api/parovani, DELETE /api/parovani/:mac,
 * POST /api/zarizeni/:id/odparovat (viz shared/api.ts, fáze 3).
 */
import type { FastifyPluginAsync, FastifyReply, preHandlerAsyncHookHandler } from 'fastify';
import { z } from 'zod';
import { DeviceMeta } from '../../shared/schema.js';
import { ChybaParovani, type SpravceSpojeni } from '../link/spravce.js';
import { StorageError } from '../storage/index.js';
import { zaznamenatCinnost } from '../ucty/pristup.js';

const Mac = z.string().regex(/^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/, 'Neplatná adresa medvídka.').transform((s) => s.toUpperCase());
const kratky = (max: number) => z.string().trim().max(max, `Nejvýše ${max} znaků.`);
const Cas = z.string().datetime({ message: 'Otevřete původní žádost znovu.' });
// Bez ořezání mezer. Porovnáváme přesně to, co správce viděl při výběru.
const Puvodni = DeviceMeta.pick({ nazev: true, umisteni: true, oddeleni: true }).strict();
const Odparovat = z.object({ mac: Mac, puvodni: Puvodni.optional() }).strict();
const Parovat = z.object({
  mac: Mac, ceka_od: Cas, puvodni_mac: z.union([z.literal(''), Mac]),
  id: DeviceMeta.shape.id.optional(), puvodni: Puvodni.optional(),
  nazev: kratky(60).min(1, 'Zadejte název medvídka.'),
  oddeleni: kratky(80),
  umisteni: kratky(80),
}).strict();

function chybaParovani(e: unknown, reply: FastifyReply) {
  if (e instanceof ChybaParovani) return reply.code(e.kod).send({ chyba: e.message });
  if (e instanceof StorageError) {
    return reply.code(409).send({ chyba: 'Záznam nelze bezpečně změnit. Zkontrolujte seznam medvídků a nastavení Centra.' });
  }
  throw e;
}

export const parovaniRoutes: FastifyPluginAsync<{ spravce: SpravceSpojeni; pristup: preHandlerAsyncHookHandler }> = async (app, { spravce, pristup }) => {
  app.addHook('preHandler', pristup);

  app.post('/api/parovani', async (request, reply) => {
    const telo = Parovat.safeParse(request.body);
    if (!telo.success) {
      const pole = Object.fromEntries(telo.error.issues.map((i) =>
        [i.path.join('.'), i.code === 'unrecognized_keys' ? 'Nepovolené údaje.' : i.message]));
      return reply.code(400).send({ chyba: 'Zkontrolujte zadané hodnoty.', pole });
    }
    try {
      const zarizeni = spravce.parovat(telo.data);
      zaznamenatCinnost(request, { akce: 'parovani', popis: `Spárován medvídek ${zarizeni.nazev} (${telo.data.mac})`, zarizeni: zarizeni.id });
      return zarizeni;
    } catch (e) {
      return chybaParovani(e, reply);
    }
  });

  app.delete<{ Params: { mac: string } }>('/api/parovani/:mac', async (request, reply) => {
    const mac = Mac.safeParse(request.params.mac);
    const telo = z.object({ od: Cas }).strict().safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Otevřete žádost o párování znovu.' });
    if (mac.success && spravce.odmitnout(mac.data, telo.data.od)) {
      zaznamenatCinnost(request, { akce: 'odparovani', popis: `Odmítnuto spárování medvídka ${mac.data}` });
      return { ok: true };
    }
    return reply.code(404).send({ chyba: 'Medvídek s touto adresou nečeká na spárování.' });
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/odparovat', async (request, reply) => {
    const { id } = request.params;
    if (!spravce.spojeni(id)) return reply.code(404).send({ chyba: 'Zařízení nemá spárovaného medvídka.' });
    const telo = Odparovat.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Ověřte adresu MAC a údaje medvídka. Otevřete odpárování znovu.' });
    try {
      await spravce.odparovat(id, telo.data.mac, telo.data.puvodni);
    } catch (e) {
      return chybaParovani(e, reply);
    }
    zaznamenatCinnost(request, { akce: 'odparovani', popis: 'Medvídek odpárován', zarizeni: id });
    return { ok: true };
  });
};
