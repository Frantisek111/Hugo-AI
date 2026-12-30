/** Typovaný klient API. Kontrakt viz src/shared/api.ts. */
import type { FhirOperace, HledaniPacientu, IrisStav, IrisTest, NabidkaPacientu, NavstevaFhir, ProfilHugo, ProfilRequest, UcinekHuga } from '@shared/iris';
import { Diagnostika, type ApiError, type ExportNahled, type NewDeviceRequest, type UpravaZarizeni, type ZapisVysledek } from '@shared/api';
import { NEPREVZATE_PRIVOLANI, RevizeVyreseni, Upozorneni, ZMENA_UPOZORNENI, type Dnes, type FirmwareSoubor, type ParovaniRequest, type PrikazRequest, type PrikazVysledek, type PuvodniZarizeniParovani, type SouhrnDne, type UlozenaUdalost, type VydatRequest } from '@shared/udalosti';
import type { Jazyk, Krok } from '@shared/protokol';
import { SpravovanyUcet, UcetSHeslem, UcetStav, type NovyUzivatel, type PrvniSpravce, type UpravaUzivatele, type UzivatelVerejny, type ZaznamCinnosti } from '@shared/ucty';
import type { NovaNavsteva, StavNavstevy } from '@shared/rodic';
import type { Navsteva, Vysledky } from '@shared/vysetreni';
import { Device, type HistoryEntry, type Settings, type SettingsPatch, type Snapshot, type StavTajne, type WifiProfil } from '@shared/schema';
import { z } from 'zod';
import { VOICE_ID_VZOR, type HlasOddeleni, type SeznamHlasu } from '@shared/hlas';
import { cilPredani, type CilPredani } from '@shared/predani';
import type { CilZapujcky, NovyUcetRodice, UcetRodiceSestra, Zapujcka } from '@shared/domov';
import { hlavickyPohledu, jinyPohled, revizePohledu } from './ucty/pohled';
import { potvrzenaUprava } from './lib/upravaZarizeni';
import { aktivaceRodice, potvrzenaZapujcka, prehledDomova, zalozenyUcet } from './lib/potvrzeniDomova';
import { cekajiciNavstevy, pozvankaRodice, uzavrenaNavsteva, zalozenaNavsteva } from './lib/potvrzeniNavstev';
import { potvrzeneNastaveni, revizeSekce, type RevizeNastaveni, ZMENA_NASTAVENI } from './lib/potvrzeniNastaveni';
import { potvrzenaTajna, seznamTajnych, stavTajne } from './lib/stavTajnych';

export class ApiChyba extends Error {
  constructor(public status: number, public data: ApiError) {
    super(data.chyba);
  }
}

/**
 * FÁZE 4: relace je httpOnly cookie `hugo_relace`, kterou nastavuje server; skript ji nevidí.
 * Obrazovky se o změně relace dozvědí přes tyto odběry (viz ucty/ucet.ts):
 *   401 = nikdo není přihlášený (nebo uživatele deaktivovali), 423 = obrazovka je zamčená.
 */
type ZmenaRelace = 401 | 423 | 'jinyPohled';
const naRelaci = new Set<(status: ZmenaRelace) => void>();
export function odebiratZmenyRelace(fn: (status: ZmenaRelace) => void): () => void {
  naRelaci.add(fn);
  return () => naRelaci.delete(fn);
}
const oznamitRelaci = (status: ZmenaRelace) => naRelaci.forEach((f) => f(status));

/** Cesty, u kterých 401/423 nic neznamená (přihlášení samo, odemčení, dotaz na stav). */
const BEZ_OZNAMENI = /^\/api\/ucet\/(stav|prihlasit|prvni-spravce|odemknout)$/;
const BEZ_POHLEDU = /^\/api\/ucet\/(stav|prihlasit|prvni-spravce)$/;

const NEDOSTUPNE = 'HUGO Centrum neodpovídá. Zkontrolujte připojení a zkuste to znovu.';
const NEPLATNA_ODPOVED = 'Odpověď HUGO Centra se nepodařilo načíst. Obnovte stránku a zkontrolujte stav.';

function overitRelaciOdpovedi(res: Response, url: string, pohled?: string): void {
  if (pohled !== revizePohledu()) return;
  if (jinyPohled(res)) oznamitRelaci('jinyPohled');
  else if ((res.status === 401 || res.status === 423) && !BEZ_OZNAMENI.test(url)) oznamitRelaci(res.status);
}

