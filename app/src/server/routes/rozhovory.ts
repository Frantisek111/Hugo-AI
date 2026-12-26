/** Přepisy rozhovorů (sestra jen svá oddělení). Každé zobrazení se zapíše do historie a záznamu činností. */
import type { FastifyPluginAsync } from 'fastify';
import type { Jadro } from '../events/jadro.js';
import type { Prepisy } from '../events/prepisy.js';
import type { Zive } from '../events/zive.js';
import type { KnihaNavstev } from '../vysetreni/kniha.js';
import { BEZ_OPRAVNENI, requireUzivatel, vidiOddeleni, zaznamenatPovinne } from '../ucty/pristup.js';

/**
 * Otevřený přepis se sám obnovuje s každou novou replikou (SSE "rozhovor"). Obnovení stejným
 * přihlášením do minuty je pořád totéž zobrazení, jinak by historii zaplavil jeden rozhovor.
 */
const STEJNE_ZOBRAZENI_MS = 60_000;

export const rozhovoryRoutes = (d: {
  jadro: Jadro; prepisy: Prepisy; navstevy: Pick<KnihaNavstev, 'aktivni'>; zive: Pick<Zive, 'seq'>; now: () => number;
}): FastifyPluginAsync => async (app) => {
  const zapsane = new Map<string, number>();
  app.addHook('onRequest', requireUzivatel);

  app.get<{ Params: { id: string }; Querystring: { navsteva?: string; jen_dulezite?: string } }>('/api/zarizeni/:id/rozhovory', async (request, reply) => {
    const { id } = request.params;
    const zarizeni = d.jadro.getDevice(id);
    if (!zarizeni) return reply.code(404).send({ chyba: 'Zařízení nebylo nalezeno.' });
    if (!vidiOddeleni(request.uzivatel!, zarizeni.oddeleni)) return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    // Prázdný parametr znamená výslovně bez návštěvy. Jen starší klient jej úplně vynechá.
    const navsteva = d.navstevy.aktivni(id)?.id ?? '';
    if (request.query.navsteva !== undefined && request.query.navsteva !== navsteva) {
      return reply.code(409).send({ chyba: 'Návštěva se mezitím změnila. Otevřete přepis znovu.' });
    }

    // audit před vydáním dat: když zápis selže, přepis se neukáže
    const predani = d.zive.seq(id);
    const klic = JSON.stringify([request.relaceId, id, navsteva, predani]);
    const ted = d.now();
    if (ted - (zapsane.get(klic) ?? -Infinity) >= STEJNE_ZOBRAZENI_MS) {
      d.jadro.appendHistory([{ zarizeni: id, pole: 'ZOBRAZENI_PREPISU', stara: '', nova: request.uzivatel!.jmeno }]);
      zaznamenatPovinne(request, { akce: 'zobrazeni_prepisu', popis: `Zobrazen přepis rozhovorů: ${zarizeni.nazev} (předání č. ${predani})`, zarizeni: id });
      for (const [k, t] of zapsane) if (ted - t >= STEJNE_ZOBRAZENI_MS) zapsane.delete(k);
      zapsane.set(klic, ted);
    }

    // FÁZE 6: prosby dítěte patří do časové osy rozhovoru (oranžová položka), ostatní upozornění ne
    const repliky = d.prepisy.nacti(id).filter((u) => u.typ === 'replika' || u.typ === 'rozhovor_start' || u.typ === 'rozhovor_konec'
      || (u.typ === 'upozorneni' && u.prosba === true));
    return request.query.jen_dulezite === '1' ? repliky.filter((u) => u.uroven) : repliky;
  });
};
