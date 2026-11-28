import { resolveConfig } from 'vite';
import { describe, expect, it } from 'vitest';

describe('vývojový server UI', () => {
  // Bez toho Vite na Windows padá (EBUSY), když server zrovna vytváří nebo ukládá data/*.yaml,
  // a `npm run dev` (concurrently -k) s ním ukončí i server aplikace.
  it('nesleduje datovou složku ani dočasné soubory', async () => {
    const config = await resolveConfig({ configFile: 'vite.config.ts' }, 'serve');
    expect(config.server.watch?.ignored).toEqual(expect.arrayContaining(['**/data/**', '**/*.tmp']));
  });
});
