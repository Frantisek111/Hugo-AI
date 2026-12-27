/**
 * KONTRAKT API mezi prohlížečem a serverem (Fastify, 127.0.0.1:8787, Vite proxy /api).
 * Všechny chyby: HTTP 4xx/5xx a tělo ApiError (česky).
 *
 * GET    /api/stav                         -> Snapshot
 * GET    /api/udalosti                     -> SSE; událost "snapshot" (data = Snapshot JSON) hned po připojení
 *                                             a po každé změně (soubor, uložení z UI, událost z medvídka).
 *                                             Každých 15 s událost "ping" (data {}); po 35 s ticha se klient připojí znovu.
 * POST   /api/zarizeni                     body NewDeviceRequest -> Device (201)
 * PUT    /api/zarizeni/:id                 body UpravaZarizeni (změny, původní hodnoty, návštěva) -> Device
 * DELETE /api/zarizeni/:id                 -> { ok: true }
 * POST   /api/zarizeni/:id/nove-dite       body { navsteva: string | null, revize_vraceni: string } -> Device (bez čekání na medvídka)
 * DELETE /api/zarizeni/:id/pamet/:index    body { navsteva: string | null, revize_pameti: string } -> { ok: true }
 * DELETE /api/zarizeni/:id/pamet           stejná kontrola celého seznamu jako pro jednotlivý údaj -> { ok: true }
 *                                             Aktuální verze je v Snapshot.revize_pameti[id]. Při změně seznamu server vrací 409.
 * GET    /api/zarizeni/:id/diagnostika     -> Diagnostika (jen skutečné údaje, neznámé = null)
 * GET    /api/zarizeni/:id/export          -> ExportNahled (náhled s maskovanými tajemstvími)
 * GET    /api/zarizeni/:id/config.h        -> text/plain s maskovanými tajnými hodnotami.
 *                                             ?stahnout=1&revize_exportu=<uuid> vrací přílohu se skutečnými klíči.
 *                                             Jen nativní odkaz po potvrzení. Nikdy nenačítat přílohu do JS.
 * POST   /api/zarizeni/:id/zapsat-firmware body { revize_exportu: string } -> ZapisVysledek (záloha .bak)
 * GET    /api/zarizeni/:id/config          -> FirmwareConfig JSON (pro budoucí stahování medvídkem přes Wi-Fi)
 * PUT    /api/nastaveni                    body SettingsPatch -> Settings
 * PUT    /api/nastaveni/hlas-oddeleni      body { oddeleni, voice_id, rychlost } -> Settings
 *                                             X-Hugo-Nastaveni je JSON s revizemi ze Snapshot.revize_nastaveni
 *                                             při zahájení úprav. Jen klíče z SettingsPatch, u hlasu jen hlas_oddeleni.
 *                                             Při neshodě server vrátí 409 a neuloží žádnou část změny.
 * GET    /api/tajne                        -> StavTajne[] (pevné klíče a jednoznačné profily Wi-Fi)
 * PUT    /api/tajne/:klic                  body { hodnota: string } -> StavTajne
 *                                             X-Hugo-Tajne obsahuje revizi právě upravovaného klíče z GET.
 *                                             Změna profilu nebo hodnoty vrátí 409. Mezery na obou koncích se zachovají.
 * GET    /api/historie?zarizeni=<id>       -> HistoryEntry[] (nejnovější první, max 500)
 * POST   /api/system/otevrit-slozku        -> { ok: true }  (otevře složku data v Průzkumníku)
 *
 * ======================= FÁZE 3 (spojení s medvídky, role, OTA) =======================
 * Typy: src/shared/udalosti.ts (sekce FÁZE 3), drátový protokol: src/shared/protokol.ts.
 * Účty s relací hugo_relace mají roli sestra nebo správce (spravce). Sestra vidí jen přidělená oddělení,
 * správce navíc spravuje párování, aktualizace, tajné údaje, účty a technická nastavení.
 * V provozu vyžadují PUT zařízení, DELETE paměti i příkazy vratit, nove-dite, faze, souhrn, rict, kontext,
 * zkusit-hlas, jazyk a prikaz ve svém těle navsteva: UUID původní návštěvy, nebo výslovně null, když žádná není.
 * Neshoda vrátí 409. Údaje dítěte se nastavují až při vydání. Při vydání navsteva značí čekající návštěvu.
 * SpojeniZarizeni.nepotvrzeno blokuje další vydání i zápůjčku. Vrácení může nahradit nepotvrzené vydání.
 *
 * POST   /api/parovani                     body ParovaniRequest -> Device       (správce; pošle 'sparovano' + config)
 * DELETE /api/parovani/:mac                body { od } -> { ok: true }                      (správce; odmítne čekajícího: 'odmitnuto')
 * POST   /api/zarizeni/:id/odparovat       body { mac, puvodni: PuvodniZarizeniParovani } -> { ok: true } (správce, zruší přístup)
 * U existujícího ID vyžadují párování i odpárování v provozu přesný původní název, umístění a oddělení v puvodni.
 * POST   /api/zarizeni/:id/vydat           body VydatRequest & { cil: CilPredani } -> PrikazVysledek s odlozeno
 * V poli cil odešlete původní hodnoty mac, oddeleni, nazev a umisteni. Nová místnost patří do umisteni mimo cil.
 * Při změně původních údajů zvolte medvídka znovu. Předání bez potvrzení neopakujte.
 * POST   /api/zarizeni/:id/vratit          body { navsteva: string | null, revize_vraceni: string } -> PrikazVysledek
 * Obě vrácení mažou údaje dítěte, paměť, přepisy a souhrn a odesílají příkaz vratit. Při otevření potvrzení
 * vezměte návštěvu i Snapshot.revize_vraceni[id] ze stejného přehledu. Po 409 je nutné nové potvrzení.
 * POST   /api/zarizeni/:id/prikaz          body PrikazRequest -> PrikazVysledek (najit, zacit, ukoncit, hlasitost; restart = správce)
 * Správa firmwaru je dostupná jen místnímu správci. Bez HUGO_OTA=1 je seznam prázdný a zápis vrací 403.
 * GET    /api/firmware/prehled             -> { povoleno: boolean, soubory: FirmwareSoubor[] }
 * GET    /api/firmware                     -> FirmwareSoubor[]
 * POST   /api/firmware                     body = .bin (application/octet-stream), hlavička X-Nazev-Souboru -> FirmwareSoubor (správce, max 3 MB)
 * DELETE /api/firmware/:soubor             body { sha256 } -> { ok: true }
 * POST   /api/zarizeni/:id/ota             body { soubor, sha256, mac, ota_revize } -> PrikazVysledek
 * Potvrzení příkazu nezaručuje dokončenou instalaci. Po připojení je nutné ověřit verzi v přehledu.
 * Nové vydání v ostrém provozu vyžaduje připojení a výslovný stav klid mimo rozhovor. Jinak 409.
 * Při ztrátě potvrzení, vrácení bez spojení nebo testovacím vydání přes místní API se změna uloží
 * a vrátí { ok: true, odlozeno: true, zprava }. Spárovanému zařízení se příkaz pošle po připojení.
 * najit/zacit/ukoncit/hlasitost/restart/ota bez spojení vrátí 409.
 * Správce navíc: DELETE zařízení, otevřít složku s daty. Stažení i zápis vyžadují nový náhled z /export.
 *
 * BRÁNA 127.0.0.1:3001, po povolení HUGO_BEAR_LAN také v síti (nahrazuje HTTP POST událostí z fáze 2): WebSocket /ws/zarizeni + GET /ota/:soubor
 * (X-Hugo-Token vybraného medvídka, jedno stažení schválené verze do dvou minut). UDP 47800 discovery + mDNS _hugo._tcp.
 * Tokeny: data/parovani.json (gitignore) jen jako SHA-256, porovnání timingSafeEqual.
 */
