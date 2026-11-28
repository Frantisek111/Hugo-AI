import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SouhrnDne, type UlozenaUdalost } from '../../shared/udalosti.js';
import { testovaciZarizeni } from '../events/testovaci-jadro.js';
import { dnesRoutes } from '../routes/dnes.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { denUdalosti, Statistiky } from '../statistiky.js';
import { getSnapshot, storage } from '../storage/index.js';
import { Souhrny } from './souhrn.js';

const day = '2026-11-27';
const cas = day + 'T10:01:42.000Z';
const base = { boot: 1, ts: Date.parse(cas), uptime_ms: 6000, zarizeni: 'hugo-01', cas, prijato: cas };
const first = { ...base, id: '1-2', seq: 2, typ: 'replika', kdo: 'dite', text: 'Chci maminku.', uroven: 'info' } as const;
const second = {
  ...base, id: '1-3', seq: 3, typ: 'replika', kdo: 'dite', text: 'Cítím se špatně.', uroven: 'dulezite',
} as const;

const validOutput = {
  content: [{ type: 'tool_use', name: 'ulozit_souhrn', input: {
    souhrn: 'Dítě chtělo maminku. Pak uvedlo, že se necítí dobře.',
    nalada: 'nervózní', co_pomohlo: [], temata: ['doprovod'],
  } }],
};

describe('denní souhrny a anonymní statistiky', () => {
  let folder: string;
  let file: string;
  const readTranscript = (): UlozenaUdalost[] => existsSync(file)
    ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    : [];

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'hugo-dnes-'));
    const directory = path.join(folder, 'udalosti', day);
    mkdirSync(directory, { recursive: true });
    file = path.join(directory, 'hugo-01.jsonl');
    writeFileSync(file, [first, second].map((row) => JSON.stringify(row)).join('\n') + '\n');
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(folder, { recursive: true, force: true });
  });

  it('opakuje neplatnou odpověď, přidá zdrojové citace a uloží výsledek', async () => {
    const create = vi.fn().mockResolvedValueOnce({ content: [] }).mockResolvedValue(validOutput);
    const service = new Souhrny({
      dataDir: folder, readTranscript, getKey: () => 'test-key', getClient: () => ({ messages: { create } }),
    });
    const value = SouhrnDne.parse(await service.refresh('hugo-01', day));
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0]).toMatchObject({
      model: 'claude-sonnet-5-5', tool_choice: { type: 'auto' }, tools: [{ strict: true }],
    });
    expect(value.dulezite_momenty.map(({ replika_id, uroven, citace }) => ({ replika_id, uroven, citace }))).toEqual([
      { replika_id: second.id, uroven: 'dulezite', citace: second.text },
      { replika_id: first.id, uroven: 'info', citace: first.text },
    ]);
    expect(service.state('hugo-01', day, true)).toMatchObject({ souhrn: value, generuje_se: false });
    expect(readFileSync(path.join(folder, 'souhrny', day, 'hugo-01.json'), 'utf8')).not.toContain('test-key');
    await service.refresh('hugo-01', day);
    expect(create).toHaveBeenCalledTimes(3);
  });

  it('sloučí konce rozhovoru do jednoho volání po pěti sekundách', async () => {
    vi.useFakeTimers();
    const create = vi.fn().mockResolvedValue(validOutput);
    const service = new Souhrny({
      dataDir: folder, readTranscript, getKey: () => 'test-key', getClient: () => ({ messages: { create } }),
    });
    service.schedule('hugo-01', cas);
    await vi.advanceTimersByTimeAsync(4000);
    service.schedule('hugo-01', cas);
    expect(service.state('hugo-01', day, true).generuje_se).toBe(true);
    await vi.advanceTimersByTimeAsync(4999);
    expect(create).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(service.state('hugo-01', day, true).souhrn).not.toBeNull();
  });

  it('po smazání přepisu nevrátí jeho rozpracovaný souhrn', async () => {
    let complete!: (value: typeof validOutput) => void;
    const response = new Promise<typeof validOutput>((resolve) => { complete = resolve; });
    const service = new Souhrny({
      dataDir: folder, readTranscript, getKey: () => 'test-key', getClient: () => ({ messages: { create: () => response } }),
    });
    const refresh = service.refresh('hugo-01', day);
    rmSync(file);
    service.cancel('hugo-01');
    complete(validOutput);
    await expect(refresh).rejects.toMatchObject({ statusCode: 409 });
    expect(service.state('hugo-01', day, false).souhrn).toBeNull();
  });

  it('neztratí nový konec rozhovoru při rozpracovaném souhrnu', async () => {
    vi.useFakeTimers();
    let complete!: (value: typeof validOutput) => void;
    const response = new Promise<typeof validOutput>((resolve) => { complete = resolve; });
    const create = vi.fn().mockReturnValueOnce(response).mockResolvedValue(validOutput);
    const service = new Souhrny({
      dataDir: folder, readTranscript, getKey: () => 'test-key', getClient: () => ({ messages: { create } }),
    });
    const active = service.refresh('hugo-01', day);
    service.schedule('hugo-01', cas);
    await vi.advanceTimersByTimeAsync(5000);
    expect(create).toHaveBeenCalledTimes(1);
    complete(validOutput);
    await active;
    expect(create).toHaveBeenCalledTimes(2);
    await service.refresh('hugo-01', day);
  });

  it('hlásí chybějící klíč česky, bez vytvoření klienta', async () => {
    const getClient = vi.fn();
    const service = new Souhrny({ dataDir: folder, readTranscript, getKey: () => '', getClient });
    await expect(service.refresh('hugo-01', day)).rejects.toMatchObject({ statusCode: 503 });
    expect(service.state('hugo-01', day, true).chyba).toContain('Doplňte klíč Anthropic');
    expect(getClient).not.toHaveBeenCalled();
  });

  it('počítá návštěvy, časy, odezvu a povýšení úrovně upozornění', () => {
    const store = new Statistiky(path.join(folder, 'statistiky'));
    const start: UlozenaUdalost = { ...base, id: '1-1', seq: 1, typ: 'rozhovor_start' };
    store.zaznamenej(start, 1);
    store.zaznamenej({ ...start, id: '1-2', seq: 2 }, 1);
    store.zaznamenej({ ...start, id: '1-3', seq: 3 }, 2);
    store.zaznamenej({ ...base, id: '1-4', seq: 4, typ: 'replika', kdo: 'hugo', text: 'Zůstaneme tady.', stt_ms: 100, claude_ms: 250 });
    store.zaznamenej({ ...base, id: '1-5', seq: 5, typ: 'rozhovor_konec', delka_s: 36, repliky: 4, duvod: 'ticho' });
    store.upozorneni({ id: 'test-alert', cas, uroven: 'dulezite' });
    store.upozorneni({ id: 'test-alert', cas, uroven: 'nalehave' });
    expect(store.pas(day)).toEqual({
      deti: 2, celkovy_cas_s: 36, upozorneni: { info: 0, dulezite: 0, nalehave: 1 }, prumerna_odezva_ms: 350,
    });
    expect(readFileSync(path.join(folder, 'statistiky', day + '.json'), 'utf8')).not.toMatch(/hugo-01|Zůstaneme tady|test-alert/);
  });

  it('řadí událost těsně po půlnoci do místního dne', () => {
    expect(denUdalosti(new Date(2026, 10, 27, 0, 5).toISOString())).toBe(day);
  });
});

