import { resolveConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pristupPresProxy } from '../../vite.config';

describe('vývojový server UI', () => {
  // Bez toho Vite na Windows padá (EBUSY), když server zrovna vytváří nebo ukládá data/*.yaml,
  // a `npm run dev` (concurrently -k) s ním ukončí i server aplikace.
  it('nesleduje datovou složku ani dočasné soubory', async () => {
    const config = await resolveConfig({ configFile: 'vite.config.ts' }, 'serve');
    const data = fileURLToPath(new URL('../../data', import.meta.url)).replaceAll('\\', '/');
    const vysledky = fileURLToPath(new URL('../../e2e/vysledky', import.meta.url)).replaceAll('\\', '/');
    expect(config.server.watch?.ignored).toEqual(expect.arrayContaining([data, `${data}/**`, vysledky, `${vysledky}/**`, '**/*.tmp']));
    expect(config.server.watch?.ignored).not.toContain('**/data/**');
  });

  it('přes proxy rozliší místní aplikaci a telefon podle spojení i adresy centra', () => {
    const centrum = '192.168.1.50';
    const telefon = '192.168.1.60';
    expect(pristupPresProxy('localhost:5173', '::1', '::1', false)).toBe(true);
    expect(pristupPresProxy('127.0.0.1:5173', '::ffff:127.0.0.1', '127.0.0.1', false)).toBe(true);
    expect(pristupPresProxy(centrum + ':5173', telefon, centrum, true)).toBe(true);
    expect(pristupPresProxy(centrum, telefon, centrum, false)).toBe(false);
    for (const host of ['localhost:5173', '127.0.0.1', '[::1]:5173', '192.168.1.52:5173', '']) {
      expect(pristupPresProxy(host, telefon, centrum, true)).toBe(false);
    }
  });
});
