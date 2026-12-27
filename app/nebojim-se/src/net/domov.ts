/** Hugo domů je dobrovolná, samostatně zamykaná část rodičovské aplikace. */
import { AppState } from 'react-native';
import { useSyncExternalStore } from 'react';
import { jeObjekt } from '../store/obnova';
import { ziskat, zmenit } from '../store/store';
import { adresaCentra, ApiChyba, wsAdresa, zavolat } from './api';
import { ulozisteTokenu } from './ulozisteTokenu';
import type { NastaveniDomov, PolozkaDomov, PrihlaseniDomov, StavMedvidkaDomov, ZmenaNastaveni } from './domovTypy';

const pristup = ulozisteTokenu('hugo_domov_token');
export interface Domov {
  odemceno: boolean;
  nacita: boolean;
  spojeni: 'ne' | 'pripojuji' | 'ano' | 'obnovuji';
  /** undefined = zatím nevíme, null = žádná zápůjčka */
  medvidek: StavMedvidkaDomov | null | undefined;
  nastaveni: NastaveniDomov | null;
  schranka: PolozkaDomov[];
  nalehave: PolozkaDomov | null;
  aktualni: string | null;
  chyba: string | null;
}

const zacatek = (): Domov => ({
  odemceno: false, nacita: false, spojeni: 'ne', medvidek: undefined,
  nastaveni: null, schranka: [], nalehave: null, aktualni: null, chyba: null,
});
let stav = zacatek();
const posluchaci = new Set<() => void>();
function nastavit(z: Partial<Domov>) {
  stav = { ...stav, ...z };
  posluchaci.forEach((p) => p());
}

export const stavDomova = () => stav;
export function useDomov<T>(vyber: (d: Domov) => T): T {
  return useSyncExternalStore(
    (p) => { posluchaci.add(p); return () => { posluchaci.delete(p); }; },
    () => vyber(stav),
  );
}
export const neprectene = (d: Domov) => d.odemceno ? d.schranka.filter((p) => !p.precteno).length : 0;
export const zavritNalehave = () => nastavit({ nalehave: null });

export function popisChyby(e: unknown) {
  const kod = e instanceof ApiChyba ? e.status : null;
  if (kod === 0) return 'Centrum neodpovídá. Zkontrolujte připojení a zkuste to znovu.';
  if (kod === 404 || kod === 405 || kod === 501) return 'Kód neplatí nebo Hugo domů zde není dostupný. Ověřte kód a adresu u sestřičky. Přípravu i návštěvu můžete dál používat.';
  if (kod === 429 || kod === 423) return 'Příliš mnoho pokusů. Počkejte prosím a zkuste to znovu později.';
  if (kod === 409) return 'Zápůjčka se změnila. Zkontrolujte aktuální stav medvídka.';
  if (kod === 401 || kod === 403 || kod === 410) return 'Ověřte PIN nebo požádejte sestřičku o nový aktivační kód.';
  if (kod === -1) return 'Zkontrolujte adresu centra. Použijte HTTPS.';
  if (kod === -3) return 'Telefon nemá přístup k uloženému přihlášení. Zkuste to znovu nebo telefon znovu aktivujte.';
  return 'Nepodařilo se spojit s centrem. Zkuste to znovu.';
}

interface Relace {
  server: string;
  token: string;
  ctrl: AbortController;
  ws: WebSocket | null;
  pokus: number;
  nacteni: number;
  dalsi?: ReturnType<typeof setTimeout>;
  kontrola?: ReturnType<typeof setTimeout>;
}
let relace: Relace | null = null;
let prihlaseni: AbortController | null = null;

export function zrusitPrihlaseni() {
  prihlaseni?.abort();
  prihlaseni = null;
}

function zavritSocket(r: Relace) {
  clearTimeout(r.kontrola);
  const ws = r.ws;
  r.ws = null;
  ws?.close();
}

/** Vymazat i stav v paměti. Dítě nesmí po změně obrazovky dostat naléhavou kartu rodiče. */
export function zamknout(vyprselo = false) {
  zrusitPrihlaseni();
  const r = relace;
  relace = null;
  if (r) {
    r.ctrl.abort();
    clearTimeout(r.dalsi);
    zavritSocket(r);
  }
  nastavit({ ...zacatek(), chyba: vyprselo ? 'Přístup skončil. Zadejte PIN nebo telefon znovu aktivujte.' : null });
}

