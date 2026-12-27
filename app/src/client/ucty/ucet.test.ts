import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UcetStav } from '@shared/ucty';

vi.mock('react', () => ({
  useSyncExternalStore: (_odber: unknown, hodnota: () => unknown) => hodnota(),
}));

function odlozit<T>() {
  let vrat!: (v: T) => void;
  const slib = new Promise<T>((resolve) => { vrat = resolve; });
  return { slib, vrat };
}

const stav = (id: string, zamceno = false, oddeleni = 'EKG'): UcetStav => ({
  prvniSpusteni: false, zamceno,
  uzivatel: {
    id, osobni_cislo: id, jmeno: 'Test', oddeleni: [oddeleni], role: 'sestra', aktivni: true,
    ma_pin: true, musi_zmenit_heslo: false, vytvoreno: '', posledni_prihlaseni: null,
  },
});

const posluchaci = new Map<string, (e: object) => void>();
const posli = (nazev: string, udaje: object = { isTrusted: true }) => posluchaci.get(nazev)!(udaje);
const addEventListener = (nazev: string, fn: (e: object) => void) => posluchaci.set(nazev, fn);

let klient: typeof import('./ucet');
let api: typeof import('../api').api;
let live: typeof import('../hooks/useLive');

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  posluchaci.clear();
  vi.stubGlobal('window', { setTimeout, clearTimeout, addEventListener });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  const data = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  });
  live = await import('../hooks/useLive');
  vi.spyOn(live, 'resetLive');
  vi.spyOn(live, 'nastavitNaKonecSpojeni');
  ({ api } = await import('../api'));
  klient = await import('./ucet');
  vi.spyOn(api.ucet, 'stav').mockResolvedValueOnce(stav('A'));
  await klient.obnovitUcet();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('platnost odpovědí účtu', () => {
  it('při jiné revizi skryje celý účet, odmítne starou odpověď a počká na nový pohled', async () => {
    const puvodni = { ...stav('A'), revize_pohledu: '00000000-0000-4000-8000-000000000001' };
    const jiny = { ...stav('B'), revize_pohledu: '00000000-0000-4000-8000-000000000002' };
    const cekani = odlozit<UcetStav>();
    vi.mocked(api.ucet.stav)
      .mockResolvedValueOnce(puvodni)
      .mockReturnValueOnce(cekani.slib)
      .mockRejectedValueOnce(new Error('nedostupné'))
      .mockResolvedValueOnce(jiny);
    await klient.obnovitUcet();
    vi.mocked(live.nastavitNaKonecSpojeni).mock.calls.at(-1)![0]!('jinyPohled');
    expect(klient.useUcet()).toMatchObject({ nacteno: false, uzivatel: null });
    cekani.vrat(puvodni);
    await klient.obnovitUcet();
    expect(klient.useUcet()).toMatchObject({ nedostupny: true, uzivatel: null });
    await klient.obnovitUcet();
    expect(klient.useUcet()).toMatchObject({ nedostupny: true, uzivatel: null });
    await klient.obnovitUcet();
    expect(klient.useUcet()).toMatchObject({ nedostupny: false, revizePohledu: jiny.revize_pohledu, uzivatel: { id: 'B' } });
    expect(live.resetLive).toHaveBeenLastCalledWith('plny');
  });

  it('po přerušení zápisu zámkem může čerstvý dotaz potvrdit stejnou veřejnou revizi', async () => {
    const puvodni = { ...stav('A'), revize_pohledu: '00000000-0000-4000-8000-000000000001' };
    vi.mocked(api.ucet.stav).mockResolvedValue(puvodni);
    await klient.obnovitUcet();
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ chyba: 'Přihlášení se změnilo.' }, {
      status: 409, headers: { 'X-Hugo-Obnovit-Ucet': '1' },
    }));
    await expect(api.stav()).rejects.toMatchObject({ status: 409 });
    await klient.obnovitUcet();
    expect(klient.useUcet()).toMatchObject({ nedostupny: false, revizePohledu: puvodni.revize_pohledu, uzivatel: { id: 'A' } });
  });

  it.each(['A', 'B'])('nepřijme cizí pohled z odpovědi na odemčení ani na okamžik (účet %s)', async (id) => {
    const puvodni = { ...stav('A', true), revize_pohledu: '00000000-0000-4000-8000-000000000001' };
    const novy = { ...stav(id), revize_pohledu: '00000000-0000-4000-8000-000000000002' };
    const cekani = odlozit<UcetStav>();
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(puvodni).mockReturnValueOnce(cekani.slib);
    await klient.obnovitUcet();
    vi.spyOn(api.ucet, 'odemknout').mockResolvedValueOnce(novy);
    await expect(klient.ucet.odemknout({ pin: '1234' })).rejects.toMatchObject({ status: 409 });
    expect(klient.useUcet()).toMatchObject({ nacteno: false, uzivatel: null });
    expect(live.resetLive).toHaveBeenLastCalledWith('odhlasen');
    cekani.vrat(puvodni);
    await klient.obnovitUcet();
    expect(klient.useUcet()).toMatchObject({ zamceno: true, revizePohledu: puvodni.revize_pohledu });
  });

  it('staré čtení nepřepíše nový účet ani neuvolní novější dotaz', async () => {
    const stare = odlozit<UcetStav>();
    const nove = odlozit<UcetStav>();
    vi.mocked(api.ucet.stav).mockReturnValueOnce(stare.slib).mockReturnValueOnce(nove.slib);
    const prvni = klient.obnovitUcet();
    vi.spyOn(api.ucet, 'prihlasit').mockResolvedValue(stav('B'));
    await klient.ucet.prihlasit('B', 'test');
    const druhe = klient.obnovitUcet();
    stare.vrat(stav('A'));
    await prvni;
    expect(klient.useUcet().uzivatel?.id).toBe('B');
    expect(klient.obnovitUcet()).toBe(druhe);
    nove.vrat(stav('B', false, 'Chirurgie'));
    await druhe;
    expect(klient.useUcet().uzivatel?.oddeleni).toEqual(['Chirurgie']);
    expect(live.resetLive).toHaveBeenCalledTimes(3);
  });

  it('odhlášení zneplatní čtení hned, ještě před odpovědí na POST', async () => {
    const stare = odlozit<UcetStav>();
    const odchod = odlozit<void>();
    vi.mocked(api.ucet.stav).mockReturnValueOnce(stare.slib);
    vi.spyOn(api.ucet, 'odhlasit').mockReturnValue(odchod.slib);
    const cteni = klient.obnovitUcet();
    const konec = klient.ucet.odhlasit();
    expect(klient.useUcet().uzivatel).toBeNull();
    posli('online');
    odchod.vrat();
    await konec;
    stare.vrat(stav('A'));
    await cteni;
    expect(klient.useUcet().uzivatel).toBeNull();
    expect(live.resetLive).toHaveBeenLastCalledWith('odhlasen');
    expect(api.ucet.stav).toHaveBeenCalledTimes(2);
  });

  it('při ručním zamčení ani opožděné čtení před zámkem neobnoví soukromá data', async () => {
    const stare = odlozit<UcetStav>();
    const zamek = odlozit<UcetStav>();
    vi.mocked(api.ucet.stav).mockReturnValueOnce(stare.slib);
    vi.spyOn(api.ucet, 'zamknout').mockReturnValue(zamek.slib);
    const prvni = klient.obnovitUcet();
    const druhe = klient.ucet.zamknout();
    expect(klient.useUcet().zamceno).toBe(true);
    stare.vrat(stav('A'));
    await prvni;
    expect(klient.useUcet().zamceno).toBe(true);
    zamek.vrat(stav('A', true));
    await druhe;
    expect(live.resetLive).toHaveBeenLastCalledWith('zamceno');
  });

  it('nepotvrzené odhlášení nevrátí starou cookie do aplikace ani po obnovení stránky', async () => {
    await klient.ucet.odhlasit(); // výpadek sítě
    vi.resetModules();
    const poNacteni = await import('./ucet');
    const druhy = (await import('../api')).api;
    vi.spyOn(druhy.ucet, 'stav').mockResolvedValue(stav('A'));
    await poNacteni.obnovitUcet();
    expect(poNacteni.useUcet().uzivatel).toBeNull();
    vi.spyOn(druhy.ucet, 'prihlasit').mockResolvedValue(stav('B'));
    await poNacteni.ucet.prihlasit('B', 'test');
    expect(poNacteni.useUcet().uzivatel?.id).toBe('B');
  });

  it('zámek skryje data při výpadku, ověření PINu nesmí dokončit akci pod jiným účtem', async () => {
    await expect(klient.ucet.zamknout()).rejects.toMatchObject({ status: 0 });
    const zamek = vi.spyOn(api.ucet, 'zamknout').mockResolvedValueOnce(stav('A', true));
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(stav('A'));
    await klient.obnovitUcet();
    expect(zamek).toHaveBeenCalledOnce();
    expect(klient.useUcet().zamceno).toBe(true);
    expect(live.resetLive).toHaveBeenLastCalledWith('zamceno');
    const overeni = odlozit<UcetStav>();
    vi.spyOn(api.ucet, 'odemknout').mockReturnValue(overeni.slib);
    const odemceni = klient.ucet.odemknout({ pin: '1234' });
    vi.spyOn(api.ucet, 'prihlasit').mockResolvedValue(stav('B'));
    await klient.ucet.prihlasit('B', 'test');
    overeni.vrat(stav('A'));
    await expect(odemceni).rejects.toThrow();
    expect(klient.useUcet().uzivatel?.id).toBe('B');
  });

  it.each(['snapshot', 'neúplný zamčený snímek', '423', '401'])('%s má přednost před dosud nevyřízeným dotazem', async (signal) => {
    const stare = odlozit<UcetStav>();
    const nove = odlozit<UcetStav>();
    vi.mocked(api.ucet.stav).mockReturnValueOnce(stare.slib).mockReturnValueOnce(nove.slib);
    const prvni = klient.obnovitUcet();
    if (signal === 'snapshot') klient.snapshotRekl(true);
    else if (signal === 'neúplný zamčený snímek') vi.mocked(live.nastavitNaKonecSpojeni).mock.calls.at(-1)![0]!('zamceno');
    else {
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ chyba: 'Odmítnuto' }, { status: Number(signal) }));
      await expect(api.stav()).rejects.toMatchObject({ status: Number(signal) });
    }
    stare.vrat(stav('A'));
    await prvni;
    const odhlaseno = signal === '401';
    expect(klient.useUcet().zamceno).toBe(!odhlaseno);
    expect(live.resetLive).toHaveBeenLastCalledWith(odhlaseno ? 'odhlasen' : 'zamceno');
    nove.vrat(odhlaseno ? { uzivatel: null, prvniSpusteni: false, zamceno: false } : stav('A', true));
    await klient.obnovitUcet();
    if (odhlaseno) {
      expect(klient.useUcet().uzivatel).toBeNull();
      expect(klient.useUcet().oznameni).toContain('přihlášení skončilo');
    }
  });
});