import { z } from 'zod';
import { overenyPopisChyby } from './diagnostika.js';
import type { Device, DevicePatch, FirmwareKey } from './schema';

/** Původní stav patří jen ke kontrole zápisu. Nikdy se neposílá do medvídka. */
export type UpravaZarizeni = DevicePatch & {
  navsteva: string | null;
  pred_zmenou: { mac: string; oddeleni: string; hodnoty: DevicePatch };
};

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

/** Neznámé hodnoty zůstávají prázdné. Ukázková ani neúplná data nevydáváme za měření. */
const casHlaseni = z.string().datetime({ offset: true });
export const Diagnostika = z.object({
  firmware_verze: z.string().nullable(),
  pripojeno: z.boolean(),
  posledni_kontakt: casHlaseni.nullable(),
  /** spočítáno z doby běhu připojeného medvídka */
  posledni_restart: casHlaseni.nullable(),
  wifi_signal_dbm: z.number().finite().nullable(),
  ram_kb: z.number().finite().nonnegative().nullable(),
  /** průměr stt + claude + tts u odpovědí Huga v uložených rozhovorech */
  prumerna_odezva_ms: z.number().finite().nonnegative().nullable(),
  rozhovoru_dnes: z.number().int().nonnegative(),
  /** nejnovější první, nejvýš 10 */
  posledni_chyby: z.array(z.object({ cas: casHlaseni, zprava: z.string().transform(overenyPopisChyby) })).max(10),
}).strict();
export type Diagnostika = z.infer<typeof Diagnostika>;

export const PLATNOST_EXPORTU_MS = 5 * 60_000;

export interface ExportNahled {
  /** Stejné zařízení a síť jako v tomto náhledu. Bez profilu jsou obě pole Wi-Fi prázdná. */
  cil: { id: string; wifi_profil: string; ssid: string };
  /** Jednorázová volba správce pro stažení nebo zápis. Platí nejvýše pět minut. */
  revize_exportu: string;
  /** config.h, tajemství nahrazená maskou ("sk-ant-…gAA" / "•••••") */
  nahled: string;
  /** V produkci se klíče pro cloudové služby smějí vložit jen po výslovném povolení. */
  sluzbyPovoleny: boolean;
  /** Prázdné položky ve výsledku včetně záměrně vynechaných klíčů služeb. */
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
