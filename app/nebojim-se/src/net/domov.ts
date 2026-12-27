/** Hugo domů je dobrovolná, samostatně zamykaná část rodičovské aplikace. */
import { AppState } from 'react-native';
import { useSyncExternalStore } from 'react';
import { jeObjekt } from '../store/obnova';
import { ziskat, zmenit } from '../store/store';
import { adresaCentra, ApiChyba, kodProSpojeni, wsAdresa, zavolat } from './api';
import { ulozisteTokenu } from './ulozisteTokenu';
import type { NastaveniDomov, PolozkaDomov, PrihlaseniDomov, StavMedvidkaDomov, ZmenaNastaveni } from './domovTypy';

const pristup = ulozisteTokenu('hugo_domov_token');
export interface Domov {
  odemceno: boolean;
  nacita: boolean;
  oznacuje: boolean;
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
  odemceno: false, nacita: false, oznacuje: false, spojeni: 'ne', medvidek: undefined,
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
export function zavritNalehave(zobrazena: PolozkaDomov) {
  // Mezi dotykem a jeho uvolněním může přijít další naléhavá zpráva.
  if (stav.odemceno && stav.nalehave === zobrazena) nastavit({ nalehave: null });
}

export function popisChyby(e: unknown) {
  const kod = e instanceof ApiChyba ? e.status : null;
  if (kod === 0) return 'Centrum neodpovídá. Zkontrolujte připojení a zkuste to znovu.';
  if (kod === 404 || kod === 405 || kod === 501) return 'Kód neplatí nebo Hugo domů zde není dostupný. Ověřte kód a adresu u sestřičky. Přípravu i návštěvu můžete dál používat.';
  if (kod === 429 || kod === 423) return 'Příliš mnoho pokusů. Počkejte prosím a zkuste to znovu později.';
  if (kod === 409) return 'Zápůjčka se změnila. Zkontrolujte aktuální stav medvídka.';
  if (kod === 401 || kod === 403 || kod === 410) return 'Ověřte PIN nebo požádejte sestřičku o nový aktivační kód.';
  if (kod === -1) return 'Zkontrolujte adresu centra. Použijte HTTPS.';
  if (kod === -2) return 'Odpověď centra se nepodařilo ověřit. Obnovte údaje.';
  if (kod === -3) return 'Telefon nemá přístup k uloženému přihlášení. Zkuste to znovu nebo telefon znovu aktivujte.';
  if (kod === -4) return 'Čekáme na odpověď centra.';
  return 'Nepodařilo se spojit s centrem. Zkuste to znovu.';
}

interface Relace {
  server: string;
  token: string;
  ctrl: AbortController;
  ws: WebSocket | null;
  pokus: number;
  nacteni: number;
  prikazy: Set<string>;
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
    const r: Relace = { server, token: data.token, ctrl: pokus, ws: null, pokus: 0, nacteni: 0, prikazy: new Set() };
    relace = r;
    nastavit({ odemceno: true, spojeni: 'pripojuji' });
    void obnovit();
  } catch (e) {
    if (!pokus.signal.aborted) throw e;
  } finally {
    if (prihlaseni === pokus) zrusitPrihlaseni();
  }
}

export async function aktivovat(server: string, kod: string, pin: string) {
  return prihlasit(server, pin, { kod: kodProSpojeni(kod) });
}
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

