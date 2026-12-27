/** GET /api/navstevy a /api/vysledky (+ CSV). Sestra jen svá oddělení; export se zapisuje do záznamu činností. */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Procedura } from '../../shared/schema.js';
import { platneRadkyVysledku, type Navsteva } from '../../shared/vysetreni.js';
import { sendApiError, requireLocalRequest } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import { BEZ_OPRAVNENI, overitPohledExportu, requireUzivatel, vidiOddeleni, zaznamenatPovinne } from '../ucty/pristup.js';
import { stavNavstevy, type KnihaNavstev } from './kniha.js';
import { odpovidaFiltru, sestavitVysledky, vysledkyCsv, zacatekObdobi, type Filtr, type Obdobi } from './vysledky.js';

export interface VolbyNavstev {
  kniha: Pick<KnihaNavstev, 'vse'>;
  /** oddělení existujícího zařízení; undefined = takové není */
  oddeleniZarizeni: (id: string) => string | undefined;
  now?: () => number;
}

const text = z.string().max(80).optional();
const spolecne = { oddeleni: text, vysetreni: Procedura.optional() };
const Hranice = z.union([z.string().date(), z.string().max(40).datetime({ offset: true, local: true })]);
const DotazNavstev = z.object({
  ...spolecne, od: Hranice.optional(), do: Hranice.optional(), zarizeni: text,
  stav: z.enum(['ceka', 'probiha', 'hotovo', 'uzavreno']).optional(),
}).strict();
const DotazVysledku = z.object({
  ...spolecne, obdobi: z.enum(['den', 'tyden', 'mesic', 'vse']).default('vse'), format: z.enum(['json', 'csv']).optional(),
}).strict();

const OBDOBI_POPIS: Record<Obdobi, string> = { den: 'den', tyden: 'týden', mesic: 'měsíc', vse: 'vše' };

/** „2026-11-28" = celý místní den; jinak přesný čas */
function mez(hodnota: string | undefined, konecDne: boolean): number | undefined {
  if (hodnota === undefined) return undefined;
  const cas = Date.parse(hodnota.length === 10
    ? hodnota + (konecDne ? 'T23:59:59.999' : 'T00:00:00.000')
    : hodnota);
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
    // Výsledky (JSON i CSV) zahrnují jen vyšetření s přiděleným medvídkem.
    const jenVysetreni = volba.format !== undefined;
    const vyhovuje = (n: Readonly<Navsteva>) => vidiOddeleni(u, n.oddeleni)
      && (!jenVysetreni || (!!n.zarizeni && !!n.vysetreni)) && odpovidaFiltru(n, filtr);
    // Kniha může filtrovat před kopírováním. Na její implementaci ale nesmí záviset oprávnění.
    return volby.kniha.vse(volba.stav, vyhovuje).filter((n) =>
      vyhovuje(n) && (!volba.stav || stavNavstevy(n) === volba.stav));
  }

  app.get('/api/navstevy', async (request, reply) => {
    const dotaz = DotazNavstev.safeParse(request.query);
    if (!dotaz.success) throw new StorageError(400, 'Zkontrolujte datum a filtry návštěv. Každý parametr zadejte jen jednou.');
    const { stav, od, do: doKdy, ...filtr } = dotaz.data;
    const zacatek = mez(od, false);
    const konec = mez(doKdy, true);
    if (zacatek !== undefined && konec !== undefined && konec < zacatek) {
      throw new StorageError(400, 'Konec období nesmí být před začátkem.');
    }
    return povolene(request, reply, { ...filtr, od: zacatek, do: konec }, { stav }) ?? reply;
  });

  app.get('/api/vysledky', async (request, reply) => {
    const { obdobi, format = 'json', oddeleni, vysetreni } = validBody(DotazVysledku, request.query);
    const navstevy = povolene(request, reply, { oddeleni, vysetreni, od: zacatekObdobi(obdobi, now()) }, { format });
    if (!navstevy) return reply;
    const vysledky = sestavitVysledky(navstevy, obdobi);
    if (!platneRadkyVysledku(vysledky.radky)) {
      throw new StorageError(500, 'Výsledky se nepodařilo ověřit. Načtěte je znovu.');
    }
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
