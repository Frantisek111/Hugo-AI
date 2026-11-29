/**
 * FÁZE 10 – KONTRAKT: výběr hlasu Huga (ElevenLabs). Medvídek: PROTOCOL.md 9a – config {hlas, rychlost_hlasu}, platí od další věty.
 * Klíč ELEVENLABS_API_KEY je jen v app/.env a volá ho jen server; do prohlížeče nikdy (ani v chybě).
 *
 * KTERÝ HLAS JE NASTAVENÝ: Device.hlas_vlastni === true → Device.VOICE_ID / VOICE_SPEED (přepsáno u medvídka),
 *   jinak nastaveni.hlas_oddeleni[device.oddeleni] (výchozí hlas oddělení), jinak nastaveni.vychozi.VOICE_ID / VOICE_SPEED.
 *   Neplatné legacy ID zůstává pro varování čitelné, ale config medvídka pošle platný globální výchozí hlas / VOICE_ID_NAHRADNI.
 *   Server ho posílá v config {hlas, rychlost_hlasu} hned po změně a po každém připojení (link/spravce.ts, deviceToConfig).
 *
 * API (cookie relace; jen SPRÁVCE, mimo „Zkusit na medvídkovi“, které smí i sestra u svého oddělení; vše do Záznamu činností):
 *   GET  /api/hlasy                         -> SeznamHlasu      (GET https://api.elevenlabs.io/v1/voices, cache 10 min)
 *   GET  /api/hlasy/:voiceId/ukazka-cs      -> audio/mpeg       (TTS eleven_flash_v2_5, language_code cs, věta UKAZKA_CS;
 *                                                                 cache na disku data/hlasy/<voiceId>.mp3)
 *   PUT  /api/nastaveni/hlas-oddeleni       body HlasOddeleni   -> Settings (audit 'hlas_zmenen', config push medvídkům oddělení)
 *   POST /api/zarizeni/:id/zkusit-hlas                          -> PrikazVysledek (rict { text: ZKOUSKA_NA_MEDVIDKOVI, hlas: 'hugo' }; audit 'hlas_zkouska')
 *   (přepsání u medvídka = PUT /api/zarizeni/:id { hlas_vlastni, VOICE_ID, VOICE_SPEED } jako ostatní pole)
 * Varování: chyba medvídka faze 'tts' (spojeni.posledni_chyba) nebo VOICE_ID mimo seznam hlasů účtu → štítek u medvídka
 *   „Hlas není v účtu ElevenLabs, mluví záložním“.
 */

export const UKAZKA_CS = 'Ahoj, já jsem Hugo. Chceš, ať ti ukážu, jak to u doktora bude?';
export const ZKOUSKA_NA_MEDVIDKOVI = 'Ahoj, tohle je můj nový hlas.';
export const RYCHLOST_MIN = 0.7;
export const RYCHLOST_MAX = 1.2;
export const RYCHLOST_KROK = 0.05;
/** Bezpečný výchozí hlas pro čtení starších konfiguračních souborů s neplatným ID. */
export const VOICE_ID_NAHRADNI = 'OAAjJsQDvpg3sVjiLgyl';
/** voice_id z ElevenLabs: 15–40 znaků, písmena a číslice (PROTOCOL 9a) */
export const VOICE_ID_VZOR = /^[A-Za-z0-9]{15,40}$/;

export interface HlasEleven {
  voice_id: string;
  jmeno: string;
  /** z labels: gender / age / accent / description (co je k dispozici) */
  pohlavi: string | null;
  vek: string | null;
  prizvuk: string | null;
  popis: string | null;
  /** ukázka od ElevenLabs (anglicky); pro češtinu /api/hlasy/:id/ukazka-cs */
  preview_url: string | null;
}

export interface SeznamHlasu {
  /** false = chybí ELEVENLABS_API_KEY (UI vysvětlí, kam ho zadat) */
  klic: boolean;
  hlasy: HlasEleven[];
  chyba?: string;
}

export interface HlasOddeleni {
  oddeleni: string;
  voice_id: string;
  rychlost: number;
}
