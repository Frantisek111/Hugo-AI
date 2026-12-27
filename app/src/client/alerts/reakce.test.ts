import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiChyba } from '../api';
import { nastavitPohled } from '../ucty/pohled';
import { odpovedet, useReakce } from './reakce';

vi.mock('react', () => ({
  useCallback: (f: unknown) => f,
  useSyncExternalStore: (_odber: unknown, cist: () => unknown) => cist(),
}));
vi.mock('../ucty/ucet', async () => {
  const { revizePohledu } = await import('../ucty/pohled');
  return { useUcet: () => ({ revizePohledu: revizePohledu() }) };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout });
  nastavitPohled('a');
});

afterEach(() => {
  nastavitPohled(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('odezva u přivolání', () => {
  it('při výměně okna na další stisk neodešle druhé převzetí', async () => {
    let odmitnout!: (e: Error) => void;
    const ceka = new Promise<never>((_, ne) => { odmitnout = ne; });
    const poslat = vi.spyOn(api, 'jduTam').mockReturnValueOnce(ceka);
    const prvni = odpovedet('a', 'volani-1', 'jdu');
    expect(useReakce('volani-1', 'jdu')).toEqual({ ceka: true });
    expect(await odpovedet('a', 'volani-1', 'jdu')).toBe(false);
    expect(poslat).toHaveBeenCalledOnce();
    odmitnout(new ApiChyba(409, { chyba: 'Upozornění už bylo převzato.' }));
    await expect(prvni).rejects.toMatchObject({ status: 409 });
    expect(useReakce('volani-1', 'jdu')).toEqual({ ceka: false, chyba: 'Upozornění už bylo převzato.' });
    expect(useReakce('volani-1', 'vyreseno')).toBeUndefined();
    expect(useReakce('volani-2', 'jdu')).toBeUndefined();
    nastavitPohled('b');
    expect(useReakce('volani-1', 'jdu')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(30_000);
    nastavitPohled('a');
    expect(useReakce('volani-1', 'jdu')).toBeUndefined();
  });

  it('jiný pohled nesmí odeslat starou poznámku ani převzít opožděnou odpověď', async () => {
    const poslat = vi.spyOn(api, 'vyreseno').mockRejectedValueOnce(new Error('opožděná odpověď'));
    const odeslano = odpovedet('a', 'volani', 'vyreseno', 'pozorování');
    nastavitPohled('b');
    expect(await odeslano).toBe(false);
    expect(await odpovedet('a', 'volani', 'vyreseno', 'jiná poznámka')).toBe(false);
    expect(poslat).toHaveBeenCalledOnce();
    expect(useReakce('volani', 'vyreseno')).toBeUndefined();
    nastavitPohled('a');
    expect(useReakce('volani', 'vyreseno')).toBeUndefined();
  });
});
