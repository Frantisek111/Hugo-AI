/** Typovaný klient API. Kontrakt viz src/shared/api.ts. */
import type { ApiError, Diagnostika, ExportNahled, NewDeviceRequest, ZapisVysledek } from '@shared/api';
import type { Device, DevicePatch, HistoryEntry, Settings, SettingsPatch, Snapshot, TajnaHodnota } from '@shared/schema';

export class ApiChyba extends Error {
  constructor(public status: number, public data: ApiError) {
    super(data.chyba);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiChyba(0, { chyba: 'Server neodpovídá. Běží HUGO Centrum (npm run dev)?' });
  }
  const data = await res.json().catch(() => null);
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
};