describe('nečinnost a návrat z uspání', () => {
  it('nepotvrzená aktivita ani obnovení účtu neposunou místní limit', async () => {
    await vi.advanceTimersByTimeAsync(klient.LIMIT_NECINNOSTI_MS - 1000);
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(stav('A'));
    await klient.obnovitUcet();
    posli('pointermove');
    await vi.advanceTimersByTimeAsync(1000);
    expect(klient.useUcet().zamceno).toBe(true);
    expect(live.resetLive).toHaveBeenLastCalledWith('zamceno');
  });

  it('potvrzený vstup prodlužuje limit, opakovaný pohyb posílá nejvýš jednou za minutu', async () => {
    const aktivita = vi.spyOn(api.ucet, 'aktivita').mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(60_000);
    posli('keydown', { isTrusted: false });
    expect(aktivita).not.toHaveBeenCalled();
    posli('keydown');
    posli('pointermove');
    expect(aktivita).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    posli('touchstart');
    expect(aktivita).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(klient.LIMIT_NECINNOSTI_MS - 1);
    expect(klient.useUcet().zamceno).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(klient.useUcet().zamceno).toBe(true);
    posli('wheel');
    expect(aktivita).toHaveBeenCalledTimes(2);
  });

  it.each(['visibilitychange', 'pageshow', 'pointerdown'])('po uspání skryje data při %s, i když server neodpovídá', async (ev) => {
    const aktivita = vi.spyOn(api.ucet, 'aktivita');
    const pred = odlozit<UcetStav>();
    vi.mocked(api.ucet.stav).mockReturnValueOnce(pred.slib);
    const puvodni = klient.obnovitUcet();
    vi.setSystemTime(Date.now() + klient.LIMIT_NECINNOSTI_MS);
    posli(ev, { isTrusted: true, persisted: true });
    expect(klient.useUcet().zamceno).toBe(true);
    expect(aktivita).not.toHaveBeenCalled();
    pred.vrat(stav('A'));
    await puvodni;
    expect(klient.useUcet().zamceno).toBe(true);
    vi.spyOn(api.ucet, 'odemknout').mockResolvedValue(stav('A'));
    await klient.ucet.odemknout({ heslo: 'test' });
    expect(klient.useUcet().zamceno).toBe(false);
    expect(live.resetLive).toHaveBeenLastCalledWith('plny');
  });
});