it('Dnes vyžaduje relaci a vrací jen karty s dnešní aktivitou', async () => {
  // vlastní zařízení: datové soubory v data/ nejsou součástí repozitáře a ve vzoru žádní medvídci nejsou
  const spy = vi.spyOn(storage, 'getSnapshot').mockReturnValue({
    ...getSnapshot(), zarizeni: [testovaciZarizeni('hugo-01'), testovaciZarizeni('hugo-02')],
  });
  const app = Fastify();
  try {
    const ucty = testovaciUcty();
    await app.register(dnesRoutes, {
      getUpozorneni: () => [{
        id: 'alert-1', zarizeni: 'hugo-02', nazev_zarizeni: 'Hugo 02', umisteni: 'Pokoj 2',
        cas: new Date().toISOString(), uroven: 'dulezite', popis: 'Žádost o pomoc',
        citace: 'Potřebuju pomoc.', zdroj: 'medvidek', stav: 'nove', eskalovano: false, ponechat: false,
      }],
      nactiPrepis: (id) => id === 'hugo-01' ? [{ ...first, cas: new Date().toISOString() }] : [],
    });
    expect((await app.inject('/api/dnes')).statusCode).toBe(401);
    const allowed = await app.inject({ url: '/api/dnes', headers: ucty.hlavicky('spravce') });
    expect(allowed.statusCode).toBe(200);
    // sestra jiného oddělení nevidí karty ani čísla cizích zařízení
    const cizi = (await app.inject({ url: '/api/dnes', headers: ucty.hlavicky('sestra', ['Jiné oddělení']) })).json();
    expect(cizi).toMatchObject({ karty: [], pas: { deti: 0, upozorneni: { dulezite: 0 } } });
    expect(allowed.json()).toMatchObject({
      den: denUdalosti(), karty: [
        { zarizeni: 'hugo-01', repliky: 1 },
        { zarizeni: 'hugo-02', repliky: 0, upozorneni: [{ id: 'alert-1' }] },
      ],
    });
  } finally {
    spy.mockRestore();
    await app.close();
  }
});
