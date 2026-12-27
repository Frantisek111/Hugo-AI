import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { jeMobilniHost } from '../mobil.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import { getDevice, getSnapshot, onChange, storage, StorageError } from '../storage/index.js';
import { snapshotProPohled, upozorneniProPohled, type Pohled } from '../ucty/pohled.js';
import {
  NEJDRIV_HESLO, NEPRIHLASEN, prihlasenyZPozadavku, requireUzivatel, sluzbaUctu, tokenZCookie, vidiOddeleni,
} from '../ucty/pristup.js';
import { verejny } from '../ucty/uloziste.js';

/** jedno otevřené /api/udalosti; pohled se zjišťuje znovu před KAŽDÝM odesláním */
interface Spojeni {
  stream: FastifyReply['raw'];
  /** null = relace skončila nebo už k datům nesmí; spojení se pak zavře */
  pohled(): Pohled | null;
}

const spojeni = new Set<Spojeni>();

export type SseUdalost =
  | { event: 'upozorneni'; data: { akce: 'nove' | 'zmena'; upozorneni: Upozorneni } }
  | { event: 'rozhovor'; data: { zarizeni: string } };

/** co z události smí toto spojení dostat, nebo null */
function proPohled(u: SseUdalost, pohled: Pohled): unknown {
  if (u.event === 'rozhovor') {
    return !pohled.zamceno && vidiOddeleni(pohled.uzivatel, getDevice(u.data.zarizeni)?.oddeleni) ? u.data : null;
  }
  const upozorneni = upozorneniProPohled(u.data.upozorneni, pohled, getDevice(u.data.upozorneni.zarizeni)?.oddeleni);
  return upozorneni && { ...u.data, upozorneni };
}

export function publishSse(event: SseUdalost['event'], data: unknown): void {
  for (const s of spojeni) {
    const pohled = s.pohled();
    if (!pohled) { s.stream.end(); continue; }
    const povolene = proPohled({ event, data } as SseUdalost, pohled);
    if (povolene) writeFrame(s.stream, `event: ${event}\ndata: ${JSON.stringify(povolene)}\n\n`);
  }
}

export function writeFrame(stream: FastifyReply['raw'], frame: string): void {
  if (stream.destroyed || stream.writableEnded) return;
  if (stream.writableLength > 256 * 1024) stream.destroy();
  else stream.write(frame);
}

export function sendApiError(error: unknown, reply: FastifyReply): void {
  if (error instanceof StorageError) {
    void reply.code(error.statusCode).send({ chyba: error.message, pole: error.pole });
    return;
  }
  const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    void reply.code(status).send({ chyba: 'Požadavek má neplatný formát.' });
    return;
  }
  void reply.code(500).send({ chyba: 'Operaci se nepodařilo dokončit.' });
}

export function requireLocalRequest(request: FastifyRequest): void {
  const host = request.headers.host ?? '';
  const origin = request.headers.origin;
  const loopback = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host);
  const provoz = process.env.NODE_ENV === 'production';
  // Proxy musí přepsat Host na jméno oddělení. Z přeposlaných hlaviček nikdy neodvozujeme důvěru.
  const mistniSpojeni = !provoz || ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.raw.socket.remoteAddress ?? '');
  const presProxy = ['forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-for'].some((k) => request.headers[k] !== undefined);
  const povolenyHost = loopback ? !(provoz && presProxy) : jeMobilniHost(host);
  const ocekavanyOrigin = `${provoz && !loopback ? 'https' : 'http'}://${host}`;
  if (!mistniSpojeni || !povolenyHost || request.headers['sec-fetch-site'] === 'cross-site' ||
      (origin !== undefined && origin !== ocekavanyOrigin)) {
    throw new StorageError(403, 'Tato funkce je dostupná pouze z místní aplikace.');
  }
}

/**
 * onRequest živého spojení: na rozdíl od requireUzivatel pustí i zamčenou relaci (dostane zamčený pohled,
 * ať zamčená obrazovka dál zvoní) a nepočítá se jako aktivita.
 */
async function requireSpojeni(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const p = prihlasenyZPozadavku(request);
  if (!p) return reply.code(401).send({ chyba: NEPRIHLASEN });
  if (p.uzivatel.musi_zmenit_heslo) return reply.code(403).send({ chyba: NEJDRIV_HESLO });
  return undefined;
}

export const stavRoutes: FastifyPluginAsync = async (app) => {
  const stop = storage.start();
  const otevrena = new Set<FastifyReply['raw']>();
  app.addHook('preClose', async () => {
    for (const stream of otevrena) stream.end();
  });
  app.addHook('onClose', async () => { await stop(); });
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  app.get('/api/stav', { onRequest: requireUzivatel }, async (request, reply) => reply
    .header('Cache-Control', 'no-store')
    .send(snapshotProPohled(getSnapshot(), {
      uzivatel: request.uzivatel!, zamceno: false, revize_pohledu: prihlasenyZPozadavku(request)?.relace.revizePohledu,
    })));

  app.get('/api/udalosti', { onRequest: requireSpojeni }, (request, reply) => {
    const sluzba = sluzbaUctu()!;
    const token = tokenZCookie(request);
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    const pohled = (): Pohled | null => {
      const p = sluzba.prihlaseny(token);
      return p && !p.uzivatel.musi_zmenit_heslo ? {
        uzivatel: verejny(p.uzivatel), zamceno: p.relace.zamceno, revize_pohledu: p.relace.revizePohledu,
      } : null;
    };
    const send = () => {
      const p = pohled();
      if (!p) return void stream.end();
      writeFrame(stream, `event: snapshot\ndata: ${JSON.stringify(snapshotProPohled(getSnapshot(), p))}\n\n`);
    };
    const odberatel = { obnovit: send, zavrit: () => void stream.end() };
    const relace = sluzba.prihlaseny(token)?.relace;
    relace?.odberatele.add(odberatel);
    const zaznam: Spojeni = { stream, pohled };
    const off = onChange(send);
    // pojmenovaná událost, ne komentář: klient podle ní pozná potichu mrtvé spojení (hooks/useLive.ts)
    const ping = setInterval(() => {
      if (!pohled()) stream.end();
      else writeFrame(stream, 'event: ping\ndata: {}\n\n');
    }, 15_000);
    otevrena.add(stream);
    spojeni.add(zaznam);
    stream.once('close', () => {
      off();
      clearInterval(ping);
      relace?.odberatele.delete(odberatel);
      spojeni.delete(zaznam);
      otevrena.delete(stream);
    });
    send();
  });
};
