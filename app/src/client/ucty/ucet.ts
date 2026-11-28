/**
 * Účet přihlášeného na tomto počítači (FÁZE 4). Zdroj pravdy je server: relace je httpOnly cookie,
 * tady jen zrcadlíme `UcetStav` z GET /api/ucet/stav a po každé změně nahrajeme nová data (resetLive).
 *
 *   const { nacteno, uzivatel, zamceno, prvniSpusteni } = useUcet();
 *   await ucet.prihlasit('12345', 'heslo');
 *
 * Zámek obrazovky řídí server (15 min bez aktivity). Klient jen hlásí aktivitu (nejvýš 1× za minutu),
 * a když sám po 15 minutách nic nezaznamenal, zeptá se serveru na stav. Zamčený snapshot z SSE a odpověď 423
 * zámek také prozradí.
 */
import { useSyncExternalStore } from 'react';
import type { UcetStav, UzivatelVerejny } from '@shared/ucty';
import { api, ApiChyba, odebiratZmenyRelace } from '../api';
import { nastavitNaKonecSpojeni, resetLive } from '../hooks/useLive';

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
  return s ? `${s.uzivatel?.id ?? '-'}|${s.zamceno}|${s.prvniSpusteni}` : '-';
}

/** Přijme nový stav; když se změnil uživatel nebo zámek, zahodí živý snapshot a otevře nové spojení. */
function prijmout(stav: UcetStav, oznameni?: string | null) {
  const zmena = otisk(state.stav) !== otisk(stav);
  const pocatek = state.stav?.uzivatel ?? null;
  // přihlášený zmizel, aniž by se odhlásil: relace skončila nebo uživatele deaktivovali
  const vyhozen = pocatek != null && stav.uzivatel == null && oznameni === undefined;
  set({
    nacteno: true,
    nedostupny: false,
    stav,
    oznameni: vyhozen ? 'Vaše přihlášení skončilo. Přihlaste se znovu.' : (oznameni ?? null),
  });
  if (zmena) resetLive();
  naplanovatHlidani();
}

let nacitani: Promise<void> | null = null;

/** Zeptá se serveru, kdo je přihlášený a jestli je obrazovka zamčená. */
export function obnovitUcet(): Promise<void> {
  if (nacitani) return nacitani;
  nacitani = api.ucet
    .stav()
    .then((s) => prijmout(s))
    // výpadek po přihlášení neschová aplikaci: ta má vlastní ukazatel spojení, tady jen počkáme na další pokus
    .catch(() => { if (!state.stav) set({ nacteno: true, nedostupny: true }); })
    .finally(() => {
      nacitani = null;
    });
  return nacitani;
}

/* ------------------------------------------------------------- akce */

export const ucet = {
  async prvniSpravce(b: Parameters<typeof api.ucet.prvniSpravce>[0]) {
    prijmout(await api.ucet.prvniSpravce(b));
  },
  async prihlasit(osobniCislo: string, heslo: string) {
    prijmout(await api.ucet.prihlasit(osobniCislo.trim(), heslo));
    zapamatovatCislo(osobniCislo.trim());
  },
  /** PIN nebo heslo přihlášeného; po úspěchu se nahraje plný snapshot */
  async odemknout(b: { pin?: string; heslo?: string }) {
    prijmout(await api.ucet.odemknout(b));
  },
  async zamknout() {
    prijmout(await api.ucet.zamknout());
  },
  async odhlasit() {
    try {
      await api.ucet.odhlasit();
    } finally {
      prijmout({ prvniSpusteni: false, uzivatel: null, zamceno: false }, null);
    }
  },
  async zmenitHeslo(stare: string, nove: string) {
    prijmout(await api.ucet.zmenitHeslo(stare, nove));
  },
  async nastavitPin(pin: string | null, heslo: string) {
    prijmout(await api.ucet.nastavitPin(pin, heslo));
  },
};

/* ------------------------------------------------------------- poslední osobní číslo */

const CISLO_KEY = 'hugo-osobni-cislo';
export function ulozeneCislo(): string {
  try {
    return localStorage.getItem(CISLO_KEY) ?? '';
  } catch {
    return '';
  }
}
function zapamatovatCislo(c: string) {
  try {
    localStorage.setItem(CISLO_KEY, c);
  } catch {
    /* soukromé okno: číslo se jen nezapamatuje */
  }
}

/* ------------------------------------------------------------- aktivita a zámek */

let posledniVstup = Date.now();
let posledniHlaseni = 0;
let hlidac: number | null = null;
let hlidaniPripojeno = false;

function vstup() {
  const ted = Date.now();
  posledniVstup = ted;
  const s = state.stav;
  if (!s?.uzivatel || s.zamceno) return;
  if (ted - posledniHlaseni >= HLASENI_AKTIVITY_MS) {
    posledniHlaseni = ted;
    void api.ucet.aktivita().catch(() => undefined);
  }
}

function zkontrolovatNecinnost() {
  const s = state.stav;
  if (!s?.uzivatel || s.zamceno) return;
  if (Date.now() - posledniVstup >= LIMIT_NECINNOSTI_MS) void obnovitUcet();
}

function naplanovatHlidani() {
  const s = state.stav;
  const hlidat = Boolean(s?.uzivatel) && !s?.zamceno;
  if (hlidat && hlidac == null) {
    posledniVstup = Date.now();
    posledniHlaseni = Date.now();
    hlidac = window.setInterval(zkontrolovatNecinnost, 15_000);
  } else if (!hlidat && hlidac != null) {
    window.clearInterval(hlidac);
    hlidac = null;
  }
}

function pripojitHlidani() {
  if (hlidaniPripojeno || typeof window === 'undefined') return;
  hlidaniPripojeno = true;
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const) window.addEventListener(ev, vstup, { passive: true, capture: true });
  // myš jen občas, ať se nevolá při každém pixelu
  let mys = 0;
  window.addEventListener('pointermove', () => {
    const t = Date.now();
    if (t - mys > 5_000) {
      mys = t;
      vstup();
    }
  }, { passive: true, capture: true });
  // karta se po delší době vrátí do popředí: stav mezitím mohl být jiný (zámek, deaktivace)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void obnovitUcet();
  });
  window.addEventListener('online', () => void obnovitUcet());

  odebiratZmenyRelace((status) => {
    // 401: relace skončila (deaktivace, restart serveru); 423: zamčeno. V obou případech se zeptáme, jak to je.
    if (status === 401 || status === 423) void obnovitUcet();
  });
  nastavitNaKonecSpojeni(() => {
    if (state.stav?.uzivatel) void obnovitUcet();
  });
}

pripojitHlidani();

/** Snapshot ze SSE řekl, že je relace zamčená, ale stav účtu o tom ještě neví. */
export function snapshotRekl(zamceno: boolean | undefined) {
  if (zamceno && state.stav && !state.stav.zamceno) void obnovitUcet();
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
    zamceno: s.stav?.zamceno ?? false,
    oznameni: s.oznameni,
  };
}

/** Text chyby z API pro formulář. */
export function textChyby(e: unknown, vychozi: string): string {
  return e instanceof ApiChyba ? e.message : vychozi;
}
