/**
 * Účet přihlášeného na tomto počítači (FÁZE 4). Zdroj pravdy je server: relace je httpOnly cookie,
 * tady jen zrcadlíme `UcetStav` z GET /api/ucet/stav a po každé změně nahrajeme nová data (resetLive).
 *
 *   const { nacteno, uzivatel, zamceno, prvniSpusteni } = useUcet();
 *   await ucet.prihlasit('12345', 'heslo');
 *
 * Zámek řídí server. Klient hlásí vstup nejvýš 1× za minutu a po 15 minutách bez potvrzené
 * aktivity skryje data i při výpadku sítě. Po návratu z uspání kontroluje čas před prvním vstupem.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { UcetStav, UzivatelVerejny } from '@shared/ucty';
import { api, ApiChyba, odebiratZmenyRelace } from '../api';
import { nastavitNaKonecSpojeni, resetLive } from '../hooks/useLive';
import { nastavitPohled, revizePohledu } from './pohled';

export const LIMIT_NECINNOSTI_MS = 15 * 60_000;
const HLASENI_AKTIVITY_MS = 60_000;

export interface UcetState {
  /** odpověď serveru už dorazila */
  nacteno: boolean;
  stav: UcetStav | null;
  /** server neodpověděl (síť, spadlý server) */
  nedostupny: boolean;
  /** důvod, proč přihlášení zmizelo bez odhlášení (deaktivace, vypršení relace); zobrazí se na přihlašovací obrazovce */
  oznameni: string | null;
}

let state: UcetState = { nacteno: false, stav: null, nedostupny: false, oznameni: null };
const listeners = new Set<() => void>();

