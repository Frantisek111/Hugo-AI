/** GET /api/navstevy a /api/vysledky (+ CSV). Sestra jen svá oddělení; export se zapisuje do záznamu činností. */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Navsteva } from '../../shared/vysetreni.js';
import { sendApiError, requireLocalRequest } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import { BEZ_OPRAVNENI, overitPohledExportu, requireUzivatel, vidiOddeleni, zaznamenatPovinne } from '../ucty/pristup.js';
import type { KnihaNavstev } from './kniha.js';
import { filtrovat, sestavitVysledky, vysledkyCsv, zacatekObdobi, type Filtr, type Obdobi } from './vysledky.js';

export interface VolbyNavstev {
  kniha: Pick<KnihaNavstev, 'vse'>;
  /** oddělení existujícího zařízení; undefined = takové není */
  oddeleniZarizeni: (id: string) => string | undefined;
  now?: () => number;
}

const text = z.string().max(80).optional();
const spolecne = { oddeleni: text, vysetreni: z.enum(['', 'odber', 'ekg', 'uzv', 'jine']).optional() };
const DotazNavstev = z.object({ ...spolecne, od: text, do: text, zarizeni: text, stav: z.enum(['ceka', 'probiha', 'hotovo', 'uzavreno']).optional() });
const DotazVysledku = z.object({
  ...spolecne, obdobi: z.enum(['den', 'tyden', 'mesic', 'vse']).default('vse'), format: z.enum(['json', 'csv']).optional(),
}).strict();

const OBDOBI_POPIS: Record<Obdobi, string> = { den: 'den', tyden: 'týden', mesic: 'měsíc', vse: 'vše' };

/** „2026-11-28" = celý místní den; jinak přesný čas */
function mez(hodnota: string | undefined, konecDne: boolean): number | undefined {
  if (!hodnota) return undefined;
  const den = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hodnota);
  const cas = den
    ? new Date(Number(den[1]), Number(den[2]) - 1, Number(den[3]), ...(konecDne ? [23, 59, 59, 999] : [0, 0, 0, 0]) as [number, number, number, number]).getTime()
    : Date.parse(hodnota);
  if (Number.isNaN(cas)) throw new StorageError(400, 'Neplatné datum.');
  return cas;
}

export const navstevyRoutes: FastifyPluginAsync<VolbyNavstev> = async (app, volby) => {
  const now = volby.now ?? Date.now;
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });
  app.addHook('onRequest', requireUzivatel);

  /** návštěvy, které přihlášený smí vidět; výslovně chtěné cizí oddělení = 403 */
  function povolene(request: FastifyRequest, reply: FastifyReply, filtr: Filtr, volba: { stav?: Navsteva['stav']; format?: 'json' | 'csv' }): Navsteva[] | null {
    const u = request.uzivatel!;
    const cizi = (oddeleni: string | undefined) => oddeleni !== undefined && !vidiOddeleni(u, oddeleni);
    if (cizi(filtr.oddeleni || undefined) || (filtr.zarizeni && cizi(volby.oddeleniZarizeni(filtr.zarizeni)))) {
      void reply.code(403).send({ chyba: BEZ_OPRAVNENI });
      return null;
    }
    if (volba.format === 'csv' && !overitPohledExportu(request, reply)) return null;
    return filtrovat(volby.kniha.vse(volba.stav).filter((n) => vidiOddeleni(u, n.oddeleni)), filtr);
  }

  app.get('/api/navstevy', async (request, reply) => {
    const q = validBody(DotazNavstev, request.query);
    const { stav, ...filtr } = q;
    return povolene(request, reply, { ...filtr, od: mez(q.od, false), do: mez(q.do, true) }, { stav }) ?? reply;
  });

  app.get('/api/vysledky', async (request, reply) => {
    const { obdobi, format, oddeleni, vysetreni } = validBody(DotazVysledku, request.query);
    const navstevy = povolene(request, reply, { oddeleni, vysetreni, od: zacatekObdobi(obdobi, now()) }, { format });
    if (!navstevy) return reply;
    // FÁZE 9: jen vyšetření s medvídkem (bez návštěv naplánovaných dopředu, které ho ještě nemají)
    const vysledky = sestavitVysledky(navstevy.filter((n) => n.zarizeni), obdobi);
    if (format !== 'csv') return vysledky;
    // audit před vydáním dat: když zápis selže, soubor se nepošle
    zaznamenatPovinne(request, {
      akce: 'export_vysledku',
      popis: `Export výsledků do CSV (období: ${OBDOBI_POPIS[obdobi]}, řádků: ${vysledky.radky.length})`,
    });
    return reply.type('text/csv; charset=utf-8')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', 'attachment; filename="vysledky.csv"')
      .send(vysledkyCsv(vysledky.radky));
  });
};
