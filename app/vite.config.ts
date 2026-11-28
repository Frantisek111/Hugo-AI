import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const API_PORT = Number(process.env.HUGO_API_PORT ?? 8787);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
      '@client': fileURLToPath(new URL('./src/client', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Data aplikace klient nepotřebuje. Na Windows by sledování souboru, který server právě zapisuje
    // (první spuštění ze vzoru, ukládání), shodilo Vite chybou EBUSY a s ním celé `npm run dev`.
    watch: { ignored: ['**/data/**', '**/*.tmp', '**/.sim-tokeny.json'] },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${API_PORT}`,
        changeOrigin: false,
        // Když server spadne uprostřed odpovědi, proxy by spojení s prohlížečem nechala viset:
        // živé spojení (/api/udalosti) by dál vypadalo funkčně a naléhavá upozornění by tiše přestala chodit.
        configure: (proxy: any) => {
          proxy.on('proxyRes', (odpoved: any, _pozadavek: unknown, kProhlizeci: any) => {
            odpoved.on('close', () => {
              if (!odpoved.complete) kProhlizeci.destroy();
            });
          });
        },
      },
    },
  },
  test: { include: ['src/**/*.test.ts'] },
} as any);
