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

describe('přerušené ověření na sdíleném zařízení', () => {
  const klic = 'hugo-nepotvrzene-omezeni';
  const bezUctu = { prvniSpusteni: false, uzivatel: null, zamceno: false };

  it.each(['pagehide', 'visibilitychange'])('při %s pozdní přihlášení nepřevezme obrazovku ani po dotazu na stav', async (udalost) => {
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(bezUctu).mockResolvedValue(stav('B'));
    await klient.obnovitUcet();
    const prvni = odlozit<UcetStav>();
    const prihlasit = vi.spyOn(api.ucet, 'prihlasit').mockReturnValueOnce(prvni.slib).mockResolvedValue(stav('B'));
    const pokus = klient.ucet.prihlasit('B', 'prvni');
    expect(sessionStorage.getItem(klic)).toBe('odhlasen');
    await expect(klient.ucet.prihlasit('B', 'druhy')).rejects.toMatchObject({ status: 409 });
    if (udalost === 'visibilitychange') Object.assign(document, { visibilityState: 'hidden', hidden: true });
    posli(udalost);
    Object.assign(document, { visibilityState: 'visible', hidden: false });
    posli('visibilitychange');
    prvni.vrat(stav('B'));
    await expect(pokus).rejects.toMatchObject({ status: 408 });
    await klient.obnovitUcet();
    expect(klient.useUcet().uzivatel).toBeNull();
    expect(prihlasit).toHaveBeenCalledOnce();
    await klient.ucet.prihlasit('B', 'znovu');
    expect(klient.useUcet().uzivatel?.id).toBe('B');
    expect(sessionStorage.getItem(klic)).toBeNull();
  });

  it('nedovolí odeslat PIN bez účtu ani v již skryté kartě', async () => {
    Object.assign(document, { hidden: true });
    await expect(klient.ucet.odemknout({ pin: '1234' })).rejects.toMatchObject({ status: 408 });
    Object.assign(document, { hidden: false });
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(bezUctu);
    await klient.obnovitUcet();
    await expect(klient.ucet.odemknout({ pin: '1234' })).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('obnovení stránky během ověřování PINu neotevře ani již odemčenou relaci', async () => {
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(stav('A', true));
    await klient.obnovitUcet();
    const dokonceni = odlozit<UcetStav>();
    const overeni = vi.spyOn(api.ucet, 'odemknout').mockReturnValueOnce(dokonceni.slib);
    const pokus = klient.ucet.odemknout({ pin: '1234' });
    await expect(klient.ucet.odemknout({ pin: '1234' })).rejects.toMatchObject({ status: 409 });
    expect(sessionStorage.getItem(klic)).toBe('zamceno');
    posli('pagehide');
    vi.resetModules();
    const poNacteni = await import('./ucet');
    const dalsi = (await import('../api')).api;
    vi.spyOn(dalsi.ucet, 'stav').mockResolvedValue(stav('A'));
    await poNacteni.obnovitUcet();
    expect(poNacteni.useUcet().zamceno).toBe(true);
    dokonceni.vrat(stav('A'));
    await expect(pokus).rejects.toMatchObject({ status: 408 });
    expect(klient.useUcet().zamceno).toBe(true);
    expect(overeni).toHaveBeenCalledOnce();
    vi.spyOn(dalsi.ucet, 'odemknout').mockResolvedValue(stav('A'));
    await poNacteni.ucet.odemknout({ pin: '1234' });
    expect(poNacteni.useUcet().zamceno).toBe(false);
    expect(sessionStorage.getItem(klic)).toBeNull();
  });

  it('při vypršení lhůty jednou ověří stav a obnoví zamčený pohled bez opakování PINu', async () => {
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(stav('A', true)).mockResolvedValue(stav('A'));
    await klient.obnovitUcet();
    vi.mocked(fetch).mockReturnValueOnce(new Promise<never>(() => {}));
    const zamknout = vi.spyOn(api.ucet, 'zamknout').mockResolvedValue(stav('A', true));
    const pokus = expect(klient.ucet.odemknout({ pin: '1234' })).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(10_000);
    await pokus;
    expect(klient.useUcet().zamceno).toBe(true);
    expect(zamknout).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(live.resetLive).toHaveBeenLastCalledWith('zamceno');
  });

  it('nepotvrzená výměna dočasného hesla nesmí otevřít oddělení', async () => {
    const docasny = stav('A');
    docasny.uzivatel!.musi_zmenit_heslo = true;
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(docasny).mockResolvedValue(stav('A'));
    await klient.obnovitUcet();
    const dokonceni = odlozit<UcetStav>();
    vi.spyOn(api.ucet, 'zmenitHeslo').mockReturnValueOnce(dokonceni.slib);
    vi.spyOn(api.ucet, 'zamknout').mockResolvedValue(stav('A', true));
    const pokus = klient.ucet.zmenitHeslo('zkouska1', 'zkouska2');
    posli('pagehide');
    dokonceni.vrat(stav('A'));
    await expect(pokus).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(0);
    expect(klient.useUcet().zamceno).toBe(true);
    expect(live.resetLive).toHaveBeenLastCalledWith('zamceno');
  });

  it('zamítnutí hesla obnoví původní omezení, přerušení sítě jej zachová do úspěchu', async () => {
    vi.mocked(api.ucet.stav).mockResolvedValueOnce(bezUctu);
    await klient.obnovitUcet();
    const spatne = () => Response.json({ chyba: 'Neplatné údaje.' }, { status: 401 });
    vi.mocked(fetch).mockResolvedValueOnce(spatne()).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(spatne());
    await expect(klient.ucet.prihlasit('B', 'test')).rejects.toMatchObject({ status: 401 });
    expect(sessionStorage.getItem(klic)).toBeNull();
    await expect(klient.ucet.prihlasit('B', 'test')).rejects.toMatchObject({ status: 0 });
    expect(sessionStorage.getItem(klic)).toBe('odhlasen');
    await expect(klient.ucet.prihlasit('B', 'test')).rejects.toMatchObject({ status: 401 });
    expect(sessionStorage.getItem(klic)).toBe('odhlasen');
  });

  it('souběžné založení prvního účtu přejde na přihlášení a nepřevezme cizí relaci', async () => {
    vi.mocked(api.ucet.stav).mockResolvedValueOnce({ ...bezUctu, prvniSpusteni: true }).mockResolvedValue(stav('B'));
    await klient.obnovitUcet();
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ chyba: 'První správce už existuje.' }, { status: 409 }));
    const zadost = { jmeno: 'Test', osobni_cislo: 'AB', heslo: 'zkouska1', heslo2: 'zkouska1' };
    await expect(klient.ucet.prvniSpravce(zadost)).rejects.toMatchObject({ status: 409 });
    await klient.obnovitUcet();
    expect(klient.useUcet()).toMatchObject({ prvniSpusteni: false, uzivatel: null, oznameni: 'První správce už existuje. Přihlaste se.' });
  });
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