const MISTNI = { mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error' } as const;

async function pozadavek<T>(url: string, init: RequestInit, ocekavanyStav?: number): Promise<T> {
  const pohled = revizePohledu();
  const hlavicky = BEZ_POHLEDU.test(url) ? init.headers : hlavickyPohledu(init.headers);
  let res: Response;
  try {
    res = await fetch(url, { ...init, ...MISTNI, headers: hlavicky });
  } catch {
    throw new ApiChyba(0, { chyba: NEDOSTUPNE });
  }
  if (!init.signal?.aborted) overitRelaciOdpovedi(res, url, pohled);
  if (res.ok && ocekavanyStav !== undefined && res.status !== ocekavanyStav) {
    throw new ApiChyba(res.status, { chyba: NEPLATNA_ODPOVED });
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => undefined);
  if (!res.ok) {
    // Chybové stránky prostředníka ani interní texty Fastify do rozhraní nepatří.
    const chyba = typeof data?.chyba === 'string' ? data.chyba.trim() : '';
    const nahradni = res.status === 401 ? 'Přihlaste se znovu.'
      : res.status === 423 ? 'Obrazovka je zamčená.'
      : res.status === 403 ? 'Na tuto akci nemáte oprávnění.'
      : res.status === 429 ? 'Příliš mnoho pokusů. Zkuste to za chvíli.'
      : 'Požadavek se nepodařilo dokončit. Zkontrolujte stav a zkuste to znovu.';
    throw new ApiChyba(res.status, chyba && chyba !== res.statusText ? { ...data, chyba } : { chyba: nahradni });
  }
  if (pohled !== revizePohledu() && !BEZ_POHLEDU.test(url)) {
    throw new ApiChyba(409, { chyba: 'Přihlášení se mezitím změnilo. Zkontrolujte aktuální účet.' });
  }
  if (data === undefined) throw new ApiChyba(res.status, { chyba: NEPLATNA_ODPOVED });
  return data as T;
}

async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal, ocekavanyStav?: number,
  headers?: Record<string, string>): Promise<T> {
  return pozadavek<T>(url, {
    method, signal,
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, ocekavanyStav);
}

function overitUcet(data: unknown): UcetStav {
  const stav = UcetStav.safeParse(data);
  if (!stav.success) throw new ApiChyba(200, { chyba: NEPLATNA_ODPOVED });
  return stav.data;
}

/** Limit zahrnuje i čtení těla odpovědi. Opakujeme pouze dotaz na stav. */
async function nacistUcet(): Promise<UcetStav> {
  return overitUcet(await sLhutou(
    (signal) => call<unknown>('GET', '/api/ucet/stav', undefined, signal),
    10_000, () => new ApiChyba(0, { chyba: NEDOSTUPNE }),
  ));
}

const NEPOTVRZENY_UCET = {
  'prvni-spravce': 'Centrum nepotvrdilo vytvoření správce. Zkontrolujte připojení a obnovte stránku.',
  prihlasit: 'Centrum nepotvrdilo přihlášení. Zkontrolujte připojení a přihlaste se znovu.',
  odemknout: 'Centrum nepotvrdilo odemknutí. Obrazovka zůstává zamčená.',
  zamknout: 'Obrazovka je zamčená jen tady. Centrum zatím zamčení nepotvrdilo.',
  'zmenit-heslo': 'Centrum nepotvrdilo změnu hesla. Při dalším přihlášení ověřte, zda platí nové heslo.',
  pin: 'Centrum nepotvrdilo změnu PINu. K odemknutí použijte heslo.',
  odhlasit: 'Centrum nepotvrdilo odhlášení. Přihlaste se znovu.',
  aktivita: NEDOSTUPNE,
};

async function zapisUctu(cesta: keyof typeof NEPOTVRZENY_UCET, data?: unknown): Promise<unknown> {
  const chyba = NEPOTVRZENY_UCET[cesta];
  try {
    return await sLhutou(
      (signal) => call<unknown>('POST', '/api/ucet/' + cesta, data, signal),
      10_000, () => new ApiChyba(408, { chyba }),
    );
  } catch (e) {
    if (e instanceof ApiChyba && e.status === 0) throw new ApiChyba(0, { chyba });
    throw e;
  }
}

async function zmenitUcet(
  cesta: Exclude<keyof typeof NEPOTVRZENY_UCET, 'aktivita' | 'odhlasit'>,
  data?: unknown,
  odpovida?: (u: UzivatelVerejny) => boolean,
): Promise<UcetStav> {
  const stav = overitUcet(await zapisUctu(cesta, data));
  if (!stav.uzivatel || stav.zamceno !== (cesta === 'zamknout') || (odpovida && !odpovida(stav.uzivatel))) {
    throw new ApiChyba(200, { chyba: NEPLATNA_ODPOVED });
  }
  return stav;
}

async function potvrditBezObsahu(cesta: 'aktivita' | 'odhlasit'): Promise<void> {
  if (await zapisUctu(cesta) !== undefined) throw new ApiChyba(200, { chyba: NEPLATNA_ODPOVED });
}

const stejneCislo = (u: UzivatelVerejny, cislo: string) => u.osobni_cislo.trim().toLowerCase() === cislo.trim().toLowerCase();

const e = encodeURIComponent;

const SeznamUctu = SpravovanyUcet.array().refine((ucty) =>
  new Set(ucty.map((u) => u.id)).size === ucty.length &&
  new Set(ucty.map((u) => u.osobni_cislo.trim().toLowerCase())).size === ucty.length);

async function seznamUctu(signal?: AbortSignal): Promise<SpravovanyUcet[]> {
  if (!revizePohledu()) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
  const data = await sLhutou(
    (s) => call<unknown>('GET', '/api/uzivatele', undefined, s),
    10_000, () => new ApiChyba(408, { chyba: NEDOSTUPNE }), signal,
  );
  const seznam = SeznamUctu.safeParse(data);
  if (!seznam.success) throw new ApiChyba(200, { chyba: 'Seznam uživatelů se nepodařilo ověřit.' });
  return seznam.data;
}

type VystaveniHesla = { akce: 'pridat'; data: NovyUzivatel } | { akce: 'reset-hesla'; cil: SpravovanyUcet };
type ZmenaPristupu = { akce: 'upravit'; cil: SpravovanyUcet; data: UpravaUzivatele }
  | { akce: 'aktivovat' | 'deaktivovat'; cil: SpravovanyUcet };
type ZmenaUzivatele = VystaveniHesla | ZmenaPristupu;

function odpovidaZmenaUzivatele(u: SpravovanyUcet, z: ZmenaUzivatele): boolean {
  const pred = z.akce === 'pridat' ? z.data : z.cil;
  const uprava = z.akce === 'upravit' ? z.data : undefined;
  const role = uprava?.role ?? pred.role;
  const oddeleni = new Set(role === 'spravce' ? [] : (uprava?.oddeleni ?? pred.oddeleni).map((o) => o.trim()));
  const jmeno = uprava?.jmeno?.trim() ?? (z.akce === 'pridat' ? z.data.jmeno.trim() : z.cil.jmeno);
  if (!stejneCislo(u, pred.osobni_cislo) || u.jmeno !== jmeno
    || u.role !== role || u.oddeleni.length !== oddeleni.size || u.oddeleni.some((o) => !oddeleni.delete(o))) return false;
  if (z.akce === 'pridat') return u.aktivni && u.musi_zmenit_heslo && u.ma_pin === !!z.data.pin;
  if (u.id !== z.cil.id || u.revize_uctu === z.cil.revize_uctu) return false;
  if (z.akce === 'reset-hesla') return u.aktivni && u.musi_zmenit_heslo && !u.ma_pin;
  return u.aktivni === (z.akce === 'upravit' ? z.cil.aktivni : z.akce === 'aktivovat')
    && u.ma_pin === z.cil.ma_pin && u.musi_zmenit_heslo === z.cil.musi_zmenit_heslo;
}

/** Ztracená odpověď neznamená neprovedený zápis. Nikdy automaticky nevystavovat další heslo. */
function zmenitUzivatele(z: VystaveniHesla, signal?: AbortSignal): Promise<UcetSHeslem>;
function zmenitUzivatele(z: ZmenaPristupu, signal?: AbortSignal): Promise<SpravovanyUcet>;
async function zmenitUzivatele(z: ZmenaUzivatele, signal?: AbortSignal) {
  if (!revizePohledu()) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
  const cil = 'cil' in z ? z.cil : undefined;
  const url = '/api/uzivatele' + (cil ? '/' + e(cil.id) : '')
    + (z.akce === 'upravit' || z.akce === 'pridat' ? '' : '/' + z.akce);
  const headers = new Headers();
  if (cil) headers.set('X-Hugo-Ucet', cil.revize_uctu);
  if ('data' in z) headers.set('Content-Type', 'application/json');
  const chyba = 'Centrum změnu nepotvrdilo. Než budete pokračovat, zkontrolujte účet v seznamu.';
  let data: unknown;
  try {
    data = await sLhutou((s) => pozadavek<unknown>(url, {
      method: z.akce === 'upravit' ? 'PUT' : 'POST', headers, signal: s,
      body: 'data' in z ? JSON.stringify(z.data) : undefined,
    }), 10_000, () => new ApiChyba(408, { chyba }), signal);
  } catch (err) {
    if (err instanceof ApiChyba && err.status >= 400 && err.status < 500) throw err;
    throw new ApiChyba(err instanceof ApiChyba ? err.status : 0, { chyba });
  }
  if (z.akce === 'pridat' || z.akce === 'reset-hesla') {
    const r = UcetSHeslem.safeParse(data);
    if (r.success && odpovidaZmenaUzivatele(r.data.uzivatel, z)) return r.data;
  } else {
    const r = SpravovanyUcet.safeParse(data);
    if (r.success && odpovidaZmenaUzivatele(r.data, z)) return r.data;
  }
  throw new ApiChyba(200, { chyba });
}

async function upozorneni(signal?: AbortSignal): Promise<Upozorneni[]> {
  const chyba = 'Seznam upozornění se nepodařilo ověřit. Načtěte ho znovu.';
  let data: unknown;
  try {
    data = await call<unknown>('GET', '/api/upozorneni', undefined, signal, 200);
  } catch (e) {
    throw new ApiChyba(e instanceof ApiChyba ? e.status : 0, { chyba });
  }
  const r = Upozorneni.array().safeParse(data);
  if (!r.success || r.data.some((u) => !u.id.trim() || !u.zarizeni.trim())
      || new Set(r.data.map((u) => u.id)).size !== r.data.length) throw new ApiChyba(200, { chyba });
  return r.data;
}

type Reakce =
  | { akce: 'jdu'; telo?: undefined }
  | { akce: 'vyreseno'; telo: { revize: string; poznamka?: string } }
  | { akce: 'ponechat'; telo: { ponechat: boolean } };

const NEPOTVRZENO = {
  jdu: 'Centrum nepotvrdilo převzetí. Ověřte s ostatními na oddělení, kdo přivolání přebírá.',
  vyreseno: 'Centrum nepotvrdilo změnu. Zkontrolujte stav v seznamu upozornění.',
  ponechat: 'Centrum nepotvrdilo změnu. Zkontrolujte volbu „Ponechat pro hlášení“.',
};

function odpovidaZmena(u: Upozorneni, r: Reakce) {
  if (r.akce === 'ponechat') return u.ponechat === r.telo.ponechat;
  if (r.akce === 'jdu') return u.stav === 'jde' && !!u.jde_kdo?.trim() && Number.isFinite(Date.parse(u.jde_cas ?? ''));
  return u.stav === 'vyreseno' && !!u.vyreseno_kdo?.trim() && Number.isFinite(Date.parse(u.vyreseno_cas ?? ''))
    && u.poznamka === r.telo.poznamka;
}

/** I po ztrátě odpovědi mohl být zápis úspěšný. Další krok určí obsluha podle živého seznamu. */
async function potvrditUpozorneni(id: string, r: Reakce): Promise<Upozorneni> {
  const nejiste = (status: number) => new ApiChyba(status, { chyba: NEPOTVRZENO[r.akce] });
  let data: unknown;
  try {
    data = await sLhutou(
      (signal) => call<unknown>('POST', `/api/upozorneni/${e(id)}/${r.akce}`, r.telo, signal, 200),
      10_000, () => nejiste(408),
    );
  } catch (e) {
    const status = e instanceof ApiChyba ? e.status : 0;
    if (status === 409 && e instanceof ApiChyba && [
      'Upozornění už bylo převzato.', 'Upozornění už bylo vyřešeno.', ZMENA_UPOZORNENI, NEPREVZATE_PRIVOLANI,
      'Tohle upozornění nikoho nepřivolává. Označte ho jako vyřešené.',
    ].includes(e.message)) throw new ApiChyba(409, { chyba: e.message });
    const duvod: Record<number, string> = {
      400: 'Zkontrolujte zadané údaje.', 401: 'Přihlaste se znovu.', 403: 'Na tuto akci nemáte oprávnění.',
      404: 'Upozornění nebylo nalezeno.', 423: 'Obrazovka je zamčená.', 429: 'Příliš mnoho pokusů. Zkuste to za chvíli.',
    };
    if (duvod[status]) throw new ApiChyba(status, { chyba: duvod[status] });
    throw nejiste(status);
  }
  const odpoved = Upozorneni.safeParse(data);
  if (!odpoved.success || odpoved.data.id !== id || !odpovidaZmena(odpoved.data, r)) throw nejiste(200);
  return odpoved.data;
}

async function vyreseno(id: string, poznamka: string | undefined, revize: string | undefined) {
  if (!revizePohledu()) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
  if (!id.trim() || !revize || !RevizeVyreseni.safeParse(revize).success) throw new ApiChyba(409, { chyba: ZMENA_UPOZORNENI });
  const text = poznamka?.trim();
  if (text && text.length > 300) throw new ApiChyba(400, { chyba: 'Poznámka může mít nejvýše 300 znaků.' });
  return potvrditUpozorneni(id, { akce: 'vyreseno', telo: { revize, ...(text && { poznamka: text }) } });
}

async function ulozitZarizeni(id: string, uprava: UpravaZarizeni): Promise<Device> {
  if (!revizePohledu()) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
  const nejiste = (status: number) => new ApiChyba(status, {
    chyba: 'Centrum nepotvrdilo uložení. Než změnu zopakujete, zkontrolujte aktuální nastavení medvídka.',
  });
  let odpoved: unknown;
  try {
    odpoved = await sLhutou(
      (signal) => call<unknown>('PUT', `/api/zarizeni/${e(id)}`, uprava, signal),
      10_000, () => nejiste(408),
    );
  } catch (error) {
    if (error instanceof ApiChyba && error.status >= 400 && error.status < 500 && error.status !== 408) throw error;
    throw nejiste(error instanceof ApiChyba ? error.status : 0);
  }
  const potvrzeni = potvrzenaUprava(id, uprava, odpoved);
  if (!potvrzeni) throw nejiste(200);
  return potvrzeni;
}

/** Jediný pokus. Neúplná odpověď po zápisu neříká, jestli se změna provedla. */
export async function potvrzenyZapis<T>(
  method: 'DELETE' | 'POST' | 'PUT', url: string, data: unknown, lhuta: number, hlaska: string,
  overit: (odpoved: unknown) => T | null, zruseni?: AbortSignal, headers?: Record<string, string>,
): Promise<T> {
  if (!revizePohledu()) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
  const nejiste = () => new ApiChyba(0, { chyba: hlaska });
  try {
    const odpoved = await sLhutou(
      (signal) => call<unknown>(method, url, data, signal, 200, headers),
      lhuta, nejiste, zruseni,
    );
    if (zruseni?.aborted) throw nejiste();
    const potvrzeni = overit(odpoved);
    if (potvrzeni === null) throw nejiste();
    return potvrzeni;
  } catch (error) {
    if (error instanceof ApiChyba && error.status >= 400 && error.status < 500 && error.status !== 408) throw error;
    if (error instanceof ApiChyba && error.status === 503 && method === 'POST'
      && (url === '/api/parovani' || url.endsWith('/odparovat'))
      && (error.message === 'Přístup medvídka se nepodařilo zrušit. Zkontrolujte úložiště Centra a párování.'
        || error.message === 'Původní přístup byl zrušen. Záznam zůstal bez párování. Obnovte seznam a ověřte medvídka i jeho umístění.')) throw error;
    if (error instanceof ApiChyba && error.status === 503 && method === 'POST'
      && (url.endsWith('/rodic') || url.startsWith('/api/domov/ucty') || url.endsWith('/domov'))
      && (error.message === 'Přístup pro rodiče není nastavený. Požádejte správce Centra.'
        || error.message === 'Spojení s aplikací rodičů se přerušilo. Zkuste to po obnovení spojení.')) throw error;
    throw nejiste();
  }
}

const VYSLEDEK_PRIKAZU = z.object({ ok: z.boolean(), zprava: z.string().max(300) }).strict();
const VYSLEDEK_PREDANI = VYSLEDEK_PRIKAZU.extend({ ok: z.literal(true), odlozeno: z.boolean() });
const NEPOTVRZENY_PRIKAZ = {
  vydat: 'Centrum nepotvrdilo vydání. Medvídka zatím nepředávejte dítěti. Zkontrolujte aktuální návštěvu a stav medvídka.',
  vratit: 'Centrum nepotvrdilo vrácení. Než medvídka předáte dalšímu dítěti, ověřte smazání údajů.',
  faze: 'Centrum nepotvrdilo krok vyšetření. Před dalším krokem zkontrolujte, co medvídek hlásí.',
  souhrn: 'Centrum nepotvrdilo žádost o souhrn. Zkontrolujte, zda už souhrn nepřišel.',
  rict: 'Centrum nepotvrdilo odeslání zprávy. Než ji pošlete znovu, ověřte, zda ji medvídek už neřekl.',
  'zkusit-hlas': 'Centrum nepotvrdilo zkoušku hlasu. Zkontrolujte medvídka.',
  kontext: 'Centrum nepotvrdilo odeslání profilu. Zkontrolujte připojení medvídka.',
  prikaz: 'Centrum nepotvrdilo příkaz. Než ho zopakujete, zkontrolujte stav medvídka.',
};
const ZNAME_ODMITNUTI = new Set([
  'Medvídek je odpojený.', 'Medvídek neodpověděl.', 'Medvídek příkaz odmítl.',
  'Medvídek už je v rozhovoru.', 'Po aktualizaci počkejte na nové připojení medvídka.',
]);

/** Server čeká na potvrzení až 8 s. Pouze vydání a vrácení mohou zůstat uložené k pozdějšímu doručení. */
function prikazMedvidkovi(id: string, cesta: keyof typeof NEPOTVRZENY_PRIKAZ, data: unknown): Promise<PrikazVysledek> {
  const predani = cesta === 'vydat' || cesta === 'vratit';
  return potvrzenyZapis<PrikazVysledek>('POST', `/api/zarizeni/${e(id)}/${cesta}`, data, 15_000, NEPOTVRZENY_PRIKAZ[cesta], (raw) => {
    if (predani) {
      const r = VYSLEDEK_PREDANI.safeParse(raw);
      if (!r.success) return null;
      const zprava = cesta === 'vydat'
        ? 'Vydání je uložené v Centru. Než medvídka předáte dítěti, počkejte na jeho potvrzení.'
        : 'Vrácení je uložené v Centru. Medvídek zatím nepotvrdil smazání údajů. Nepředávejte ho dalšímu dítěti.';
      return { ok: true, odlozeno: r.data.odlozeno, zprava: r.data.odlozeno ? zprava : '' };
    }
    const r = VYSLEDEK_PRIKAZU.safeParse(raw);
    if (!r.success || (cesta === 'kontext' && !r.data.ok)) return null;
    if (r.data.ok) return { ok: true, zprava: '' };
    const zprava = ZNAME_ODMITNUTI.has(r.data.zprava) ? r.data.zprava : 'Medvídek příkaz nepotvrdil.';
    return { ok: false, zprava };
  });
}

function zmenitJazyk(id: string, jazyk: Jazyk, navsteva: string | null): Promise<Device> {
  return potvrzenyZapis('POST', `/api/zarizeni/${e(id)}/jazyk`, { jazyk, navsteva }, 15_000,
    'Centrum nepotvrdilo změnu jazyka. Zkontrolujte jazyk u aktuální návštěvy.', (raw) => {
      const d = Device.safeParse(raw);
      return d.success && d.data.id === id && d.data.jazyk === jazyk
        && raw && typeof raw === 'object' && 'jazyk' in raw && raw.jazyk === jazyk ? d.data : null;
    });
}

function jenPotvrzeni(odpoved: unknown) {
  return odpoved && typeof odpoved === 'object' && 'ok' in odpoved && odpoved.ok === true
    && Object.keys(odpoved).length === 1 ? true : null;
}

function sparovat(req: ParovaniRequest, existujiciId: readonly string[], signal?: AbortSignal) {
  return potvrzenyZapis('POST', '/api/parovani', req, 12_000,
    'Centrum nepotvrdilo spárování. Zkontrolujte adresu MAC a umístění v seznamu medvídků.', (raw) => {
      const vysledek = Device.safeParse(raw);
      if (!vysledek.success) return null;
      const d = vysledek.data;
      if (req.id ? d.id !== req.id : existujiciId.includes(d.id)) return null;
      if (d.mac !== req.mac || d.nazev !== req.nazev || d.oddeleni !== req.oddeleni || d.umisteni !== req.umisteni
        || d.CHILD_NAME || d.CHILD_AGE || d.pas || d.pamet.length) return null;
      return d;
    }, signal);
}

const HLAS = z.object({
  voice_id: z.string().regex(VOICE_ID_VZOR), jmeno: z.string().trim().min(1).max(120),
  pohlavi: z.string().nullable(), vek: z.string().nullable(), prizvuk: z.string().nullable(), popis: z.string().nullable(),
  preview_url: z.string().max(2048).refine((text) => {
    try {
      const url = new URL(text);
      return url.origin === 'https://storage.googleapis.com' && !url.username && !url.password
        && url.pathname.startsWith('/eleven-public-prod/');
    } catch { return false; }
  }).nullable().catch(null),
});
const SEZNAM_HLASU = z.object({ klic: z.boolean(), hlasy: z.array(HLAS), chyba: z.string().optional() });

async function hlasy(signal?: AbortSignal): Promise<SeznamHlasu> {
  const chyba = () => new ApiChyba(0, { chyba: 'Seznam hlasů se nepodařilo načíst. Zkontrolujte připojení a obnovte seznam.' });
  const raw = await sLhutou((s) => call<unknown>('GET', '/api/hlasy', undefined, s, 200), 12_000, chyba, signal);
  const data = SEZNAM_HLASU.safeParse(raw);
  if (!data.success || signal?.aborted || data.data.chyba || (!data.data.klic && data.data.hlasy.length)
    || new Set(data.data.hlasy.map((h) => h.voice_id)).size !== data.data.hlasy.length) throw chyba();
  return data.data;
}

const STAV_TAJNYCH = 'Stav klíčů a hesel se nepodařilo ověřit. Zkontrolujte připojení a načtěte stav znovu.';
const ZMENA_TAJNE = 'Klíč, heslo nebo síť se mezitím změnily. Před další úpravou načtěte aktuální stav.';
const NEJISTA_TAJNA = 'Centrum nepotvrdilo uložení. Než hodnotu zadáte znovu, ověřte její stav.';

async function tajne(profily: readonly WifiProfil[], signal?: AbortSignal): Promise<StavTajne[]> {
  if (!revizePohledu()) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
  const chyba = () => new ApiChyba(0, { chyba: STAV_TAJNYCH });
  let raw: unknown;
  try {
    raw = await sLhutou((s) => call<unknown>('GET', '/api/tajne', undefined, s, 200), 10_000, chyba, signal);
  } catch { throw chyba(); }
  const seznam = seznamTajnych(raw, profily);
  if (signal?.aborted || !seznam) throw chyba();
  return seznam;
}

async function zmenitTajne(puvodni: StavTajne, hodnota: string, signal?: AbortSignal): Promise<StavTajne> {
  const overena = stavTajne(puvodni);
  if (!overena) throw new ApiChyba(409, { chyba: ZMENA_TAJNE });
  if (!hodnota.trim() || hodnota.length > 4096 || /[\r\n\0]/.test(hodnota)) {
    throw new ApiChyba(400, { chyba: 'Zadejte hodnotu na jeden řádek, nejvýše 4 096 znaků.' });
  }
  try {
    return await potvrzenyZapis('PUT', '/api/tajne/' + e(overena.klic), { hodnota }, 12_000, NEJISTA_TAJNA,
      (raw) => potvrzenaTajna(raw, overena), signal, { 'X-Hugo-Tajne': overena.revize });
  } catch (error) {
    // Chybové tělo může vracet zadanou hodnotu. Nepropouštíme je ani do zprávy pro správce.
    const status = error instanceof ApiChyba ? error.status : 0;
    const chyba = status === 409 || status === 404 ? ZMENA_TAJNE
      : status === 400 ? 'Centrum tuto hodnotu nepřijalo. Zkontrolujte formát a délku.'
      : [401, 403, 423].includes(status) ? 'Ověřte přihlášení správce na počítači Centra.'
      : NEJISTA_TAJNA;
    throw new ApiChyba(status, { chyba });
  }
}

async function ulozitNastaveni(zmena: SettingsPatch, puvodni: RevizeNastaveni, signal?: AbortSignal, hlas?: HlasOddeleni) {
  const verze = revizeSekce(puvodni, Object.keys(zmena) as (keyof Settings)[]);
  if (!verze) throw new ApiChyba(409, { chyba: ZMENA_NASTAVENI });
  const cesta = hlas ? '/api/nastaveni/hlas-oddeleni' : '/api/nastaveni';
  return potvrzenyZapis('PUT', cesta, hlas ?? zmena, 12_000,
    'Centrum nepotvrdilo uložení. Zkontrolujte změny, než budete pokračovat.',
    (raw) => potvrzeneNastaveni(raw, zmena), signal, { 'X-Hugo-Nastaveni': JSON.stringify(verze) });
}

async function zkontrolovatNastaveni(klice: readonly (keyof Settings)[], signal?: AbortSignal) {
  if (!revizePohledu()) throw new ApiChyba(401, { chyba: 'Přihlaste se znovu.' });
  const chyba = () => new ApiChyba(0, { chyba: 'Nastavení se nepodařilo ověřit. Zkuste kontrolu znovu.' });
  const stav = await sLhutou((s) => call<Snapshot>('GET', '/api/stav', undefined, s, 200), 10_000, chyba, signal);
  if (!stav || signal?.aborted || stav.zamceno || stav.revize_pohledu !== revizePohledu()) throw chyba();
  const verze = revizeSekce(stav.revize_nastaveni, klice);
  const nastaveni = potvrzeneNastaveni(stav.nastaveni, {});
  if (!nastaveni || !verze) throw chyba();
  return { nastaveni, verze };
}

async function smazatPamet(id: string, navsteva: string | null, revize: string, index?: number): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(revize) || (index !== undefined && (!Number.isSafeInteger(index) || index < 0))) {
    throw new ApiChyba(409, { chyba: 'Paměť se mezitím změnila. Zkontrolujte aktuální seznam.' });
  }
  const url = `/api/zarizeni/${e(id)}/pamet` + (index === undefined ? '' : '/' + index);
  await potvrzenyZapis('DELETE', url, { navsteva, revize_pameti: revize }, 10_000,
    'Centrum nepotvrdilo smazání. Než budete pokračovat, zkontrolujte aktuální seznam.', jenPotvrzeni);
}

