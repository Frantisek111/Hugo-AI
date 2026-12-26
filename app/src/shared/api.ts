/**
 * KONTRAKT API mezi prohlížečem a serverem (Fastify, 127.0.0.1:8787, Vite proxy /api).
 * Všechny chyby: HTTP 4xx/5xx a tělo ApiError (česky).
 *
 * GET    /api/stav                         -> Snapshot
 * GET    /api/udalosti                     -> SSE; událost "snapshot" (data = Snapshot JSON) hned po připojení
 *                                             a po každé změně (soubor, uložení z UI, událost z medvídka).
 *                                             Každých 15 s událost "ping" (data {}); po 35 s ticha se klient připojí znovu.
 * POST   /api/zarizeni                     body NewDeviceRequest -> Device (201)
 * PUT    /api/zarizeni/:id                 body DevicePatch (jen změněná pole) -> Device
 * DELETE /api/zarizeni/:id                 -> { ok: true }
 * POST   /api/zarizeni/:id/nove-dite       -> Device   (CHILD_NAME="", CHILD_AGE="", pamet=[]; PROCEDURE zůstává)
 * DELETE /api/zarizeni/:id/pamet/:index    -> Device   (smaže jeden fakt)
 * DELETE /api/zarizeni/:id/pamet           -> Device   (smaže všechny fakty)
 * GET    /api/zarizeni/:id/diagnostika     -> Diagnostika (jen skutečné údaje, neznámé = null)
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
 *
 * ======================= FÁZE 3 (spojení s medvídky, role, OTA) =======================
 * Typy: src/shared/udalosti.ts (sekce FÁZE 3), drátový protokol: src/shared/protokol.ts.
 * Role: relace má role 'sestra' | 'technik'. Bez relace smí místní aplikace dělat úkony sestry
 * (vydat, vrátit, najít, hlasitost, údaje o dítěti). TECHNIK = X-Hugo-Relace s role 'technik' (TECH_PIN):
 * tajne, nastaveni (Wi-Fi, brána, firmware), parovani, odparovat, ota, restart, export/zapsat-firmware,
 * a PUT zařízení s poli mimo záložky 'zarizeni'/'dite' (ladění zvuku, modely, rozhovor). Jinak 403 česky.
 *
 * POST   /api/relace                       body { jmeno, pin, role } -> Relace (role technik ověří TECH_PIN)
 * POST   /api/parovani                     body ParovaniRequest -> Device       (technik; pošle 'sparovano' + config)
 * DELETE /api/parovani/:mac                -> { ok: true }                      (technik; odmítne čekajícího: 'odmitnuto')
 * POST   /api/zarizeni/:id/odparovat       -> { ok: true }                      (technik; prikaz odparovat, smaže token)
 * POST   /api/zarizeni/:id/vydat           body VydatRequest -> PrikazVysledek  (uloží dítě do yaml + prikaz vydat)
 * POST   /api/zarizeni/:id/vratit          -> PrikazVysledek                    (smaže dítě, paměť, přepisy, souhrn + prikaz vratit)
 * POST   /api/zarizeni/:id/prikaz          body PrikazRequest -> PrikazVysledek (najit, zacit, ukoncit, hlasitost; restart = technik)
 * GET    /api/firmware                     -> FirmwareSoubor[]                  (technik)
 * POST   /api/firmware                     body = .bin (application/octet-stream), hlavička X-Nazev-Souboru -> FirmwareSoubor (technik, max 3 MB)
 * DELETE /api/firmware/:soubor             -> { ok: true }                      (technik)
 * POST   /api/zarizeni/:id/ota             body { soubor } -> PrikazVysledek    (technik; 409 když v_rozhovoru nebo offline)
 * Nové vydání v ostrém provozu vyžaduje připojení a výslovný stav klid mimo rozhovor. Jinak 409.
 * Při ztrátě potvrzení, vrácení bez spojení nebo testovacím vydání přes místní API se změna uloží
 * a vrátí { ok: true, odlozeno: true, zprava }. Spárovanému zařízení se příkaz pošle po připojení.
 * najit/zacit/ukoncit/hlasitost/restart/ota offline vrátí 409 'Medvídek je offline.'
 * Technik navíc: DELETE zařízení, otevřít složku s daty. config.h lze stáhnout i odkazem (lístek v cookie z /export).
 *
 * BRÁNA 0.0.0.0:3001 (nahrazuje HTTP POST událostí z fáze 2): WebSocket /ws/zarizeni + GET /ota/:soubor
 * (hlavička X-Hugo-Token = token spárovaného medvídka). UDP 47800 discovery + mDNS _hugo._tcp.
 * Tokeny: data/parovani.json (gitignore) jen jako SHA-256, porovnání timingSafeEqual.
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

/** Jen skutečné údaje ze spojení a uložených rozhovorů; null = neznámé (UI ukáže „—"). */
export interface Diagnostika {
  firmware_verze: string | null;
  pripojeno: boolean;
  posledni_kontakt: string | null;
  /** spočítáno z doby běhu připojeného medvídka */
  posledni_restart: string | null;
  wifi_signal_dbm: number | null;
  ram_kb: number | null;
  /** průměr stt + claude + tts u odpovědí Huga v uložených rozhovorech */
  prumerna_odezva_ms: number | null;
  rozhovoru_dnes: number;
  /** nejnovější první, nejvýš 10 */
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
