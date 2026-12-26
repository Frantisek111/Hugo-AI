import { describe, expect, it, vi } from 'vitest';
import type { Device, Snapshot } from '@shared/schema';
import type { SpojeniZarizeni } from '@shared/udalosti';
import { pohledZarizeni } from './zarizeni';
import { api } from '../api';
import { cilAktualizace, najitVerzi, platiCile, zivyPrehled, type Vyber } from './firmware';

const soubor = { soubor: 'Hugo.bin', sha256: 'a'.repeat(64), md5: 'c'.repeat(32), velikost: 123, nahrano: '2026-12-01T10:01:00Z' };
const revize = '8e7ae6da-ef01-416f-a94b-c44beb2c36dd';
function pohled(id: string, spojeni: Partial<SpojeniZarizeni> = {}, device: Partial<Device> = {}) {
  const d = { id, mac: '02:48:55:47:4F:0' + id, nazev: 'Hugo ' + id, umisteni: 'Pokoj 1', oddeleni: 'Odběry', ...device } as Device;
  const s = { pripojeno: true, v_rozhovoru: false, stav: 'klid', fw: '1.0', ota_revize: revize, ...spojeni } as SpojeniZarizeni;
  return pohledZarizeni(d, { spojeni: { [id]: s } });
}
const prvni = pohled('1');
const druhy = pohled('2');
const davka: Vyber = { druh: 'davka', soubor, cile: [cilAktualizace(prvni)!, cilAktualizace(druhy)!] };

