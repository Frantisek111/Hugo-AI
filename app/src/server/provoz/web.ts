import { createHash } from 'node:crypto';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { requireLocalRequest, sendApiError } from '../routes/stav.js';
import type { OverenyWeb } from './vydani.js';

const TYPY = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.svg', 'image/svg+xml'],
  ['.woff', 'font/woff'], ['.woff2', 'font/woff2'],
]);

// Cesty prohlížeče v client/App.tsx včetně starých odkazů na detail. Android v2 používá HashRouter.
function souborPro(cesta: string): string | undefined {
  if (cesta === '/' || cesta === '/index.html' ||
      /^\/(?:prehled|navstevy|rodice|historie|vysledky|dnes|upozorneni|prezentace)\/?$/.test(cesta) ||
      /^\/zarizeni(?:\/[a-z0-9-]+(?:\/[a-z0-9-]+)?)?\/?$/.test(cesta) ||
      /^\/nastaveni(?:\/(?:uzivatele|zaznam|integrace|uceni|hlas))?\/?$/.test(cesta)) return 'index.html';
  if (/^\/mobile-v2\/web(?:\/(?:index\.html)?)?$/.test(cesta)) return 'mobile-v2/web/index.html';
  if (/^\/(?:favicon|hugo-logo|hugo-logo-dark)\.svg$/.test(cesta) ||
      /^\/assets\/[a-zA-Z0-9_-]+\.(?:js|css|woff2?|svg)$/.test(cesta)) return cesta.slice(1);
}

function politika(html?: string): string {
  // Oba vstupy vybírají téma ještě před načtením Reactu. Prohlížeč sjednotí konce řádků na LF.
  const skript = html?.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  const tema = skript ? ` 'sha256-${createHash('sha256').update(skript.replace(/\r\n?/g, '\n')).digest('base64')}'` : '';
  return [
    "default-src 'none'", `script-src 'self'${tema}`, "style-src 'self' 'unsafe-inline'",
    "connect-src 'self'", "font-src 'self' data:", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
    "base-uri 'none'", "form-action 'self'", "frame-src 'none'", "frame-ancestors 'none'",
  ].join('; ');
}

export const webCentra: FastifyPluginAsync<{ web: OverenyWeb }> = async (app, { web }) => {
  // Každá instance má jedno ověřené vydání. Oba vstupy mohou mít odlišný skript pro volbu tématu.
  const politikyStranek = new Map<string, string>();
  const politikaZdroju = politika();
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('X-Frame-Options', 'DENY')
      .header('Referrer-Policy', 'no-referrer')
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
      .header('Cross-Origin-Resource-Policy', 'same-origin');
    requireLocalRequest(request);
  });

  app.get('/*', async (request, reply) => {
    const nenalezeno = () => reply.code(404).send({ chyba: 'Cesta neexistuje.' });
    // Seznam povolených cest pracuje s původním zápisem před dekódováním routerem.
    const jmeno = souborPro(request.url.split('?')[0]);
    if (!jmeno) return nenalezeno();
    const html = jmeno.endsWith('.html');
    const obsah = web.soubor(jmeno);
    if (!obsah?.length) {
      if (!html) return nenalezeno();
      return reply.code(503).type('text/plain; charset=utf-8').send('Web HUGO Centra není připravený. Ve složce app spusťte npm run build.');
    }
    let csp = politikaZdroju;
    if (html) {
      csp = politikyStranek.get(jmeno) ?? politika(obsah.toString('utf8'));
      politikyStranek.set(jmeno, csp);
    } else {
      reply.header('Cache-Control', 'private, max-age=3600');
    }
    reply.header('Content-Security-Policy', csp);
    return reply.type(TYPY.get(path.extname(jmeno))!).send(obsah);
  });
};
