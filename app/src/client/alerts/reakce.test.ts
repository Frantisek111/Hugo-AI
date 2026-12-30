import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/schema';
import type { Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { nastavitPohled } from '../ucty/pohled';
import { odpovedet, odpovidaVyreseni, stejnaRevize, useReakce } from './reakce';

const puvodni = 'a'.repeat(64);
const dalsi = 'b'.repeat(64);
let zive: { id: string; revize_vyreseni?: string }[];
let zamceno: boolean;
vi.mock('../hooks/useLive', () => ({
  aktualniZiveUdaje: () => ({ snapshot: { upozorneni: zive, zamceno, revize_pohledu: 'a' }, spojeni: 'pripojeno' }),
}));

vi.mock('react', () => ({
  useCallback: (f: unknown) => f,
  useSyncExternalStore: (_odber: unknown, cist: () => unknown) => cist(),
}));
vi.mock('../ucty/ucet', async () => {
  const { revizePohledu } = await import('../ucty/pohled');
  return { useUcet: () => ({ revizePohledu: revizePohledu(), zamceno }) };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout });
  nastavitPohled('a');
  zive = [{ id: 'volani', revize_vyreseni: puvodni }];
  zamceno = false;
});

afterEach(() => {
  nastavitPohled(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('kontrola vyřešení v Centru i v telefonu', () => {
  const u: Upozorneni = {
    id: 'a', zarizeni: 'bruno', nazev_zarizeni: 'Bruno', umisteni: 'Odběry', cas: '', stav: 'prevzato',
    uroven: 'nalehave', popis: '', citace: '', zdroj: 'medvidek', volat: true, eskalovano: false,
    ponechat: false, revize_vyreseni: puvodni,
  };
  const snimek = (upozorneni: Upozorneni[]) => ({
    spojeni: 'pripojeno' as const, snapshot: { ...({ upozorneni } as Snapshot), revize_pohledu: 'a' },
  });

  it('porovnává číslo, stav a úplnou platnou revizi', () => {
    expect(stejnaRevize(u, { ...u, ponechat: true })).toBe(true);
    expect(stejnaRevize(u)).toBe(false);
    expect(stejnaRevize(u, { ...u, id: 'b' })).toBe(false);
    expect(stejnaRevize(u, { ...u, stav: 'jde' })).toBe(false);
    expect(stejnaRevize(u, { ...u, revize_vyreseni: dalsi })).toBe(false);
    for (const revize_vyreseni of [undefined, '', puvodni.slice(1), puvodni.toUpperCase()]) {
      const vadne = { ...u, revize_vyreseni };
      expect(stejnaRevize(vadne, vadne)).toBe(false);
    }
  });

  it('vyžaduje živý odemčený pohled téhož účtu, i když historie dosud obsahuje starý záznam', () => {
    const stav = snimek([u]);
    expect(odpovidaVyreseni(u, 'a', stav)).toBe(true);
    expect(odpovidaVyreseni(u, 'b', stav)).toBe(false);
    expect(odpovidaVyreseni(u, undefined, stav)).toBe(false);
    expect(odpovidaVyreseni(u, 'a', { ...stav, spojeni: 'odpojeno' })).toBe(false);
    expect(odpovidaVyreseni(u, 'a', { ...stav, snapshot: null })).toBe(false);
    expect(odpovidaVyreseni(u, 'a', { ...stav, snapshot: { ...stav.snapshot, zamceno: true } })).toBe(false);
    expect(odpovidaVyreseni(u, 'a', snimek([{ ...u, revize_vyreseni: dalsi }]))).toBe(false);
  });

  it('v samotné historii dovolí staré převzetí, nikdy živé ani naléhavé přivolání', () => {
    expect(odpovidaVyreseni(u, 'a', snimek([]))).toBe(false);
    expect(odpovidaVyreseni({ ...u, volat: false }, 'a', snimek([]))).toBe(true);
    const prosba: Upozorneni = { ...u, uroven: 'info', prosba: true };
    expect(odpovidaVyreseni(prosba, 'a', snimek([]))).toBe(true);
    expect(odpovidaVyreseni({ ...prosba, stav: 'jde' }, 'a', snimek([]))).toBe(false);
    expect(odpovidaVyreseni(prosba, 'a', snimek([{ ...prosba, revize_vyreseni: dalsi }]))).toBe(false);
  });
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
    const odeslano = odpovedet('a', 'volani', 'vyreseno', 'pozorování', puvodni);
    nastavitPohled('b');
    expect(await odeslano).toBe(false);
    expect(await odpovedet('a', 'volani', 'vyreseno', 'jiná poznámka', puvodni)).toBe(false);
    expect(poslat).toHaveBeenCalledOnce();
    expect(useReakce('volani', 'vyreseno', puvodni)).toBeUndefined();
    nastavitPohled('a');
    expect(useReakce('volani', 'vyreseno', puvodni)).toBeUndefined();
  });

  it('nepropojí čekání a opožděnou chybu se změněnou zprávou pod stejným číslem', async () => {
    let odmitnout!: (e: Error) => void;
    const ceka = new Promise<never>((_, ne) => { odmitnout = ne; });
    const poslat = vi.spyOn(api, 'vyreseno').mockReturnValueOnce(ceka);
    const odeslano = odpovedet('a', 'volani', 'vyreseno', 'první', puvodni);
    expect(poslat).toHaveBeenCalledWith('volani', 'první', puvodni);
    expect(useReakce('volani', 'vyreseno', puvodni)).toEqual({ ceka: true });
    expect(await odpovedet('a', 'volani', 'vyreseno', 'další', puvodni)).toBe(false);
    zive = [{ id: 'volani', revize_vyreseni: dalsi }];
    expect(useReakce('volani', 'vyreseno', dalsi)).toBeUndefined();
    odmitnout(new ApiChyba(409, { chyba: 'Upozornění už bylo vyřešeno.' }));
    expect(await odeslano).toBe(false);
    expect(useReakce('volani', 'vyreseno', puvodni)).toBeUndefined();
    expect(useReakce('volani', 'vyreseno', dalsi)).toBeUndefined();
    await expect(odpovedet('a', 'volani', 'vyreseno', 'stará', puvodni)).rejects.toMatchObject({ status: 409 });
    expect(poslat).toHaveBeenCalledOnce();
  });

  it.each(['zámek', 'změna', 'zmizení'])('staré potvrzení nepovažuje za úspěch po změně (%s)', async (co) => {
    vi.spyOn(api, 'vyreseno').mockImplementationOnce(async (): Promise<Upozorneni> => {
      if (co === 'zámek') zamceno = true;
      else if (co === 'zmizení') zive = [];
      else zive = [{ id: 'volani', revize_vyreseni: dalsi }];
      return {
        id: 'volani', stav: 'vyreseno', zarizeni: 'bruno', nazev_zarizeni: 'Bruno', umisteni: 'Odběry', cas: '',
        popis: '', citace: '', zdroj: 'medvidek', uroven: 'info', eskalovano: false, ponechat: false,
      };
    });
    expect(await odpovedet('a', 'volani', 'vyreseno', undefined, puvodni)).toBe(false);
    expect(useReakce('volani', 'vyreseno', puvodni)).toBeUndefined();
  });
});
