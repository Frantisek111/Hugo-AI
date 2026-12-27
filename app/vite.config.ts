import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { parse } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sestavitVydani } from './src/server/provoz/vydani.js';

function nastaveni() {
  try {
    return parse(readFileSync(process.env.HUGO_ENV_FILE || new URL('./.env', import.meta.url)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return {};
  }
}

// Vitest načítá konfiguraci ještě před přípravou jednotlivých testů.
const testy = Boolean(process.env.VITEST);
const env: Record<string, string | undefined> = testy ? {} : nastaveni();
const API_PORT = Number(process.env.HUGO_API_PORT ?? env.HUGO_API_PORT ?? 8787);
const mobil = ['1', 'true', 'ano'].includes((env.HUGO_MOBIL ?? process.env.HUGO_MOBIL ?? '').trim().toLowerCase());
const cesta = (soubor: string) => fileURLToPath(new URL(soubor, import.meta.url));
const data = cesta('./data').replaceAll('\\', '/');
const vysledky = cesta('./e2e/vysledky').replaceAll('\\', '/');

/** API vidí jako protějšek proxy. Místní adresu smí použít jen požadavek z tohoto počítače. */
export function pristupPresProxy(host: string, protistrana: string | undefined, mistni: string | undefined, mobilni: boolean): boolean {
  const odkud = protistrana?.replace(/^::ffff:/, '');
  if (odkud === '127.0.0.1' || odkud === '::1') return true;
  const adresa = mistni?.replace(/^::ffff:/, '');
  return Boolean(mobilni && odkud && adresa && adresa !== '127.0.0.1' && adresa !== '::1'
    && host.replace(/:\d+$/, '') === adresa);
}

export default defineConfig({
  plugins: [react(), {
    name: 'hugo-vydani',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      if (!dir) throw new Error('Chybí výstupní složka webu Centra.');
      const vydani = sestavitVydani(dir, Object.keys(bundle));
      writeFileSync(path.join(dir, 'vydani.json'), JSON.stringify(vydani) + '\n', { flag: 'wx' });
    },
  }],
  // Vite jinak samo vyhledává .env a .env.local v kořeni aplikace.
  envDir: testy ? cesta('./src/testy') : undefined,
  build: {
    rollupOptions: { input: [cesta('./index.html'), cesta('./mobile-v2/web/index.html')] },
  },
  resolve: {
    alias: {
      '@shared': cesta('./src/shared'),
      '@client': cesta('./src/client'),
    },
  },
  server: {
    host: mobil ? '0.0.0.0' : '127.0.0.1',
    port: 5173,
    strictPort: true,
    cors: false,
    // Na web patří jen oba klienti. Zejména data/, server, zálohy a soubory pro podpis APK jsou soukromé.
    fs: { allow: ['./index.html', './src/client', './src/shared', './mobile-v2/web', './public', './node_modules'].map(cesta) },
    // Data aplikace klient nepotřebuje. Na Windows by sledování souboru, který server právě zapisuje
    // (první spuštění ze vzoru, ukládání), shodilo Vite chybou EBUSY a s ním celé `npm run dev`.
    // Jen data tohoto balíčku. I samotný projekt může ležet v nadřazené složce jménem data.
    // HTML uložené v záznamu Playwrightu by během testu obnovilo stránku se zadanými údaji.
    watch: { ignored: [data, `${data}/**`, vysledky, `${vysledky}/**`, '**/*.tmp', '**/.sim-tokeny.json'] },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${API_PORT}`,
        changeOrigin: false,
        bypass(req) {
          if (!pristupPresProxy(req.headers.host ?? '', req.socket.remoteAddress, req.socket.localAddress, mobil)) return false;
        },
        // Když server spadne uprostřed odpovědi, proxy by spojení s prohlížečem nechala viset:
        // živé spojení (/api/udalosti) by dál vypadalo funkčně a naléhavá upozornění by tiše přestala chodit.
        configure: (proxy) => {
          proxy.on('proxyRes', (odpoved, _pozadavek, kProhlizeci) => {
            odpoved.on('close', () => {
              if (!odpoved.complete) kProhlizeci.destroy();
            });
          });
        },
      },
    },
  },
  test: { include: ['src/**/*.test.ts'], setupFiles: ['./src/testy/prostredi.ts'] },
});
