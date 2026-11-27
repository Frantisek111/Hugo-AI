/** Typovaný klient API. Kontrakt viz src/shared/api.ts. */
import type { ApiError, Diagnostika, ExportNahled, NewDeviceRequest, ZapisVysledek } from '@shared/api';
import type { Dnes, FirmwareSoubor, ParovaniRequest, PrikazRequest, PrikazVysledek, Relace, Role, SouhrnDne, UlozenaUdalost, Upozorneni, VydatRequest } from '@shared/udalosti';
import type { Device, DevicePatch, HistoryEntry, Settings, SettingsPatch, Snapshot, TajnaHodnota } from '@shared/schema';

export class ApiChyba extends Error {
  constructor(public status: number, public data: ApiError) {
    super(data.chyba);
  }
}

/* FÁZE 2: relace personálu (PIN). Token jen v sessionStorage – zavřením karty zmizí. */
const RELACE_KEY = 'hugo-relace';
/** událost okna při přihlášení a odhlášení (pro useRole) */
export const RELACE_ZMENA = 'hugo-relace-zmena';
export const relace = {
  get(): Relace | null {
    try {
      const r = JSON.parse(sessionStorage.getItem(RELACE_KEY) ?? 'null') as Relace | null;
      return r && new Date(r.plati_do) > new Date() ? r : null;
    } catch { return null; }
  },
  set(r: Relace | null) {
    try { r ? sessionStorage.setItem(RELACE_KEY, JSON.stringify(r)) : sessionStorage.removeItem(RELACE_KEY); } catch { /* soukromé okno */ }
    window.dispatchEvent(new Event(RELACE_ZMENA));
  },
};

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = relace.get();
  if (r) headers['X-Hugo-Relace'] = r.token;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiChyba(0, { chyba: 'Server neodpovídá. Běží HUGO Centrum (npm run dev)?' });
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) relace.set(null);
  if (!res.ok) throw new ApiChyba(res.status, data ?? { chyba: `Neočekávaná chyba serveru (${res.status}).` });
  return data as T;
}

const e = encodeURIComponent;

export const api = {
  stav: () => call<Snapshot>('GET', '/api/stav'),
  pridat: (req: NewDeviceRequest) => call<Device>('POST', '/api/zarizeni', req),
  ulozit: (id: string, patch: DevicePatch) => call<Device>('PUT', `/api/zarizeni/${e(id)}`, patch),
  smazat: (id: string) => call<{ ok: true }>('DELETE', `/api/zarizeni/${e(id)}`),
  noveDite: (id: string) => call<Device>('POST', `/api/zarizeni/${e(id)}/nove-dite`),
  smazatFakt: (id: string, index: number) => call<Device>('DELETE', `/api/zarizeni/${e(id)}/pamet/${index}`),
  smazatPamet: (id: string) => call<Device>('DELETE', `/api/zarizeni/${e(id)}/pamet`),
  diagnostika: (id: string) => call<Diagnostika>('GET', `/api/zarizeni/${e(id)}/diagnostika`),
  exportNahled: (id: string) => call<ExportNahled>('GET', `/api/zarizeni/${e(id)}/export`),
  /** URL pro <a href download> – soubor obsahuje tajemství, nenačítat přes fetch */
  configHUrl: (id: string) => `/api/zarizeni/${e(id)}/config.h?stahnout=1`,
  zapsatFirmware: (id: string) => call<ZapisVysledek>('POST', `/api/zarizeni/${e(id)}/zapsat-firmware`),
  ulozitNastaveni: (patch: SettingsPatch) => call<Settings>('PUT', '/api/nastaveni', patch),
  tajne: () => call<TajnaHodnota[]>('GET', '/api/tajne'),
  zmenitTajne: (klic: string, hodnota: string) => call<TajnaHodnota>('PUT', `/api/tajne/${e(klic)}`, { hodnota }),
  historie: (zarizeni?: string) => call<HistoryEntry[]>('GET', `/api/historie${zarizeni ? `?zarizeni=${e(zarizeni)}` : ''}`),
  otevritSlozku: () => call<{ ok: true }>('POST', '/api/system/otevrit-slozku'),

  /* FÁZE 2 – chráněné relací personálu (ApiChyba.status 401 = zadat PIN) */
  prihlasit: async (jmeno: string, pin: string, role: Role = 'sestra') => {
    const r = await call<Relace>('POST', '/api/relace', { jmeno, pin, role });
    relace.set(r);
    return r;
  },
  upozorneni: () => call<Upozorneni[]>('GET', '/api/upozorneni'),
  prevzit: (id: string, jmeno: string) => call<Upozorneni>('POST', `/api/upozorneni/${e(id)}/prevzit`, { jmeno }),
  ponechat: (id: string, ponechat: boolean) => call<Upozorneni>('POST', `/api/upozorneni/${e(id)}/ponechat`, { ponechat }),
  rozhovory: (id: string, jenDulezite = false) =>
    call<UlozenaUdalost[]>('GET', `/api/zarizeni/${e(id)}/rozhovory${jenDulezite ? '?jen_dulezite=1' : ''}`),
  dnes: () => call<Dnes>('GET', '/api/dnes'),
  pregenerovat: (id: string) => call<SouhrnDne>('POST', `/api/dnes/${e(id)}/pregenerovat`),

  /* FÁZE 3 – párování, vydání dítěti, příkazy, firmware (technik = relace s rolí 'technik') */
  sparovat: (req: ParovaniRequest) => call<Device>('POST', '/api/parovani', req),
  odmitnout: (mac: string) => call<{ ok: true }>('DELETE', `/api/parovani/${e(mac)}`),
  odparovat: (id: string) => call<{ ok: true }>('POST', `/api/zarizeni/${e(id)}/odparovat`),
  vydat: (id: string, req: VydatRequest) => call<PrikazVysledek>('POST', `/api/zarizeni/${e(id)}/vydat`, req),
  vratit: (id: string) => call<PrikazVysledek>('POST', `/api/zarizeni/${e(id)}/vratit`),
  prikaz: (id: string, req: PrikazRequest) => call<PrikazVysledek>('POST', `/api/zarizeni/${e(id)}/prikaz`, req),
  firmwareSeznam: () => call<FirmwareSoubor[]>('GET', '/api/firmware'),
  firmwareNahrat: (soubor: File) => nahratBinarku(soubor),
  firmwareSmazat: (soubor: string) => call<{ ok: true }>('DELETE', `/api/firmware/${e(soubor)}`),
  aktualizovat: (id: string, soubor: string) => call<PrikazVysledek>('POST', `/api/zarizeni/${e(id)}/ota`, { soubor }),
};

/** Nahraje .bin jako surová data (ne JSON). Max 3 MB, hlídá server. */
async function nahratBinarku(soubor: File): Promise<FirmwareSoubor> {
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream', 'X-Nazev-Souboru': encodeURIComponent(soubor.name) };
  const r = relace.get();
  if (r) headers['X-Hugo-Relace'] = r.token;
  let res: Response;
  try {
    res = await fetch('/api/firmware', { method: 'POST', headers, body: soubor });
  } catch {
    throw new ApiChyba(0, { chyba: 'Server neodpovídá. Běží HUGO Centrum (npm run dev)?' });
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) relace.set(null);
  if (!res.ok) throw new ApiChyba(res.status, data ?? { chyba: `Soubor se nepodařilo nahrát (${res.status}).` });
  return data as FirmwareSoubor;
}