export async function zapomenout() {
  zamknout();
  zmenit(() => ({ hugoDoma: null }));
  try {
    await pristup.smazat();
    return true;
  } catch {
    return false;
  }
}

async function prihlasit(adresa: string, pin: string, udaje: { kod: string } | { ucet: string }) {
  const server = adresaCentra(adresa);
  if (!server) throw new ApiChyba(-1, 'Neplatná adresa.');
  zamknout();
  if (AppState.currentState !== 'active') return;
  const pokus = new AbortController();
  prihlaseni = pokus;
  // Hlídáme už ověřování PINu. Odpověď doručená po návratu nesmí schránku otevřít.
  const odber = AppState.addEventListener('change', (s) => {
    if (s !== 'active' && (prihlaseni === pokus || relace?.ctrl === pokus)) zamknout();
  });
  pokus.signal.addEventListener('abort', () => odber.remove(), { once: true });
  try {
    // Aktivace z QR nesmí předat předchozí token ani při shodě adresy.
    let token: string | undefined;
    if ('ucet' in udaje) {
      const t = await pristup.nacist(server, udaje.ucet, true).catch(() => null);
      if (pokus.signal.aborted) return;
      if (!t) throw new ApiChyba(-3, 'Chybí přihlášení.');
      token = t;
    }
    const cesta = 'kod' in udaje ? '/aktivovat' : '/prihlasit';
    const data = await zavolat<PrihlaseniDomov>(server, '/api/rodic' + cesta, {
      method: 'POST', signal: pokus.signal, body: JSON.stringify({ ...udaje, pin }), token,
    });
    if (pokus.signal.aborted) return;
    if (!data || !data.token || typeof data.token !== 'string' || typeof data.ucet?.id !== 'string'
      || !data.ucet.id || ('ucet' in udaje && data.ucet.id !== udaje.ucet)) throw new ApiChyba(-2, 'Neplatná odpověď.');
    try {
      await pristup.ulozit(data.token, server, data.ucet.id, 'kod' in udaje ? pokus.signal : undefined);
    } catch {
      throw new ApiChyba(-3, 'Přihlášení se nepodařilo uložit.');
    }
    if (pokus.signal.aborted) return;
    prihlaseni = null;
    zmenit(() => ({ hugoDoma: { ucet: data.ucet.id, server } }));
    const r: Relace = { server, token: data.token, ctrl: pokus, ws: null, pokus: 0, nacteni: 0 };
    relace = r;
    nastavit({ odemceno: true, spojeni: 'pripojuji' });
    void obnovit();
  } catch (e) {
    if (!pokus.signal.aborted) throw e;
  } finally {
    if (prihlaseni === pokus) zrusitPrihlaseni();
  }
}

export const aktivovat = (server: string, kod: string, pin: string) => prihlasit(server, pin, { kod });
export async function odemknout(pin: string) {
  const d = ziskat().hugoDoma;
  if (!d) throw new ApiChyba(-3, 'Telefon není aktivovaný.');
  await prihlasit(d.server, pin, { ucet: d.ucet });
}

function odemcenaRelace() {
  if (!relace) throw new ApiChyba(401, 'Zadejte PIN.');
  return relace;
}

async function pozadavek<T>(r: Relace, cesta: string, method = 'GET', telo?: unknown) {
  try {
    const data = await zavolat<T>(r.server, '/api/rodic' + cesta, {
      token: r.token, signal: r.ctrl.signal, method, body: JSON.stringify(telo),
    });
    if (relace !== r) throw new ApiChyba(401, 'Přístup skončil.');
    return data;
  } catch (e) {
    if (relace === r && e instanceof ApiChyba && (e.status === 401 || e.status === 403)) zamknout(true);
    throw e;
  }
}