/** Slovník i kontrola návrhu se načtou až s obrazovkou Co se Hugo naučil. */
export async function nacistLekce(cislo: number | undefined, signal?: AbortSignal): Promise<unknown> {
  const url = cislo === undefined ? '/api/uceni' : '/api/uceni/verze/' + cislo;
  return sLhutou((s) => call<unknown>('GET', url, undefined, s, 200),
    10_000, () => new ApiChyba(408, { chyba: 'Čtení lekcí trvá příliš dlouho.' }), signal);
}

export const api = {
  stav: () => call<Snapshot>('GET', '/api/stav'),
  pridat: (req: NewDeviceRequest) => call<Device>('POST', '/api/zarizeni', req),
  ulozit: ulozitZarizeni,
  smazat: (id: string) => call<{ ok: true }>('DELETE', `/api/zarizeni/${e(id)}`),
  noveDite: (id: string, navsteva: string | null, revize_vraceni: string) =>
    call<Device>('POST', `/api/zarizeni/${e(id)}/nove-dite`, { navsteva, revize_vraceni }),
  smazatPamet,
  diagnostika: async (id: string, signal?: AbortSignal): Promise<Diagnostika> => {
    const data = await call<unknown>('GET', `/api/zarizeni/${e(id)}/diagnostika`, undefined, signal).catch((e: unknown) => {
      const status = e instanceof ApiChyba ? e.status : 0;
      throw new ApiChyba(status, { chyba: status === 403 ? 'K diagnostice nemáte přístup.' : 'Diagnostiku se nepodařilo načíst.' });
    });
    const overeno = Diagnostika.safeParse(data);
    if (!overeno.success) throw new ApiChyba(200, { chyba: 'Údaje z diagnostiky nelze ověřit. Načtěte je znovu.' });
    return overeno.data;
  },
  exportNahled: (id: string, signal?: AbortSignal) => call<ExportNahled>('GET', `/api/zarizeni/${e(id)}/export`, undefined, signal),
  /** URL pro <a href download> – soubor obsahuje tajemství, nenačítat přes fetch */
  configHUrl: (id: string, revize: string) => `/api/zarizeni/${e(id)}/config.h?stahnout=1&revize_exportu=${e(revize)}`,
  zapsatFirmware: (id: string, revize: string) => sLhutou(async (signal) => {
    const vysledek = await call<ZapisVysledek>('POST', `/api/zarizeni/${e(id)}/zapsat-firmware`, { revize_exportu: revize }, signal);
    if (vysledek?.ok !== true || !vysledek.cesta || typeof vysledek.cesta !== 'string'
      || (vysledek.zaloha !== null && typeof vysledek.zaloha !== 'string')) throw new ApiChyba(200, { chyba: NEPLATNA_ODPOVED });
    return vysledek;
  }, 15_000, () => new ApiChyba(408, { chyba: 'Centrum nepotvrdilo zápis. Zkontrolujte soubor ve složce firmwaru.' })),
  ulozitNastaveni,
  zkontrolovatNastaveni,
  tajne,
  zmenitTajne,
  historie: (zarizeni?: string) => call<HistoryEntry[]>('GET', `/api/historie${zarizeni ? `?zarizeni=${e(zarizeni)}` : ''}`),
  otevritSlozku: () => call<{ ok: true }>('POST', '/api/system/otevrit-slozku'),

  /* FÁZE 2 – upozornění a rozhovory (vyžadují přihlášení) */
  upozorneni,
  /** FÁZE 4: „Jdu tam“ a „Vyřešeno“ podepisuje server přihlášeným uživatelem */
  jduTam: (id: string) => potvrditUpozorneni(id, { akce: 'jdu' }),
  vyreseno,
  ponechat: (id: string, ponechat: boolean) => potvrditUpozorneni(id, { akce: 'ponechat', telo: { ponechat } }),
  rozhovory: (id: string, navsteva: string | null, jenDulezite = false, signal?: AbortSignal) =>
    call<UlozenaUdalost[]>('GET', `/api/zarizeni/${e(id)}/rozhovory?navsteva=${e(navsteva ?? '')}${jenDulezite ? '&jen_dulezite=1' : ''}`, undefined, signal),
  dnes: (signal?: AbortSignal) => call<Dnes>('GET', '/api/dnes', undefined, signal),
  pregenerovat: (id: string, navsteva: string | null, signal?: AbortSignal) =>
    call<SouhrnDne>('POST', `/api/dnes/${e(id)}/pregenerovat`, { navsteva }, signal),

  /* FÁZE 3 – párování, vydání dítěti, příkazy, firmware (správce) */
  sparovat,
  odmitnout: (mac: string, od: string, signal?: AbortSignal) =>
    potvrzenyZapis('DELETE', `/api/parovani/${e(mac)}`, { od }, 12_000,
      'Centrum nepotvrdilo odmítnutí. Zkontrolujte seznam žádostí o spárování.', jenPotvrzeni, signal),
  odparovat: (id: string, mac: string, puvodni: PuvodniZarizeniParovani, signal?: AbortSignal) =>
    potvrzenyZapis('POST', `/api/zarizeni/${e(id)}/odparovat`, { mac, puvodni }, 12_000,
      'Centrum nepotvrdilo odpárování. Než medvídka předáte, zkontrolujte jeho přístup v seznamu medvídků.', jenPotvrzeni, signal),
  /** FÁZE 5: jazyk dítěte jde ve „vydat“ (výchozí cs) */
  vydat: (id: string, req: VydatRequest, vybrany: CilPredani) =>
    prikazMedvidkovi(id, 'vydat', { ...req, cil: cilPredani(vybrany) }),
  /** Oba údaje patří k okamžiku otevření potvrzení, i když ještě nebyla přiřazena návštěva. */
  vratit: (id: string, navsteva: string | null, revize_vraceni: string) =>
    prikazMedvidkovi(id, 'vratit', { navsteva, revize_vraceni }),
  prikaz: (id: string, req: PrikazRequest, navsteva: string | null) => prikazMedvidkovi(id, 'prikaz', { ...req, navsteva }),
  /* FÁZE 5 – vyšetření (viz src/shared/vysetreni.ts) */
  faze: (id: string, faze: Krok, navsteva: string | null) => prikazMedvidkovi(id, 'faze', { faze, navsteva }),
  /** požádá medvídka o nový souhrn pro sestru; souhrn přijde ve snapshotu (Navsteva.souhrn) */
  souhrn: (id: string, navsteva: string | null) => prikazMedvidkovi(id, 'souhrn', { navsteva }),
  rict: (id: string, text: string, hlas: 'sestra' | 'hugo', navsteva: string | null) => prikazMedvidkovi(id, 'rict', { text, hlas, navsteva }),
  hlasy,
  ukazkaHlasuUrl: (voiceId: string) => `/api/hlasy/${e(voiceId)}/ukazka-cs`,
  hlasStav: (id: string) => call<{ hlasChybi: boolean | null; hlasNazev?: string | null }>('GET', `/api/zarizeni/${e(id)}/hlas-stav`),
  zkusitHlas: (id: string, navsteva: string | null) => prikazMedvidkovi(id, 'zkusit-hlas', { navsteva }),
  jazyk: zmenitJazyk,
  navstevy: {
    seznam: async (stav: StavNavstevy, signal?: AbortSignal) => {
      const seznam = await sLhutou(
        (s) => call<Navsteva[]>('GET', `/api/navstevy?stav=${e(stav)}`, undefined, s, 200),
        10_000, () => new ApiChyba(408, { chyba: 'Seznam návštěv se nepodařilo načíst včas. Zkuste to znovu.' }), signal,
      );
      const overeno = stav === 'ceka' ? cekajiciNavstevy(seznam) : seznam;
      if (!Array.isArray(overeno)) throw new ApiChyba(200, { chyba: 'Seznam návštěv se nepodařilo ověřit. Načtěte ho znovu.' });
      return overeno;
    },
    nova: (req: NovaNavsteva, signal?: AbortSignal) =>
      potvrzenyZapis('POST', '/api/navstevy', req, 12_000,
        'Centrum nepotvrdilo založení návštěvy. Než ji založíte znovu, zkontrolujte čekárnu.',
        (raw) => zalozenaNavsteva(raw, req), signal),
    pozvat: (id: string, revize: string | null, signal?: AbortSignal) =>
      potvrzenyZapis('POST', `/api/navstevy/${e(id)}/rodic`, { revize }, 12_000,
        'Centrum nepotvrdilo pozvánku. Kód zatím nepředávejte. Zkontrolujte přístup rodiče v přehledu návštěv.',
        (raw) => pozvankaRodice(raw, id, revize), signal),
    zneplatnit: (id: string, revize: string, signal?: AbortSignal) =>
      potvrzenyZapis('DELETE', `/api/navstevy/${e(id)}/rodic`, { revize }, 12_000,
        'Centrum nepotvrdilo odebrání přístupu. Zkontrolujte přístup rodiče v přehledu návštěv.', jenPotvrzeni, signal),
    uzavrit: (id: string, revize: string | null, signal?: AbortSignal) =>
      potvrzenyZapis('POST', `/api/navstevy/${e(id)}/uzavrit`, { revize }, 12_000,
        'Centrum nepotvrdilo uzavření návštěvy. Zkontrolujte aktuální seznam návštěv.',
        (raw) => uzavrenaNavsteva(raw, id), signal),
  },
  domov: {
    prehled: async (signal: AbortSignal) => {
      const data = await sLhutou(
        (s) => call<unknown>('GET', '/api/domov', undefined, s, 200),
        10_000, () => new ApiChyba(408, { chyba: 'Centrum neodpovědělo včas.' }), signal,
      );
      const stav = prehledDomova(data);
      if (!stav) throw new ApiChyba(200, { chyba: 'Účty rodičů a zápůjčky se nepodařilo ověřit.' });
      return stav;
    },
    vytvorit: (udaje: NovyUcetRodice, signal: AbortSignal) =>
      potvrzenyZapis('POST', '/api/domov/ucty', udaje, 20_000,
        'Centrum nepotvrdilo založení účtu. Než založíte další, zkontrolujte seznam účtů rodičů.',
        (raw) => zalozenyUcet(raw, udaje), signal),
    aktivace: (u: UcetRodiceSestra, signal: AbortSignal) =>
      potvrzenyZapis('POST', `/api/domov/ucty/${e(u.id)}/aktivace`, { revize: u.revize }, 20_000,
        'Centrum nepotvrdilo nový kód. Kód zatím nepředávejte. Zkontrolujte přístup z telefonu rodiče.',
        (raw) => aktivaceRodice(raw, u), signal),
    odhlasit: ({ id, revize }: UcetRodiceSestra, signal: AbortSignal) =>
      potvrzenyZapis('POST', `/api/domov/ucty/${e(id)}/odhlasit`, { revize }, 20_000,
        'Centrum nepotvrdilo zrušení přístupu. Zkontrolujte stav telefonu v přehledu.', jenPotvrzeni, signal),
    smazat: ({ id, revize }: UcetRodiceSestra, signal: AbortSignal) =>
      potvrzenyZapis('DELETE', `/api/domov/ucty/${e(id)}`, { revize }, 20_000,
        'Centrum nepotvrdilo smazání účtu. Zkontrolujte seznam účtů rodičů.', jenPotvrzeni, signal),
    pujcit: async (vybrany: CilZapujcky & { id: string }, ucet: UcetRodiceSestra, den: string, signal: AbortSignal) => {
      const { id } = vybrany;
      const cil = cilPredani(vybrany);
      if (!cil.mac || !cil.oddeleni || cil.oddeleni !== ucet.oddeleni || ucet.zarizeni || !ucet.pripojen || ucet.zamceno_do) {
        throw new ApiChyba(409, { chyba: 'Před předáním zkontrolujte účet a vyberte spárovaného medvídka ze stejného oddělení.' });
      }
      return potvrzenyZapis('POST', `/api/zarizeni/${e(id)}/domov`, { ucet: ucet.id, revize: ucet.revize, do: den, cil }, 20_000,
        'Centrum nepotvrdilo zápůjčku. Medvídka zatím nepředávejte. Zkontrolujte přehled zápůjček.',
        (raw) => potvrzenaZapujcka(raw, { id, nazev: cil.nazev }, ucet, den), signal);
    },
    vratit: (id: string, { ucet, od }: Zapujcka, signal: AbortSignal) =>
      potvrzenyZapis('POST', `/api/zarizeni/${e(id)}/domov/konec`, { ucet, od }, 20_000,
        'Centrum nepotvrdilo vrácení. Před dalším použitím medvídka zkontrolujte přehled zápůjček.', jenPotvrzeni, signal),
  },
  /* FÁZE 5 – Výsledky */
  stahnoutCsv,
  vysledky: (f: FiltrVysledku, signal?: AbortSignal) => call<Vysledky>('GET', `/api/vysledky${dotazVysledku(f)}`, undefined, signal),
  /** Pouze přes stahnoutCsv, které ověří oprávnění i po přenosu. */
  vysledkyCsvUrl: (f: FiltrVysledku) => `/api/vysledky${dotazVysledku(f, 'csv')}`,
  firmwarePrehled: () => sLhutouFirmwaru((signal) =>
    call<{ povoleno: boolean; soubory: FirmwareSoubor[] }>('GET', '/api/firmware/prehled', undefined, signal)),
  firmwareNahrat: (soubor: File) => sLhutouFirmwaru((signal) => nahratBinarku(soubor, signal)),
  firmwareSmazat: (soubor: string, sha256: string) => sLhutouFirmwaru((signal) =>
    call<{ ok: true }>('DELETE', `/api/firmware/${e(soubor)}`, { sha256 }, signal)),
  aktualizovat: (id: string, data: { soubor: string; sha256: string; mac: string; ota_revize: string }) =>
    sLhutouFirmwaru((signal) => call<PrikazVysledek>('POST', `/api/zarizeni/${e(id)}/ota`, data, signal)),

  /* FÁZE 7 – InterSystems IRIS for Health (viz src/shared/iris.ts) */
  iris: {
    stav: (signal?: AbortSignal) => call<IrisStav>('GET', '/api/iris/stav', undefined, signal),
    test: (signal?: AbortSignal) => call<IrisTest>('POST', '/api/iris/test', undefined, signal),
    seed: () => call<{ pacientu: number; souhrnu: number; uz_bylo?: boolean }>('POST', '/api/iris/seed'),
    znovu: (id: string) => call<FhirOperace>('POST', `/api/iris/operace/${e(id)}/znovu`),
    pacienti: (req: HledaniPacientu, signal: AbortSignal) => call<NabidkaPacientu>('POST', '/api/iris/pacienti', req, signal),
    historie: (patient: string, navsteva: string, signal: AbortSignal) =>
      call<NavstevaFhir[]>('POST', '/api/iris/historie', { patient, navsteva }, signal),
    profil: (req: ProfilRequest, signal?: AbortSignal) => call<ProfilHugo>('POST', '/api/iris/profil', req, signal),
    ucinek: (signal?: AbortSignal) => call<UcinekHuga>('GET', '/api/iris/ucinek', undefined, signal),
  },
  /** Profil pro HUGO (schválený sestrou) medvídkovi jako kontext */
  kontext: (id: string, text: string, navsteva: string | null) => prikazMedvidkovi(id, 'kontext', { text, navsteva }),

  /* FÁZE 4 – účty (viz src/shared/ucty.ts) */
  ucet: {
    stav: nacistUcet,
    prvniSpravce: (b: PrvniSpravce) => zmenitUcet('prvni-spravce', b,
      (u) => u.role === 'spravce' && !u.musi_zmenit_heslo && stejneCislo(u, b.osobni_cislo)),
    prihlasit: (osobni_cislo: string, heslo: string) => zmenitUcet('prihlasit', { osobni_cislo, heslo },
      (u) => stejneCislo(u, osobni_cislo)),
    odemknout: (b: { pin?: string; heslo?: string }) => zmenitUcet('odemknout', b),
    /** ruční zamknutí obrazovky (odchod od sdíleného počítače) */
    zamknout: () => zmenitUcet('zamknout'),
    aktivita: () => potvrditBezObsahu('aktivita'),
    odhlasit: () => potvrditBezObsahu('odhlasit'),
    zmenitHeslo: (stare: string, nove: string) => zmenitUcet('zmenit-heslo', { stare, nove }, (u) => !u.musi_zmenit_heslo),
    nastavitPin: (pin: string | null, heslo: string) => zmenitUcet('pin', { pin, heslo }, (u) => u.ma_pin === (pin !== null)),
  },
  uzivatele: {
    seznam: seznamUctu,
    pridat: (data: NovyUzivatel, signal?: AbortSignal) => zmenitUzivatele({ akce: 'pridat', data }, signal),
    upravit: (cil: SpravovanyUcet, data: UpravaUzivatele, signal?: AbortSignal) => zmenitUzivatele({ akce: 'upravit', cil, data }, signal),
    resetHesla: (cil: SpravovanyUcet, signal?: AbortSignal) => zmenitUzivatele({ akce: 'reset-hesla', cil }, signal),
    deaktivovat: (cil: SpravovanyUcet, signal?: AbortSignal) => zmenitUzivatele({ akce: 'deaktivovat', cil }, signal),
    aktivovat: (cil: SpravovanyUcet, signal?: AbortSignal) => zmenitUzivatele({ akce: 'aktivovat', cil }, signal),
  },
  zaznamCinnosti: (f: FiltrZaznamu = {}, signal?: AbortSignal) => call<ZaznamCinnosti[]>('GET', `/api/zaznam-cinnosti${dotazZaznamu(f)}`, undefined, signal),
  /** Pouze přes stahnoutCsv, které ověří oprávnění i po přenosu. */
  zaznamCsvUrl: (f: FiltrZaznamu = {}) => `/api/zaznam-cinnosti${dotazZaznamu(f, 'csv')}`,
};