/** Příkaz i odpověď patří zápůjčce na obrazovce, ze které rodič příkaz odeslal. */
async function proMedvidka(r: Relace, od: string | undefined, cesta: 'nastaveni' | 'najit',
  method: 'GET' | 'PUT' | 'POST', zmeny?: Partial<ZmenaNastaveni>) {
  const spojeni = r.ws;
  if (!od || stav.medvidek?.zapujcka.od !== od) throw new ApiChyba(409, 'Zápůjčka se změnila.');
  if (method !== 'GET' && stav.spojeni !== 'ano') throw new ApiChyba(0, 'Bez spojení.');
  if (method === 'PUT' && (!stav.nastaveni || !jeNastaveni({ ...stav.nastaveni, ...zmeny }))) {
    throw new ApiChyba(-2, 'Neplatné nastavení.');
  }
  const prikaz = method === 'GET' ? null : od + '/' + cesta;
  if (prikaz && r.prikazy.has(prikaz)) throw new ApiChyba(-4, 'Příkaz už byl odeslán.');
  if (prikaz) r.prikazy.add(prikaz);
  try {
    // Stejný účet může později dostat další zápůjčku. Centrum ověří začátek i při zpoždění příkazu.
    const telo = method === 'GET' ? undefined : { ...zmeny, od };
    const data = await pozadavek<unknown>(r, '/medvidek/' + cesta, method, telo);
    if (stav.medvidek?.zapujcka.od !== od) throw new ApiChyba(409, 'Zápůjčka se změnila.');
    if (method !== 'GET' && (r.ws !== spojeni || stav.spojeni !== 'ano')) throw new ApiChyba(0, 'Bez spojení.');
    return data;
  } catch (e) {
    // Termín může uplynout dřív, než Centrum pošle další živý stav. Účet i schránka zůstávají.
    if (relace === r && stav.medvidek?.zapujcka.od === od && e instanceof ApiChyba && e.status === 409) {
      nastavit({ medvidek: null, nastaveni: null, chyba: null, aktualni: new Date().toISOString() });
      if (method !== 'GET') void obnovit();
    }
    throw e;
  } finally {
    if (prikaz) r.prikazy.delete(prikaz);
  }
}

const jeId = (id: unknown): id is string => typeof id === 'string'
  && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
const cele = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
const skore = (v: unknown) => v === null || cele(v, 5);

/** Datum bez času přijímáme jen u staršího termínu vrácení. Date.parse samo opraví i 31. duben. */
function jeCas(v: unknown, iDen = false): v is string {
  if (typeof v !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}/.test(v)) return false;
  if (!(iDen && v.length === 10) && !/^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/.test(v.slice(10))) return false;
  return Number.isFinite(Date.parse(v)) && new Date(v.slice(0, 10)).getUTCDate() === Number(v.slice(8, 10));
}

function jePolozka(p: unknown): p is PolozkaDomov {
  return jeObjekt(p) && jeId(p.id) && jeCas(p.cas) && typeof p.nadpis === 'string' && p.nadpis.trim().length > 0
    && typeof p.text === 'string' && typeof p.nalehave === 'boolean' && typeof p.precteno === 'boolean'
    && (p.strach === undefined || (jeObjekt(p.strach) && skore(p.strach.pred) && skore(p.strach.po)))
    && ['prosba', 'upozorneni', 'souhrn', 'strach', 'zapujcka'].some((typ) => typ === p.typ);
}

function jeMedvidek(m: unknown): m is StavMedvidkaDomov {
  return jeObjekt(m) && jeObjekt(m.zapujcka) && jeCas(m.zapujcka.od) && jeCas(m.zapujcka.do, true)
    && typeof m.nazev === 'string' && m.nazev.trim().length > 0
    && typeof m.online === 'boolean' && typeof m.mluvi === 'boolean'
    && (m.baterie === null || cele(m.baterie, 100))
    && (m.posledni_rozhovor === null || jeCas(m.posledni_rozhovor));
}

function precistMedvidka(m: unknown): StavMedvidkaDomov | undefined {
  if (!jeMedvidek(m)) return undefined;
  const { den } = m.zapujcka;
  if (den === undefined || typeof den === 'string') return m;
  // Chybný den nesmí zrušit ovládání ani povolit náhradní datum ze starého pole „do“.
  return { ...m, zapujcka: { ...m.zapujcka, den: '' } };
}