/** Odpověď na příkaz patří pouze zápůjčce, pro kterou byl vydán. */
async function proMedvidka<T>(r: Relace, cesta: string, method: 'GET' | 'PUT' | 'POST', zmeny?: Partial<ZmenaNastaveni>) {
  const od = stav.medvidek?.zapujcka.od;
  if (!od) throw new ApiChyba(409, 'Bez zápůjčky.');
  if (method !== 'GET' && stav.spojeni !== 'ano') throw new ApiChyba(0, 'Bez spojení.');
  try {
    // Stejný účet může později dostat další zápůjčku. Centrum ověří začátek i při zpoždění příkazu.
    const telo = method === 'GET' ? undefined : { ...zmeny, od };
    const data = await pozadavek<T>(r, '/medvidek/' + cesta, method, telo);
    if (stav.medvidek?.zapujcka.od !== od) throw new ApiChyba(409, 'Zápůjčka se změnila.');
    return data;
  } catch (e) {
    // Termín může uplynout dřív, než Centrum pošle další živý stav. Účet i schránka zůstávají.
    if (relace === r && stav.medvidek?.zapujcka.od === od && e instanceof ApiChyba && e.status === 409) {
      nastavit({ medvidek: null, nastaveni: null, chyba: null, aktualni: new Date().toISOString() });
      if (method !== 'GET') void obnovit();
    }
    throw e;
  }
}

function jePolozka(p: unknown): p is PolozkaDomov {
  return jeObjekt(p) && typeof p.id === 'string' && typeof p.cas === 'string' && typeof p.nadpis === 'string'
    && typeof p.text === 'string' && typeof p.nalehave === 'boolean' && typeof p.precteno === 'boolean'
    && ['prosba', 'upozorneni', 'souhrn', 'strach', 'zapujcka'].some((typ) => typ === p.typ);
}

function jeMedvidek(m: unknown): m is StavMedvidkaDomov {
  return jeObjekt(m) && jeObjekt(m.zapujcka) && typeof m.zapujcka.do === 'string'
    && typeof m.zapujcka.od === 'string' && m.zapujcka.od.length > 0
    && typeof m.nazev === 'string' && typeof m.online === 'boolean';
}

function precistMedvidka(m: unknown): StavMedvidkaDomov | undefined {
  if (!jeMedvidek(m)) return undefined;
  const { den } = m.zapujcka;
  if (den === undefined || typeof den === 'string') return m;
  // Chybný den nesmí zrušit ovládání ani povolit náhradní datum ze starého pole „do“.
  return { ...m, zapujcka: { ...m.zapujcka, den: '' } };
}

function jeNastaveni(n: unknown): n is NastaveniDomov {
  return jeObjekt(n) && typeof n.hlasitost === 'number' && typeof n.jas === 'number'
    && typeof n.hlas === 'string' && typeof n.jazyk === 'string' && Array.isArray(n.hlasy)
    && n.hlasy.every((h) => jeObjekt(h) && typeof h.id === 'string' && typeof h.nazev === 'string');
}

/** Při souběhu má čerstvá živá zpráva přednost před dříve vyžádaným snímkem. */
export async function obnovit() {
  const r = relace;
  if (!r) return;
  const poradi = ++r.nacteni;
  const pred = stav;
  nastavit({ nacita: true });
  try {
    const [m, polozky] = await Promise.all([
      pozadavek<unknown>(r, '/medvidek'),
      pozadavek<unknown>(r, '/upozorneni'),
    ]);
    if (relace !== r || poradi !== r.nacteni) return;
    const medvidek = pred.medvidek !== stav.medvidek ? stav.medvidek
      : jeObjekt(m) && m.zapujcka === null ? null : precistMedvidka(m);
    if (medvidek === undefined || !Array.isArray(polozky)) throw new ApiChyba(-2, 'Neplatná odpověď.');
    const zpravy = polozky.filter(jePolozka);
    const nove = stav.schranka.filter((p) => !pred.schranka.includes(p));
    const schranka = [...nove, ...zpravy.filter((p) => !nove.some((x) => p.id === x.id))].slice(0, 100);
    const stejna = medvidek && medvidek.zapujcka.od === stav.medvidek?.zapujcka.od;
    nastavit({ medvidek, schranka, chyba: null, aktualni: new Date().toISOString(),
      nastaveni: stejna ? stav.nastaveni : null });
    if (!r.ws) otevrit(r);
    if (medvidek) {
      const predNastaveni = stav.nastaveni;
      const n = await proMedvidka<unknown>(r, 'nastaveni', 'GET');
      if (relace !== r || poradi !== r.nacteni || !stav.medvidek || predNastaveni !== stav.nastaveni) return;
      if (!jeNastaveni(n)) throw new ApiChyba(-2, 'Neplatná odpověď.');
      nastavit({ nastaveni: n });
    }
  } catch (e) {
    if (relace !== r || poradi !== r.nacteni) return;
    if (e instanceof ApiChyba && e.status === 409 && !stav.medvidek) return;
    nastavit({ chyba: popisChyby(e) });
    if (!r.ws && e instanceof ApiChyba && (e.status === 0 || e.status >= 500)) naplanovat(r);
  } finally {
    if (relace === r && poradi === r.nacteni) nastavit({ nacita: false });
  }
}

