import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// stačí odběr a aktuální hodnota, React se tu nevykresluje
vi.mock('react', () => ({
  useSyncExternalStore: (odebirat: (l: () => void) => unknown, hodnota: () => unknown) => {
    odebirat(() => {});
    return hodnota();
  },
  useEffect: () => {},
  useRef: (current: unknown) => ({ current }),
}));

class FalesnyEventSource {
  static CLOSED = 2;
  static vsechny: FalesnyEventSource[] = [];
  readyState = 0;
  zavreno = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private posluchaci = new Map<string, (e: { data: string }) => void>();
  constructor(public url: string) { FalesnyEventSource.vsechny.push(this); }
  addEventListener(jmeno: string, h: (e: { data: string }) => void) { this.posluchaci.set(jmeno, h); }
  close() { this.zavreno = true; this.readyState = 2; }
  posli(jmeno: string, data: unknown = {}) { this.posluchaci.get(jmeno)?.({ data: JSON.stringify(data) }); }
}

const posledni = () => FalesnyEventSource.vsechny.at(-1)!;
let useLive: typeof import('./useLive').useLive;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  FalesnyEventSource.vsechny = [];
  vi.stubGlobal('EventSource', FalesnyEventSource);
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  ({ useLive } = await import('./useLive'));
  useLive();
  posledni().posli('snapshot', { zarizeni: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('hlídání živého spojení', () => {
  it('dokud chodí ping, spojení drží', async () => {
    for (let i = 0; i < 8; i++) {
      await vi.advanceTimersByTimeAsync(15_000);
      posledni().posli('ping');
    }
    expect(useLive().spojeni).toBe('pripojeno');
    expect(FalesnyEventSource.vsechny).toHaveLength(1);
  });

  // spojení umřelo potichu (Wi-Fi tabletu): prohlížeč žádnou chybu nehlásí
  it('po 35 s ticha ohlásí odpojení, staré spojení zavře a otevře nové', async () => {
    await vi.advanceTimersByTimeAsync(34_000);
    expect(useLive().spojeni).toBe('pripojeno');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(useLive().spojeni).toBe('odpojeno');
    expect(FalesnyEventSource.vsechny).toHaveLength(2);
    expect(FalesnyEventSource.vsechny[0].zavreno).toBe(true);
    expect(useLive().snapshot).not.toBeNull(); // poslední známá data zůstávají na obrazovce
  });

  it('po obnovení se vrátí do stavu připojeno', async () => {
    await vi.advanceTimersByTimeAsync(36_000);
    posledni().posli('snapshot', { zarizeni: [] });
    expect(useLive().spojeni).toBe('pripojeno');
  });

  it('když ani nové spojení nic nepošle, zkouší to dál', async () => {
    await vi.advanceTimersByTimeAsync(36_000);
    await vi.advanceTimersByTimeAsync(35_000);
    expect(FalesnyEventSource.vsechny).toHaveLength(3);
    expect(useLive().spojeni).toBe('odpojeno');
  });

  it('po trvale zavřeném spojení nevznikne víc než jedno nové', async () => {
    posledni().readyState = FalesnyEventSource.CLOSED;
    posledni().onerror!();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(FalesnyEventSource.vsechny).toHaveLength(2);
    posledni().posli('snapshot', { zarizeni: [] });
    await vi.advanceTimersByTimeAsync(33_000); // 36 s od uzavření: hlídač starého spojení už nesmí zasáhnout
    expect(FalesnyEventSource.vsechny).toHaveLength(2);
    expect(useLive().spojeni).toBe('pripojeno');
  });
});
