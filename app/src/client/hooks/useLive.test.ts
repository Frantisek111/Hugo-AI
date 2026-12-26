import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// stačí odběr a aktuální hodnota, React se tu nevykresluje
vi.mock('react', () => ({
  useSyncExternalStore: (odebirat: (l: () => void) => unknown, hodnota: () => unknown) => {
    odebirat(() => {});
    return hodnota();
  },
  useEffect: (f: () => void) => f(),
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
  it('po výpadku nabídne akce až po novém snímku, otevření a ping nestačí', async () => {
    const s = posledni();
    s.onerror!();
    expect(useLive().spojeni).toBe('pripojuji');
    s.onopen!();
    s.posli('ping');
    expect(useLive()).toEqual({ snapshot: { zarizeni: [] }, spojeni: 'pripojuji' });
    s.posli('snapshot', { zarizeni: ['hugo-01'] });
    expect(useLive()).toEqual({ snapshot: { zarizeni: ['hugo-01'] }, spojeni: 'pripojeno' });
  });

  it('pokud chodí jen ping, vyžádá si snímek novým připojením', async () => {
    const s = posledni();
    s.onerror!();
    s.onopen!();
    await vi.advanceTimersByTimeAsync(25_000);
    s.posli('ping');
    await vi.advanceTimersByTimeAsync(11_000);
    expect(s.zavreno).toBe(true);
    expect(useLive().spojeni).toBe('odpojeno');
  });

  it('po změně účtu ignoruje zprávy, chyby i ping z původního zdroje', async () => {
    const { resetLive, useSseEvent, nastavitNaKonecSpojeni } = await import('./useLive');
    const stary = posledni();
    const konec = vi.fn();
    const udalost = vi.fn();
    nastavitNaKonecSpojeni(konec);
    useSseEvent('upozorneni', udalost);
    resetLive();
    const novy = posledni();
    expect(stary.zavreno).toBe(true);
    expect(useLive().snapshot).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    stary.onopen!();
    stary.posli('ping');
    stary.posli('snapshot', { zarizeni: ['stare'] });
    expect(useLive()).toEqual({ snapshot: null, spojeni: 'pripojuji' });
    novy.posli('snapshot', { zarizeni: ['nove'] });
    novy.posli('upozorneni', { id: 'nove' });
    await vi.advanceTimersByTimeAsync(5000);
    stary.posli('upozorneni', { id: 'stare' });
    stary.posli('snapshot', { zarizeni: ['stare'] });
    stary.onerror!();
    stary.posli('ping');
    expect(konec).not.toHaveBeenCalled();
    expect(udalost.mock.calls).toEqual([[{ id: 'nove' }]]);
    expect(useLive().snapshot?.zarizeni).toEqual(['nove']);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(novy.zavreno).toBe(true); // pozdní ping neprodloužil nový časovač
  });

  it('na zámku přijímá jen zamčený pohled a jeho přivolání až do ověřeného odemčení', async () => {
    const { resetLive, useSseEvent, nastavitNaKonecSpojeni } = await import('./useLive');
    const overit = vi.fn();
    nastavitNaKonecSpojeni(overit);
    const zpravy = vi.fn();
    useSseEvent('upozorneni', zpravy);
    useSseEvent('rozhovor', zpravy);
    const stary = posledni();
    resetLive('zamceno');
    stary.posli('snapshot', { zamceno: false });
    posledni().posli('snapshot', { zamceno: false });
    posledni().posli('snapshot', { zamceno: false });
    expect(overit).toHaveBeenCalledOnce();
    expect(useLive().snapshot).toBeNull();
    posledni().posli('snapshot', { zamceno: true });
    posledni().posli('upozorneni', { volat: true, citace: '' });
    posledni().posli('rozhovor', { zarizeni: 'hugo-01' });
    posledni().posli('snapshot', { zamceno: false });
    posledni().posli('upozorneni', { citace: 'soukromá' });
    expect(useLive().snapshot).toEqual({ zamceno: true });
    expect(zpravy.mock.calls).toEqual([[{ volat: true, citace: '' }]]);
    resetLive();
    posledni().posli('snapshot', { zamceno: false });
    expect(useLive().snapshot?.zamceno).toBe(false);
  });

  it('po odhlášení staré časovače ani zbývající odběratelé spojení nevrátí', async () => {
    const { resetLive } = await import('./useLive');
    const stary = posledni();
    stary.onerror!();
    stary.readyState = FalesnyEventSource.CLOSED;
    stary.onerror!();
    resetLive('odhlasen');
    expect(useLive().snapshot).toBeNull();
    stary.posli('snapshot', { zarizeni: ['stare'] });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(useLive()).toEqual({ snapshot: null, spojeni: 'pripojuji' });
    expect(FalesnyEventSource.vsechny).toHaveLength(1);
    resetLive();
    expect(FalesnyEventSource.vsechny).toHaveLength(2);
  });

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