function set(next: Partial<UcetState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function otisk(s: UcetStav | null): string {
  const u = s?.uzivatel;
  return JSON.stringify([s?.revize_pohledu, u?.id, u?.role, u?.oddeleni, u?.musi_zmenit_heslo, s?.zamceno, s?.prvniSpusteni]);
}

/** Přijme nový stav; když se změnil uživatel nebo zámek, zahodí živý snapshot a otevře nové spojení. */
function prijmout(stav: UcetStav, oznameni?: string | null, novaRelace = false) {
  const zmena = novaRelace || otisk(state.stav) !== otisk(stav);
  const pocatek = state.stav?.uzivatel ?? null;
  // přihlášený zmizel, aniž by se odhlásil: relace skončila nebo uživatele deaktivovali
  const vyhozen = pocatek != null && stav.uzivatel == null && oznameni === undefined;
  if (zmena) {
    const u = stav.uzivatel;
    nastavitPohled(u ? stav.revize_pohledu : undefined);
    resetLive(!u || u.musi_zmenit_heslo ? 'odhlasen' : stav.zamceno ? 'zamceno' : 'plny');
  }
  set({
    nacteno: true,
    nedostupny: false,
    stav,
    oznameni: vyhozen ? 'Vaše přihlášení skončilo. Přihlaste se znovu.'
      : !stav.uzivatel && oznameni === undefined ? state.oznameni : (oznameni ?? null),
  });
  if (zmena) naplanovatHlidani();
}

let nacitani: Promise<void> | null = null;
type RezimAkce = 'prvni-spravce' | 'prihlasit' | 'odemknout' | 'povinne-heslo' | 'zmena';
let akce: { rezim: RezimAkce; prerusena: boolean } | null = null;
let neplatnyPohled: string | undefined;
const BEZ_UCTU: UcetStav = { prvniSpusteni: false, uzivatel: null, zamceno: false };

// Při výpadku sítě mohla cookie zůstat platná i po odchodu obsluhy. Příznak v kartě může
// přístup jen omezit, nikdy ho nepřidá. Přežije i ruční obnovení stránky.
const OMEZENI = 'hugo-nepotvrzene-omezeni';
type Omezeni = 'odhlasen' | 'zamceno' | null;
let omezeni: Omezeni = null;
try {
  const ulozene = sessionStorage.getItem(OMEZENI);
  if (ulozene === 'odhlasen' || ulozene === 'zamceno') omezeni = ulozene;
} catch { /* soukromé okno */ }
function omezit(hodnota: Omezeni) {
  omezeni = hodnota;
  try {
    if (hodnota) sessionStorage.setItem(OMEZENI, hodnota);
    else sessionStorage.removeItem(OMEZENI);
  } catch { /* příznak zůstane aspoň v paměti */ }
}

/** Zeptá se serveru, kdo je přihlášený a jestli je obrazovka zamčená. */
export function obnovitUcet(): Promise<void> {
  if (akce) return Promise.resolve();
  if (nacitani) return nacitani;
  const dotaz: Promise<void> = api.ucet
    .stav()
    .then((s) => {
      if (nacitani !== dotaz) return;
      // Stará odpověď prostředníka nesmí znovu otevřít zneplatněnou stránku ani spustit smyčku.
      if (s.uzivatel && neplatnyPohled && (!s.revize_pohledu || s.revize_pohledu === neplatnyPohled)) {
        // Po dalším, samostatném ověření lze přijmout i původní účet, pokud vadný proud skončil.
        neplatnyPohled = undefined;
        set({ nacteno: true, nedostupny: true });
        return;
      }
      neplatnyPohled = undefined;
      if (!s.uzivatel || (omezeni === 'zamceno' && s.zamceno)) omezit(null);
      // Po nezdařeném ručním zamčení si u stejného účtu vyžádáme zamčený pohled s přivoláními.
      if (omezeni === 'zamceno' && s.uzivatel?.id === state.stav?.uzivatel?.id
        && s.revize_pohledu === revizePohledu()) return ucet.zamknout();
      if (omezeni === 'odhlasen') prijmout(BEZ_UCTU, state.oznameni);
      else prijmout(omezeni === 'zamceno' ? { ...s, zamceno: true } : s);
    })
    .catch(() => { if (nacitani === dotaz && !state.stav) set({ nacteno: true, nedostupny: true }); })
    .finally(() => {
      if (nacitani === dotaz) nacitani = null;
    });
  nacitani = dotaz;
  return dotaz;
}

/** Sdílí jeden dotaz s automatickou obnovou i při opakovaném stisknutí tlačítka. */
export function useObnoveniUctu(nedostupny: boolean) {
  const [zkousim, setZkousim] = useState(false);
  useEffect(() => {
    if (!nedostupny) return;
    const t = window.setInterval(() => void obnovitUcet(), 4000);
    return () => window.clearInterval(t);
  }, [nedostupny]);
  async function znovu() {
    setZkousim(true);
    try { await obnovitUcet(); }
    finally { setZkousim(false); }
  }
  return { zkousim, znovu };
}

/* ------------------------------------------------------------- akce */

/** Starší čtení ani odpověď na předchozí akci nesmějí změnit uživatele pod novou obrazovkou. */
async function zmenit(provest: () => Promise<UcetStav>, rezim: RezimAkce = 'zmena') {
  if (rezim !== 'zmena' && typeof document !== 'undefined' && document.hidden) {
    throw new ApiChyba(408, { chyba: 'Vraťte se na obrazovku a ověřte se znovu.' });
  }
  if (rezim !== 'zmena' && akce?.rezim === rezim) {
    throw new ApiChyba(409, { chyba: 'Ověření už probíhá. Počkejte na odpověď Centra.' });
  }
  const pokus = { rezim, prerusena: false };
  const novaRelace = rezim === 'prihlasit' || rezim === 'prvni-spravce';
  const kdo = state.stav?.uzivatel?.id;
  const pohled = revizePohledu();
  const predchoziOmezeni = omezeni;
  let overitZamek = false;
  akce = pokus;
  nacitani = null;
  // Cookie se může změnit už při přijetí hlaviček, ještě před dočtením odpovědi.
  // Ani obnovení stránky během přihlašování nesmí samo otevřít přístup.
  if (rezim !== 'zmena') omezit(kdo ? 'zamceno' : 'odhlasen');
  try {
    const stav = await provest();
    // Po odemčení navazuje i „Jdu tam“. Nesmí pokračovat pod cizím jménem.
    if (akce !== pokus) throw new Error('Přihlášení se mezitím změnilo.');
    if (pokus.prerusena) throw new ApiChyba(408, { chyba: 'Ověřování se při odchodu z obrazovky přerušilo. Ověřte se znovu.' });
    if (!novaRelace && (stav.uzivatel?.id !== kdo || stav.revize_pohledu !== pohled)) {
      zmenenyPohled();
      throw new ApiChyba(409, { chyba: 'Přihlášení se mezitím změnilo. Zkontrolujte aktuální účet.' });
    }
    omezit(null);
    prijmout(stav, null, novaRelace);
  } catch (e) {
    if (akce === pokus && rezim !== 'zmena') {
      if (rezim === 'prvni-spravce' && e instanceof ApiChyba && e.status === 409) {
        prijmout(BEZ_UCTU, 'První správce už existuje. Přihlaste se.');
      } else if (e instanceof ApiChyba && [400, 401, 403, 409, 423, 429].includes(e.status)) {
        // Jednoznačné zamítnutí. Výpadek, neplatná odpověď nebo vypršení lhůty ponechají omezení.
        omezit(predchoziOmezeni);
      } else if (rezim === 'odemknout' || rezim === 'povinne-heslo') {
        // Server už může posílat odemčený snímek. Vyžádáme si zamčený pohled s přivoláními.
        overitZamek = true;
      }
    }
    throw e;
  } finally {
    if (akce === pokus) {
      akce = null;
      if (overitZamek) void obnovitUcet();
    }
  }
}

function skrytData() {
  const s = state.stav;
  nacitani = null;
  akce = null;
  if (s?.uzivatel && !s.zamceno) prijmout({ ...s, zamceno: true });
}

/** Při změně účtu v jiné kartě nesmí zůstat ani jméno na zámku nebo nevyřízená přivolání. */
function zmenenyPohled(zeSnimku = false) {
  nacitani = null;
  akce = null;
  // Po přerušení zápisu zámkem může pořád platit stejná veřejná revize.
  neplatnyPohled = zeSnimku ? revizePohledu() : undefined;
  nastavitPohled(undefined);
  if (!zeSnimku) resetLive('odhlasen');
  set({ nacteno: false, nedostupny: false, stav: null, oznameni: null });
  naplanovatHlidani();
  void obnovitUcet();
}

export const ucet = {
  async prvniSpravce(b: Parameters<typeof api.ucet.prvniSpravce>[0]) {
    await zmenit(() => api.ucet.prvniSpravce(b), 'prvni-spravce');
  },
  async prihlasit(osobniCislo: string, heslo: string) {
    await zmenit(() => api.ucet.prihlasit(osobniCislo.trim(), heslo), 'prihlasit');
  },
  /** PIN nebo heslo přihlášeného; po úspěchu se nahraje plný snapshot */
  async odemknout(b: { pin?: string; heslo?: string }) {
    const kdo = state.stav?.uzivatel?.id;
    const pohled = revizePohledu();
    if (!kdo) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
    await zmenit(() => api.ucet.odemknout(b), 'odemknout');
    if (state.stav?.uzivatel?.id !== kdo || state.stav.zamceno || revizePohledu() !== pohled) {
      throw new Error('Přihlášení se mezitím změnilo.');
    }
  },
  async zamknout() {
    omezit('zamceno');
    skrytData();
    await zmenit(() => api.ucet.zamknout());
  },
  async odhlasit() {
    omezit('odhlasen');
    // Hlavička musí patřit odcházejícímu účtu. Obrazovku skryjeme bez čekání na odpověď.
    const odhlaseni = api.ucet.odhlasit();
    prijmout(BEZ_UCTU, null);
    try {
      await zmenit(async () => {
        await odhlaseni;
        return BEZ_UCTU;
      });
    } catch {
      if (omezeni === 'odhlasen') set({ oznameni: 'Server nepotvrdil odhlášení. Přihlaste se znovu.' });
    }
  },
  async zmenitHeslo(stare: string, nove: string) {
    const povinne = state.stav?.uzivatel?.musi_zmenit_heslo;
    await zmenit(() => api.ucet.zmenitHeslo(stare, nove), povinne ? 'povinne-heslo' : 'zmena');
  },
  async nastavitPin(pin: string | null, heslo: string) {
    await zmenit(() => api.ucet.nastavitPin(pin, heslo));
  },
};

// Starší verze předvyplňovaly osobní číslo předchozího pracovníka i po odhlášení.
try { localStorage.removeItem('hugo-osobni-cislo'); } catch { /* úložiště je nedostupné */ }

/* ------------------------------------------------------------- aktivita a zámek */

let limit = 0;
let posledniHlaseni = -Infinity;
let hlidac: number | null = null;

function vstup(e: Event) {
  if (!e.isTrusted || hlidac == null || zkontrolovatNecinnost()) return;
  const ted = Date.now();
  if (ted - posledniHlaseni >= HLASENI_AKTIVITY_MS) {
    posledniHlaseni = ted;
    const puvodni = hlidac;
    void api.ucet.aktivita().then(() => {
      // Neprodloužit jinou relaci ani neudržet soukromá data při výpadku sítě.
      if (puvodni === hlidac && !zkontrolovatNecinnost()) nastavitLimit(ted);
    }).catch(() => undefined);
  }
}

function zkontrolovatNecinnost(): boolean {
  if (hlidac == null || Date.now() < limit) return false;
  // Nečekat na síť se zobrazenými údaji. Čerstvý stav zohlední i aktivitu v další kartě.
  skrytData();
  void obnovitUcet();
  return true;
}

function nastavitLimit(od: number) {
  if (hlidac != null) window.clearTimeout(hlidac);
  limit = od + LIMIT_NECINNOSTI_MS;
  const casovac = window.setTimeout(() => {
    if (hlidac === casovac && !zkontrolovatNecinnost()) nastavitLimit(od);
  }, Math.max(0, limit - Date.now()));
  hlidac = casovac;
}

function naplanovatHlidani() {
  if (hlidac != null) window.clearTimeout(hlidac);
  hlidac = null;
  posledniHlaseni = -Infinity;
  const s = state.stav;
  if (s?.uzivatel && !s.zamceno) nastavitLimit(Date.now());
}

function pripojitHlidani() {
  if (typeof window === 'undefined') return;
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel', 'click'] as const) {
    window.addEventListener(ev, vstup, { passive: true, capture: true });
  }
  const poNavratu = () => {
    if (zkontrolovatNecinnost()) return;
    nacitani = null; // dotaz před uspáním už neplatí
    void obnovitUcet();
  };
  // karta se po delší době vrátí do popředí: stav mezitím mohl být jiný (zámek, deaktivace)
  const prerusitOvereni = () => {
    // Požadavek už mohl dojít na server. Do konce pokusu necháme platit místní omezení.
    if (akce && akce.rezim !== 'zmena') akce.prerusena = true;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') poNavratu();
    else prerusitOvereni();
  });
  window.addEventListener('pagehide', prerusitOvereni);
  window.addEventListener('pageshow', (e) => { if (e.persisted) poNavratu(); });
  window.addEventListener('online', poNavratu);

  odebiratZmenyRelace((status) => {
    if (!state.stav?.uzivatel) return;
    if (status === 'jinyPohled') return zmenenyPohled();
    if (status === 401) {
      nacitani = null;
      akce = null;
      prijmout(BEZ_UCTU);
    } else if (!state.stav.zamceno) skrytData();
    void obnovitUcet();
  });
  nastavitNaKonecSpojeni((duvod) => {
    if (duvod === 'jinyPohled') return zmenenyPohled(true);
    if (duvod === 'zamceno') skrytData();
    if (state.stav?.uzivatel) poNavratu();
  });
}

