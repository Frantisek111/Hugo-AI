/**
 * KONTRAKT API mezi prohlížečem a serverem (Fastify, 127.0.0.1:8787, Vite proxy /api).
 * Všechny chyby: HTTP 4xx/5xx a tělo ApiError (česky).
 *
 * GET    /api/stav                         -> Snapshot
 * GET    /api/udalosti                     -> SSE; událost "snapshot" (data = Snapshot JSON) hned po připojení
 *                                             a po každé změně (soubor, uložení z UI, tik demo režimu ~3 s).
 *                                             Keep-alive komentář ": ping" každých 15 s.
 * POST   /api/zarizeni                     body NewDeviceRequest -> Device (201)
 * PUT    /api/zarizeni/:id                 body DevicePatch (jen změněná pole) -> Device
 * DELETE /api/zarizeni/:id                 -> { ok: true }
 * POST   /api/zarizeni/:id/nove-dite       -> Device   (CHILD_NAME="", CHILD_AGE="", pamet=[]; PROCEDURE zůstává)
 * DELETE /api/zarizeni/:id/pamet/:index    -> Device   (smaže jeden fakt)
 * DELETE /api/zarizeni/:id/pamet           -> Device   (smaže všechny fakty)
 * GET    /api/zarizeni/:id/diagnostika     -> Diagnostika (ukázková data)
 * GET    /api/zarizeni/:id/export          -> ExportNahled (náhled s maskovanými tajemstvími)
 * GET    /api/zarizeni/:id/config.h        -> text/plain; ?stahnout=1 přidá Content-Disposition attachment.
 *                                             Obsahuje skutečná tajemství (je to soubor k nahrání do medvídka);
 *                                             klient ho NIKDY nenačítá přes fetch do JS – jen odkaz <a href download>.
 * POST   /api/zarizeni/:id/zapsat-firmware -> ZapisVysledek (zapíše config.h do složky sketche, předtím záloha .bak)
 * GET    /api/zarizeni/:id/config          -> FirmwareConfig JSON (pro budoucí stahování medvídkem přes Wi-Fi)
 * PUT    /api/nastaveni                    body SettingsPatch -> Settings
 * GET    /api/tajne                        -> TajnaHodnota[] (pevné klíče + WIFI_PASS_* pro každý Wi-Fi profil)
 * PUT    /api/tajne/:klic                  body { hodnota: string } -> TajnaHodnota  (zapíše .env)
 * GET    /api/historie?zarizeni=<id>       -> HistoryEntry[] (nejnovější první, max 500)
 * POST   /api/system/otevrit-slozku        -> { ok: true }  (otevře složku data v Průzkumníku)
 */
import type { Device, FirmwareKey } from './schema';

export interface ApiError {
  chyba: string;
  /** chyby jednotlivých polí: klíč pole -> česká zpráva */
  pole?: Record<string, string>;
}

export interface NewDeviceRequest {
  /** id zařízení k duplikování; bez něj se nové předvyplní z nastaveni.vychozi */
  zdroj?: string;
  nazev?: string;
  oddeleni?: string;
}

export interface Diagnostika {
  ukazkova: true;
  firmware_verze: string;
  prumerna_odezva_ms: number;
  rozhovoru_dnes: number;
  wifi_signal_dbm: number;
  posledni_restart: string;
  posledni_chyby: { cas: string; zprava: string }[];
}

export interface ExportNahled {
  /** config.h, tajemství nahrazená maskou ("sk-ant-…gAA" / "•••••") */
  nahled: string;
  /** tajemství, která v .env chybí – zapsaný soubor by je měl prázdné */
  chybejiciTajne: string[];
  /** pole, která se liší od výchozích hodnot sketche a jsou v sekci přepsání */
  prepsanaPole: FirmwareKey[];
  /** absolutní cesta, kam by „Zapsat do firmware" zapsal */
  cilovaCesta: string;
  /** true když složka sketche existuje */
  cilExistuje: boolean;
}

export interface ZapisVysledek {
  ok: true;
  cesta: string;
  /** cesta k záloze config.h.bak-YYYYMMDD-HHMMSS, nebo null když předtím soubor neexistoval */
  zaloha: string | null;
}

export type { Device };