describe('časový limit jednotlivých požadavků', () => {
  it('přeruší čtení, nahrání, smazání i příkaz bez opakování a ignoruje pozdní odpověď', async () => {
    vi.useFakeTimers();
    const odpoved = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((resolve) => {
      setTimeout(() => resolve(Response.json({ ok: true })), 20_000);
    }));
    vi.stubGlobal('fetch', odpoved);
    try {
      const { mac, ota_revize } = davka.cile[0];
      const pozadavky = [
        api.firmwarePrehled(), api.firmwareNahrat(new File(['test'], 'Hugo.bin')),
        api.firmwareSmazat(soubor.soubor, soubor.sha256),
        api.aktualizovat('1', { mac, ota_revize, soubor: soubor.soubor, sha256: soubor.sha256 }),
      ];
      const odmitnute = pozadavky.map((p) => expect(p).rejects.toMatchObject({ status: 408, message: expect.stringContaining('včas') }));
      await vi.advanceTimersByTimeAsync(15_000);
      await Promise.all(odmitnute);
      for (const [, init] of odpoved.mock.calls) expect(init.signal?.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(odpoved).toHaveBeenCalledTimes(4);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe('volba souboru z přehledu', () => {
  it('při stejném názvu a MD5 nikdy nepřevezme jinou verzi', () => {
    expect(najitVerzi([{ ...soubor }], soubor)).toBe(soubor);
    expect(najitVerzi([{ ...soubor, sha256: 'd'.repeat(64) }], soubor)).toBeNull();
    expect(najitVerzi([{ ...soubor, soubor: 'Jiny.bin' }], soubor)).toBeNull();
    expect(najitVerzi([soubor, soubor], soubor)).toBeNull();
    expect(najitVerzi([], soubor)).toBeNull();
    expect(najitVerzi([soubor], null)).toBeNull();
  });
  it.each([undefined, '', '0'.repeat(63), 'z'.repeat(64), '1'.repeat(65)])('odmítne neúplný otisk %s', (sha256) => {
    const s = { ...soubor, sha256 } as typeof soubor; // neúplná odpověď staršího serveru
    expect(najitVerzi([s], s)).toBeNull();
  });
});

describe('přístup a cíle aktualizace', () => {
  it('vyžaduje odemčený přístup správce a živý snímek s návštěvami a spojením', () => {
    const s = { navstevy: {}, spojeni: {} } as Snapshot;
    expect(zivyPrehled(s, true, true)).toBe(true);
    expect(zivyPrehled(s, false, true)).toBe(false);
    expect(zivyPrehled(s, true, false)).toBe(false);
    for (const zmena of [{ zamceno: true }, { navstevy: undefined }, { spojeni: undefined }]) {
      expect(zivyPrehled({ ...s, ...zmena }, true, true)).toBe(false);
    }
    expect(zivyPrehled(null, true, true)).toBe(false);
  });

  it.each<Partial<SpojeniZarizeni>>([
    { pripojeno: false }, { stav: 'chyba' }, { stav: 'wifi' }, { stav: 'start' }, { stav: null },
    { v_rozhovoru: true }, { v_rozhovoru: undefined }, { stav: 'mluví' }, { stav: 'poslouchá' }, { stav: 'přemýšlí' },
    { nepotvrzeno: 'ota' }, { nepotvrzeno: 'vydat' }, { nepotvrzeno: 'vratit' }, { nepotvrzeno: 'odparovat' },
    { ota_revize: undefined }, { ota_revize: 'bez-revize' }, { ota_revize: '00000000-0000-0000-0000-000000000000' },
  ])('vyřadí nezpůsobilý stav %o', (s) => {
    expect(cilAktualizace(pohled('1', s))).toBeNull();
  });

  it('odmítne nesprávné párování, aktivní návštěvu i údaje po vydání', () => {
    for (const d of [{ mac: '' }, { mac: 'a' }, { CHILD_NAME: 'Anička' }, { CHILD_AGE: '7' }, { pas: true }, { pamet: ['A'] }]) {
      expect(cilAktualizace(pohled('1', {}, d))).toBeNull();
    }
    expect(cilAktualizace({ ...prvni, navstevaId: 'n' })).toBeNull();
    expect(cilAktualizace(prvni)).toEqual({
      id: '1', mac: prvni.device.mac, nazev: 'Hugo 1', umisteni: 'Pokoj 1', oddeleni: 'Odběry', fw: '1.0', ota_revize: revize,
    });
  });

  it('zachová původní cíle přes běžné změny signálu i přeuspořádání seznamu', () => {
    expect(platiCile(davka, [druhy, pohled('1', { rssi: -30, posledni_kontakt: '2026-12-01T10:03:00Z' })], 0)).toBe(true);
    expect(platiCile(davka, [pohled('1', { nepotvrzeno: 'ota' }), druhy], 1)).toBe(true);
    expect(platiCile({ druh: 'jeden', soubor, cile: [davka.cile[0]] }, [druhy, prvni], 0)).toBe(true);
  });

  it('zastaví dávku při změně zbývajícího cíle, zápůjčce domů i po příchodu dalšího cíle', () => {
    for (const zmena of [
      pohled('2', { ota_revize: '3859e7ea-b3b2-48d3-9148-d4000d16359c' }), pohled('2', { fw: '2' }),
      pohled('2', {}, { mac: '02:48:55:47:4F:05' }), pohled('2', {}, { nazev: 'Jiný' }),
      pohled('2', {}, { oddeleni: 'RTG' }), pohled('2', {}, { umisteni: 'Pokoj 2' }), pohled('2', { stav: 'mluví' }),
    ]) expect(platiCile(davka, [prvni, zmena], 1)).toBe(false);
    // Centrum při zápůjčce domů vynechá medvídka z přehledu oddělení.
    expect(platiCile(davka, [prvni], 1)).toBe(false);
    expect(platiCile(davka, [pohled('1', {}, { mac: '02:48:55:47:4F:05' }), druhy], 1)).toBe(false);
    expect(platiCile(davka, [prvni, druhy, pohled('3', { pripojeno: false }, { mac: druhy.device.mac })], 1)).toBe(false);
    expect(platiCile(davka, [prvni, druhy, pohled('3')], 1)).toBe(false);
  });
});