pripojitHlidani();

/** Snapshot ze SSE řekl, že je relace zamčená, ale stav účtu o tom ještě neví. */
export function snapshotRekl(zamceno: boolean | undefined) {
  if (zamceno && state.stav?.uzivatel && !state.stav.zamceno) {
    skrytData();
    void obnovitUcet();
  }
}

/* ------------------------------------------------------------- hook */

function subscribe(l: () => void) {
  listeners.add(l);
  if (!state.nacteno && !nacitani) void obnovitUcet();
  return () => listeners.delete(l);
}

export interface UcetPohled {
  nacteno: boolean;
  nedostupny: boolean;
  prvniSpusteni: boolean;
  uzivatel: UzivatelVerejny | null;
  revizePohledu?: string;
  zamceno: boolean;
  oznameni: string | null;
}

export function useUcet(): UcetPohled {
  const s = useSyncExternalStore(subscribe, () => state);
  return {
    nacteno: s.nacteno,
    nedostupny: s.nedostupny,
    prvniSpusteni: s.stav?.prvniSpusteni ?? false,
    uzivatel: s.stav?.uzivatel ?? null,
    revizePohledu: s.stav?.revize_pohledu,
    zamceno: s.stav?.zamceno ?? false,
    oznameni: s.oznameni,
  };
}

/** Text chyby z API pro formulář. */
export function textChyby(e: unknown, vychozi: string): string {
  return e instanceof ApiChyba ? e.message : vychozi;
}