export interface FiltrVysledku { obdobi: Vysledky['obdobi']; oddeleni?: string; vysetreni?: string }

function dotazVysledku(f: FiltrVysledku, format?: 'csv'): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, format })) if (v) p.set(k, v);
  return `?${p.toString()}`;
}

export interface FiltrZaznamu { od?: string; do?: string; uzivatel?: string }

function dotazZaznamu({ od, do: doD, uzivatel }: FiltrZaznamu, format?: 'csv'): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ od, do: doD, uzivatel, format })) if (v) p.set(k, v);
  const t = p.toString();
  return t ? `?${t}` : '';
}

export type SouborCsv = 'vysledky.csv' | 'zaznam-cinnosti.csv';

const CESTA_CSV: Record<SouborCsv, string> = {
  'vysledky.csv': '/api/vysledky',
  'zaznam-cinnosti.csv': '/api/zaznam-cinnosti',
};

/** První kontrolu účtu dělá server před exportem. V průběhu přenosu se může sdílená cookie změnit. */
async function stahnoutCsv(url: string, soubor: SouborCsv, signal: AbortSignal): Promise<Blob> {
  const cesta = CESTA_CSV[soubor];
  const format = new URLSearchParams(url.slice(cesta.length + 1)).getAll('format');
  const pohled = revizePohledu();
  const chyba = () => new ApiChyba(0, { chyba: 'Centrum nemohlo připravit soubor. Zkuste to znovu.' });
  if (!url.startsWith(cesta + '?') || url.includes('#') || format.length !== 1 || format[0] !== 'csv') throw chyba();
  const stalePlati = () => {
    if (signal.aborted || !pohled || pohled !== revizePohledu()) throw chyba();
  };
  stalePlati();
  const res = await fetch(url, { ...MISTNI, headers: hlavickyPohledu(), signal });
  stalePlati();
  overitRelaciOdpovedi(res, url, pohled);
  if (res.status === 403) throw new ApiChyba(403, { chyba: 'K tomuto souboru nemáte přístup.' });
  if (res.status !== 200 || res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/csv'
    || res.headers.get('content-disposition') !== `attachment; filename="${soubor}"`) throw chyba();

  const data = await res.blob();
  stalePlati();
  if (!data.size) throw chyba();
  // Stav načteme vždy až po posledním bajtu. Dříve zahájený dotaz by mohl vrátit původní účet.
  const stav = overitUcet(await call<unknown>('GET', '/api/ucet/stav', undefined, signal));
  stalePlati();
  if (!stav.uzivatel || stav.revize_pohledu !== pohled || stav.uzivatel.musi_zmenit_heslo || stav.zamceno) {
    oznamitRelaci(!stav.uzivatel ? 401 : stav.revize_pohledu === pohled && stav.zamceno ? 423 : 'jinyPohled');
    throw chyba();
  }
  return data;
}