function jeNastaveni(n: unknown): n is NastaveniDomov {
  if (!jeObjekt(n) || !cele(n.hlasitost, 100) || !cele(n.jas, 100) || typeof n.online !== 'boolean'
    || !['cs', 'uk', 'en', 'sk'].some((j) => j === n.jazyk) || typeof n.hlas !== 'string' || !Array.isArray(n.hlasy)) return false;
  const hlasy = new Set<string>();
  for (const h of n.hlasy) {
    if (!jeObjekt(h) || typeof h.id !== 'string' || !/^[A-Za-z0-9]{15,40}$/.test(h.id)
      || hlasy.has(h.id) || typeof h.nazev !== 'string' || !h.nazev.trim()) return false;
    hlasy.add(h.id);
  }
  return n.hlas === '' || hlasy.has(n.hlas);
}

/** Starší snímek ani opožděné nastavení nesmí znovu povolit neověřené ovládání. */
function neplatnyStav(r: Relace) {
  ++r.nacteni;
  zavritSocket(r);
  nastavit({ medvidek: undefined, nastaveni: null, nacita: false, spojeni: 'obnovuji',
    chyba: 'Stav medvídka se nepodařilo ověřit. Obnovte údaje.' });
  naplanovat(r);
}

function spojitZpravy(pred: PolozkaDomov[], polozky: unknown): PolozkaDomov[] | null {
  if (!Array.isArray(polozky) || polozky.length > 100 || !polozky.every(jePolozka)
    || new Set(polozky.map((p) => p.id)).size !== polozky.length) return null;
  // Nové zprávy ponecháme nahoře. Potvrzené přečtení nesmí starší snímek odvolat ani změnit pořadí.
  const puvodni = new Set(pred.map((p) => p.id));
  const nove = stav.schranka.filter((p) => !puvodni.has(p.id));
  const zname = new Set(nove.map((p) => p.id));
  const prectene = new Set(stav.schranka.filter((p) => p.precteno).map((p) => p.id));
  const zpravy = polozky.filter((p) => !zname.has(p.id)).map((p) => prectene.has(p.id) ? { ...p, precteno: true } : p);
  return [...nove, ...zpravy].slice(0, 100);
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
    if (medvidek === undefined) return neplatnyStav(r);
    const schranka = spojitZpravy(pred.schranka, polozky);
    const stejna = medvidek && medvidek.zapujcka.od === stav.medvidek?.zapujcka.od;
    nastavit({ medvidek, schranka: schranka ?? stav.schranka, aktualni: new Date().toISOString(),
      chyba: schranka ? null : 'Zprávy se nepodařilo ověřit. Obnovte schránku.',
      nastaveni: stejna ? stav.nastaveni : null });
    if (!r.ws) otevrit(r);
    if (medvidek) {
      const predNastaveni = stav.nastaveni;
      const n = await proMedvidka(r, medvidek.zapujcka.od, 'nastaveni', 'GET');
      if (relace !== r || poradi !== r.nacteni || !stav.medvidek || predNastaveni !== stav.nastaveni) return;
      if (!jeNastaveni(n)) {
        nastavit({ nastaveni: null });
        throw new ApiChyba(-2, 'Neplatné nastavení.');
      }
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

export async function ulozitNastaveni(z: Partial<ZmenaNastaveni>, od = stav.medvidek?.zapujcka.od) {
  const r = odemcenaRelace();
  const zmeny = { ...z };
  const n = await proMedvidka(r, od, 'nastaveni', 'PUT', zmeny);
  if (relace !== r || stav.medvidek?.zapujcka.od !== od) throw new ApiChyba(409, 'Přístup skončil.');
  if (!jeNastaveni(n) || (Object.keys(zmeny) as (keyof ZmenaNastaveni)[]).some((k) => n[k] !== zmeny[k])) {
    nastavit({ nastaveni: null, chyba: 'Uložení nastavení se nepodařilo ověřit. Obnovte údaje.' });
    throw new ApiChyba(-2, 'Neplatné nastavení.');
  }
  nastavit({ nastaveni: n });
  return n;
}

export async function najit(od = stav.medvidek?.zapujcka.od) {
  const r = odemcenaRelace();
  const data = await proMedvidka(r, od, 'najit', 'POST');
  if (relace !== r || stav.medvidek?.zapujcka.od !== od) throw new ApiChyba(409, 'Přístup skončil.');
  if (!jeObjekt(data) || typeof data.ok !== 'boolean' || typeof data.online !== 'boolean' || (data.ok && !data.online)) {
    throw new ApiChyba(-2, 'Hledání nelze ověřit.');
  }
  return { ok: data.ok, online: data.online };
}

const chybaOznaceni = 'Označení se možná neuložilo. Obnovte zprávy a zkontrolujte, které zbývá přečíst.';

/** Výběr patří k zobrazené schránce. Novější zprávy nejsou součástí tohoto potvrzení. */
export async function precteno(id?: string, vyber?: readonly string[]): Promise<void> {
  const r = relace;
  if (!r || stav.oznacuje) return;
  if (vyber !== undefined && !Array.isArray(vyber)) {
    nastavit({ chyba: chybaOznaceni });
    return;
  }
  const neprecteneIds = new Set(stav.schranka.filter((p) => !p.precteno).map((p) => p.id));
  const zpravy = id === undefined ? [...(vyber ?? neprecteneIds)] : [id];
  if (!zpravy.length) return;
  const vybrane = new Set(zpravy);
  if ((id !== undefined && vyber !== undefined) || zpravy.length > 100 || vybrane.size !== zpravy.length
    || !zpravy.every((z) => jeId(z) && neprecteneIds.has(z))) {
    nastavit({ chyba: chybaOznaceni });
    return;
  }
  nastavit({ oznacuje: true });
  try {
    const data = await pozadavek<unknown>(r, '/upozorneni/precteno', 'POST', id === undefined ? { zpravy } : { id });
    if (relace !== r) return;
    if (!jeObjekt(data) || data.ok !== true) throw new ApiChyba(-2, 'Chybí potvrzení.');
    const prijate = data.zpravy;
    const shoda = id === undefined
      ? Object.keys(data).length === 2 && Array.isArray(prijate) && prijate.length === zpravy.length
        && zpravy.every((z, i) => prijate[i] === z)
      : Object.keys(data).length === 1;
    if (!shoda) throw new ApiChyba(-2, 'Výběr se neshoduje.');
    nastavit({ chyba: stav.chyba === chybaOznaceni ? null : stav.chyba,
      schranka: stav.schranka.map((p) => vybrane.has(p.id) ? { ...p, precteno: true } : p) });
  } catch {
    if (relace === r) nastavit({ chyba: chybaOznaceni });
  } finally {
    if (relace === r) nastavit({ oznacuje: false });
  }
}

function prijato(r: Relace, data: unknown): boolean {
  if (!jeObjekt(data)) return false;
  if (data.typ === 'stav') {
    const medvidek = data.medvidek === null ? null : precistMedvidka(data.medvidek);
    if (medvidek === undefined) {
      neplatnyStav(r);
      return false;
    }
    const zmena = medvidek?.zapujcka.od !== stav.medvidek?.zapujcka.od;
    nastavit({ medvidek, spojeni: 'ano', aktualni: new Date().toISOString(), ...(zmena ? { nastaveni: null } : {}) });
    if (zmena) void obnovit();
    return true;
  }
  if (stav.spojeni !== 'ano') return false;
  if (data.typ === 'ping') return typeof data.ts === 'number' && Number.isSafeInteger(data.ts) && data.ts > 0;
  if (data.typ !== 'upozorneni' && data.typ !== 'souhrn' && data.typ !== 'strach') return false;
  const p = data.polozka;
  if (!jePolozka(p) || stav.schranka.some((x) => x.id === p.id)) return false;
  if (data.typ !== (p.typ === 'strach' || p.typ === 'souhrn' ? p.typ : 'upozorneni')) return false;
  nastavit({ schranka: [p, ...stav.schranka].slice(0, 100), ...(p.nalehave ? { nalehave: p } : {}) });
  return true;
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
      if (prijato(r, data) && aktivni()) {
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