export async function ulozitNastaveni(z: Partial<ZmenaNastaveni>) {
  const r = odemcenaRelace();
  const n = await proMedvidka<unknown>(r, 'nastaveni', 'PUT', z);
  if (relace !== r || !stav.medvidek || !jeNastaveni(n)) throw new ApiChyba(-2, 'Nastavení se nepodařilo uložit.');
  nastavit({ nastaveni: n });
  return n;
}

export async function najit() {
  return proMedvidka<{ ok: boolean; online: boolean }>(odemcenaRelace(), 'najit', 'POST');
}

export async function precteno(id?: string) {
  const r = relace;
  if (!r) return;
  const pred = stav.schranka;
  try {
    const data = await pozadavek<{ ok: boolean }>(r, '/upozorneni/precteno', 'POST', id ? { id } : {});
    if (relace !== r) return;
    if (!data?.ok) throw new ApiChyba(-2, 'Neplatná odpověď.');
    nastavit({ chyba: null, schranka: stav.schranka.map((p) =>
      (id ? p.id === id : pred.some((x) => p.id === x.id)) ? { ...p, precteno: true } : p) });
  } catch {
    if (relace === r) nastavit({ chyba: 'Označení se neuložilo. Zkuste zprávu označit znovu.' });
  }
}

function prijato(data: unknown) {
  if (!jeObjekt(data)) return;
  if (data.typ === 'stav') {
    const medvidek = data.medvidek === null ? null : precistMedvidka(data.medvidek);
    if (medvidek === undefined) return;
    const zmena = medvidek?.zapujcka.od !== stav.medvidek?.zapujcka.od;
    nastavit({ medvidek, spojeni: 'ano', aktualni: new Date().toISOString(), ...(zmena ? { nastaveni: null } : {}) });
    if (zmena) void obnovit();
    return;
  }
  if (stav.spojeni !== 'ano') return;
  if (data.typ !== 'upozorneni' && data.typ !== 'souhrn' && data.typ !== 'strach') return;
  const p = data.polozka;
  if (!jePolozka(p) || stav.schranka.some((x) => x.id === p.id)) return;
  nastavit({ schranka: [p, ...stav.schranka].slice(0, 100), ...(p.nalehave ? { nalehave: p } : {}) });
}

function naplanovat(r: Relace) {
  if (relace !== r || r.dalsi) return;
  nastavit({ spojeni: 'obnovuji' });
  r.dalsi = setTimeout(() => {
    r.dalsi = undefined;
    if (relace === r) void obnovit();
  }, [1000, 2000, 5000, 10000][Math.min(3, r.pokus++)]);
}

function otevrit(r: Relace) {
  clearTimeout(r.dalsi);
  r.dalsi = undefined;
  try {
    const sock = new WebSocket(wsAdresa(r.server, r.token));
    r.ws = sock;
    const aktivni = () => relace === r && r.ws === sock;
    function hlidat(ms: number) {
      clearTimeout(r.kontrola);
      r.kontrola = setTimeout(() => {
        if (!aktivni()) return;
        zavritSocket(r);
        naplanovat(r);
      }, ms);
    }
    // Relay může socket otevřít před ověřením účtu. Čekáme na úvodní stav z Centra.
    hlidat(10000);
    sock.onmessage = (e) => {
      if (!aktivni()) return;
      let data: unknown;
      try { data = JSON.parse(String(e.data)); } catch { return; }
      prijato(data);
      if (aktivni() && stav.spojeni === 'ano') {
        r.pokus = 0;
        hlidat(50000);
      }
    };
    sock.onclose = (e) => {
      if (!aktivni()) return;
      clearTimeout(r.kontrola);
      r.ws = null;
      if (e.code === 4001) zamknout(true);
      else naplanovat(r);
    };
    sock.onerror = () => { /* onclose nebo časový limit */ };
  } catch {
    naplanovat(r);
  }
}
