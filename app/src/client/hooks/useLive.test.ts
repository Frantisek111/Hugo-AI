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

const medvidek = (id: string) => ({ id, nazev: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 1' });
const vychozi = { zarizeni: [], nastaveni: { oddeleni: ['Odběry'] }, upozorneni: [], zamceno: false };
const zamceny = { ...vychozi, zamceno: true };
const volani = {
  id: 'nove', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'Pokoj 1', cas: '2026-01-02T03:04:05Z',
  uroven: 'nalehave', popis: '', citace: '', zdroj: 'medvidek', stav: 'nove', volat: true, eskalovano: false, ponechat: false,
};
const zprava = { akce: 'nove', upozorneni: volani };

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
  posli(jmeno: string, data: unknown = {}) { this.radek(jmeno, JSON.stringify(data)); }
  radek(jmeno: string, data: string) { this.posluchaci.get(jmeno)?.({ data }); }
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
  posledni().posli('snapshot', vychozi);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('hlídání živého spojení', () => {
  it('při jiné revizi ukončí spojení i u poškozeného snímku', async () => {
    const { nastavitNaKonecSpojeni } = await import('./useLive');
    const overit = vi.fn();
    nastavitNaKonecSpojeni(overit);
    posledni().posli('snapshot', vychozi);
    posledni().posli('snapshot', { revize_pohledu: '00000000-0000-4000-8000-000000000002', upozorneni: null });
    expect(overit).toHaveBeenCalledWith('jinyPohled');
    expect(useLive().snapshot).toBeNull();
    expect(posledni().zavreno).toBe(true);
  });

  it.each([undefined, '00000000-0000-4000-8000-000000000002'])('nepřijme pohled jiného účtu ani po obnovení spojení (%s)', async (jiny) => {
    const { nastavitNaKonecSpojeni, resetLive, useSseEvent } = await import('./useLive');
    const { nastavitPohled } = await import('../ucty/pohled');
    const revize = '00000000-0000-4000-8000-000000000001';
    const overit = vi.fn();
    const hlaseni = vi.fn();
    nastavitPohled(revize);
    nastavitNaKonecSpojeni(overit);
    useSseEvent('upozorneni', hlaseni);
    posledni().posli('snapshot', { ...vychozi, revize_pohledu: revize });
    expect(useLive().spojeni).toBe('pripojeno');
    posledni().radek('snapshot', '{');
    await vi.advanceTimersByTimeAsync(3000);
    const novy = posledni();
    novy.posli('snapshot', { ...zamceny, revize_pohledu: jiny, upozorneni: [volani] });
    novy.posli('upozorneni', zprava);
    expect(overit).toHaveBeenLastCalledWith('jinyPohled');
    expect(useLive().snapshot).toBeNull();
    expect(hlaseni).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(posledni()).toBe(novy);
    expect(novy.zavreno).toBe(true);
    nastavitPohled(jiny);
    resetLive('zamceno');
    posledni().posli('snapshot', { ...zamceny, revize_pohledu: jiny });
    expect(useLive().spojeni).toBe('pripojeno');
  });

  it.each([
    ['neúplný zápis', '{'],
    ['chybějící přivolání', JSON.stringify({ ...vychozi, upozorneni: undefined })],
    ['neplatný seznam zařízení', JSON.stringify({ ...vychozi, zarizeni: [null] })],
    ['věk místo textu', JSON.stringify({ ...vychozi, zarizeni: [{ ...medvidek('hugo-01'), CHILD_AGE: 6 }], upozorneni: [volani] })],
    ['neplatné jméno', JSON.stringify({ ...vychozi, zarizeni: [{ ...medvidek('hugo-01'), CHILD_NAME: {} }], upozorneni: [volani] })],
    ['duplicitní medvídek', JSON.stringify({ ...vychozi, zarizeni: [medvidek('aa'), medvidek('aa')] })],
    ['chybějící oddělení', JSON.stringify({ ...vychozi, nastaveni: {} })],
    ['nejasné spojení', JSON.stringify({ ...vychozi, spojeni: { aa: { pripojeno: 'false' } } })],
    ['návštěva jiného zařízení', JSON.stringify({ ...vychozi, navstevy: { aa: { id: 'n', zarizeni: 'bb' } } })],
    ['duplicitní přivolání', JSON.stringify({ ...vychozi, upozorneni: [volani, volani] })],
    ['prázdný identifikátor', JSON.stringify({ ...vychozi, upozorneni: [{ ...volani, id: ' ' }] })],
    ['neznámý stav', JSON.stringify({ ...vychozi, upozorneni: [{ ...volani, stav: 'hotovo' }] })],
    ['neplatný příznak', JSON.stringify({ ...vychozi, upozorneni: [{ ...volani, volat: 'ne' }] })],
  ])('při chybě snímku zachová přivolání a žádá celý nový snímek (%s)', async (_, data) => {
    const { vypadek, nastavitNaKonecSpojeni } = await import('./useLive');
    const overit = vi.fn();
    nastavitNaKonecSpojeni(overit);
    const zdroj = posledni();
    zdroj.posli('snapshot', { ...vychozi, upozorneni: [volani] });
    const pred = useLive().snapshot;
    expect(pred?.upozorneni).toEqual([volani]);
    zdroj.radek('snapshot', data);
    zdroj.posli('ping');
    zdroj.posli('snapshot', vychozi);
    expect(zdroj.zavreno).toBe(true);
    expect(overit).toHaveBeenCalledOnce();
    expect(useLive().snapshot).toBe(pred);
    expect(vypadek(useLive())).toBe(true);
    await vi.advanceTimersByTimeAsync(2999);
    expect(posledni()).toBe(zdroj);
    await vi.advanceTimersByTimeAsync(1);
    expect(posledni()).not.toBe(zdroj);
    posledni().onopen!();
    posledni().posli('ping');
    expect(vypadek(useLive())).toBe(true);
    posledni().posli('snapshot', vychozi);
    expect(vypadek(useLive())).toBe(false);
    expect(useLive().snapshot).toEqual(vychozi);
  });

  it('neúplné hlášení na telefonu vyřadí zdroj i bez samostatného odběratele', () => {
    const s = posledni();
    s.posli('upozorneni', { akce: 'nove', upozorneni: { id: 'a' } });
    expect(s.zavreno).toBe(true);
    expect(useLive().spojeni).toBe('odpojeno');
  });

  it('ponechá přivolání i při neznámém čase staršího záznamu', () => {
    posledni().posli('snapshot', { ...vychozi, upozorneni: [{ ...volani, cas: '' }] });
    expect(useLive().snapshot?.upozorneni[0].id).toBe(volani.id);
    expect(useLive().spojeni).toBe('pripojeno');
  });

  it.each([true, 'ano'])('při poškozeném zamčení ihned zahodí původní pohled (%s)', async (zamceno) => {
    const { nastavitNaKonecSpojeni, resetLive } = await import('./useLive');
    const overit = vi.fn((duvod?: 'zamceno' | 'jinyPohled') => { if (duvod === 'zamceno') resetLive('zamceno'); });
    nastavitNaKonecSpojeni(overit);
    posledni().posli('snapshot', { zamceno });
    expect(useLive()).toEqual({ snapshot: null, spojeni: 'odpojeno' });
    expect(overit).toHaveBeenCalledWith('zamceno');
    expect(FalesnyEventSource.vsechny).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3000);
    posledni().posli('snapshot', vychozi);
    expect(useLive().snapshot).toBeNull();
    posledni().posli('snapshot', zamceny);
    expect(useLive().snapshot).toEqual(zamceny);
  });

  it('po výpadku nabídne akce až po novém snímku, otevření a ping nestačí', async () => {
    const s = posledni();
    s.onerror!();
    expect(useLive().spojeni).toBe('pripojuji');
    s.onopen!();
    s.posli('ping');
    expect(useLive()).toEqual({ snapshot: vychozi, spojeni: 'pripojuji' });
    s.posli('snapshot', { ...vychozi, zarizeni: [medvidek('hugo-01')] });
    expect(useLive()).toEqual({ snapshot: { ...vychozi, zarizeni: [medvidek('hugo-01')] }, spojeni: 'pripojeno' });
  });

  it('pokud chodí jen ping, vyžádá si snímek novým připojením', async () => {
    const s = posledni();
    s.onerror!();
    s.onopen!();
    await vi.advanceTimersByTimeAsync(10_000);
    s.posli('ping');
    await vi.advanceTimersByTimeAsync(5_000);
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
    stary.posli('snapshot', { ...vychozi, zarizeni: [medvidek('stare')] });
    expect(useLive()).toEqual({ snapshot: null, spojeni: 'pripojuji' });
    novy.posli('snapshot', { ...vychozi, zarizeni: [medvidek('nove')] });
    novy.posli('upozorneni', zprava);
    await vi.advanceTimersByTimeAsync(5000);
    stary.posli('upozorneni', { id: 'stare' });
    stary.posli('snapshot', { ...vychozi, zarizeni: [medvidek('stare')] });
    stary.onerror!();
    stary.posli('ping');
    expect(konec).not.toHaveBeenCalled();
    expect(udalost.mock.calls).toEqual([[zprava]]);
    expect(useLive().snapshot?.zarizeni).toEqual([medvidek('nove')]);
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
    stary.posli('snapshot', vychozi);
    posledni().posli('snapshot', vychozi);
    posledni().posli('snapshot', vychozi);
    expect(overit).toHaveBeenCalledOnce();
    expect(useLive().snapshot).toBeNull();
    posledni().posli('snapshot', zamceny);
    posledni().posli('upozorneni', zprava);
    posledni().posli('rozhovor', { zarizeni: 'hugo-01' });
    posledni().posli('snapshot', vychozi);
    posledni().posli('upozorneni', { citace: 'soukromá' });
    expect(useLive().snapshot).toEqual(zamceny);
    expect(useLive().spojeni).not.toBe('pripojeno');
    expect(zpravy.mock.calls).toEqual([[zprava]]);
    resetLive();
    posledni().posli('snapshot', vychozi);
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
    stary.posli('snapshot', { ...vychozi, zarizeni: [medvidek('stare')] });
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
    posledni().posli('snapshot', vychozi);
    expect(useLive().spojeni).toBe('pripojeno');
  });

  it('když ani nové spojení nic nepošle, zkouší to dál', async () => {
    await vi.advanceTimersByTimeAsync(36_000);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(FalesnyEventSource.vsechny).toHaveLength(3);
    expect(useLive().spojeni).toBe('odpojeno');
  });

  it('po trvale zavřeném spojení nevznikne víc než jedno nové', async () => {
    posledni().readyState = FalesnyEventSource.CLOSED;
    posledni().onerror!();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(FalesnyEventSource.vsechny).toHaveLength(2);
    posledni().posli('snapshot', vychozi);
    await vi.advanceTimersByTimeAsync(33_000); // 36 s od uzavření: hlídač starého spojení už nesmí zasáhnout
    expect(FalesnyEventSource.vsechny).toHaveLength(2);
    expect(useLive().spojeni).toBe('pripojeno');
  });
});