/** SSE může fungovat i při výpadku jednotlivé odpovědi. Medvídek má na potvrzení 8 s. */
function sLhutouFirmwaru<T>(odeslat: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return sLhutou(odeslat, 15_000, () => new ApiChyba(408, { chyba: 'Centrum neodpovědělo včas. Načtěte přehled znovu.' }));
}

async function sLhutou<T>(odeslat: (signal: AbortSignal) => Promise<T>, ms: number, chyba: () => ApiChyba, zruseni?: AbortSignal): Promise<T> {
  if (zruseni?.aborted) throw chyba();
  const rizeni = new AbortController();
  let casovac: ReturnType<typeof setTimeout> | undefined;
  let zrusit!: () => void;
  const lhuta = new Promise<never>((_, odmitnout) => {
    zrusit = () => {
      odmitnout(chyba());
      rizeni.abort();
    };
    casovac = setTimeout(zrusit, ms);
    zruseni?.addEventListener('abort', zrusit, { once: true });
  });
  try { return await Promise.race([odeslat(rizeni.signal), lhuta]); }
  finally {
    clearTimeout(casovac);
    zruseni?.removeEventListener('abort', zrusit);
  }
}

/** Nahraje .bin jako surová data (ne JSON). Hugo 3 MB, hlídá server. */
async function nahratBinarku(soubor: File, signal: AbortSignal): Promise<FirmwareSoubor> {
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream', 'X-Nazev-Souboru': encodeURIComponent(soubor.name) };
  return pozadavek('/api/firmware', { method: 'POST', headers, body: soubor, signal });
}
