/**
 * Záložka „Nastavení medvídka“: čisté výpočty bez Reactu.
 * Medvídek config nepotvrzuje. Hlasitost, jas a jazyk ale hlásí v pravidelné zprávě stav (SpojeniZarizeni),
 * takže u nich jde poznat, že je změna opravdu v medvídkovi. U ostatních víme jen, že ji server odeslal.
 */
import { jasNaProcenta, procentaNaJas } from '@shared/jas';
import type { SpojeniZarizeni } from '@shared/udalosti';

/** živě posílané hodnoty této záložky */
export type ZivyKlic = 'hlasitost' | 'jas' | 'jazyk' | 'rychlost' | 'preruseni' | 'hlas';

/** klíče, které medvídek sám hlásí ve zprávě stav */
const HLASENE = ['hlasitost', 'jas', 'jazyk'] as const;
type HlasenyKlic = (typeof HLASENE)[number];
const jeHlaseny = (k: ZivyKlic): k is HlasenyKlic => (HLASENE as readonly string[]).includes(k);

export type Hodnota = number | string;

/** poslední odeslaná změna jednoho ovládacího prvku */
export interface Odeslani {
  hodnota: Hodnota;
  /** PUT /api/zarizeni/:id: běží, prošel, nebo selhal */
  put: 'probiha' | 'ok' | 'chyba';
  /** text chyby (ApiChyba.message) */
  chyba?: string;
}

export interface StavZmeny {
  text: string;
  tone: 'muted' | 'ok' | 'danger';
}

export const TEXT_OFFLINE = 'Medvídek není připojený. Změna se projeví po připojení.';
export const TEXT_ULOZENO = 'Uloženo ✓';
export const TEXT_ODESILAM = 'Odesílám…';
export const TEXT_ODESLANO = 'Uloženo v Centru. Medvídek tuto hodnotu nehlásí.';
export const TEXT_CEKAM = 'Uloženo v Centru. Medvídek zatím hlásí jinou hodnotu.';

type SpojeniStavu = Pick<SpojeniZarizeni, 'pripojeno' | 'hlasitost' | 'jas' | 'jazyk'>;

/**
 * Co napsat pod ovládací prvek po změně. Nic se neodeslalo = null.
 * Chyba má přednost; offline medvídek dostane celou konfiguraci po připojení.
 */
export function stavZmeny(klic: ZivyKlic, odeslani: Odeslani | null, spojeni: SpojeniStavu | null): StavZmeny | null {
  if (!odeslani) return null;
  if (odeslani.put === 'chyba') return { text: odeslani.chyba || 'Změnu se nepodařilo uložit.', tone: 'danger' };
  if (odeslani.put === 'probiha') return { text: TEXT_ODESILAM, tone: 'muted' };
  if (!spojeni?.pripojeno) return { text: TEXT_OFFLINE, tone: 'muted' };
  const hlasena = jeHlaseny(klic) ? spojeni[klic] : null;
  // starší firmware hodnotu nehlásí (null): víc než „odesláno“ říct nejde
  if (hlasena == null) return { text: TEXT_ODESLANO, tone: 'muted' };
  return hlasena === odeslani.hodnota ? { text: TEXT_ULOZENO, tone: 'ok' } : { text: TEXT_CEKAM, tone: 'muted' };
}

/** Síla Wi-Fi slovem i s číslem: „silný, -55 dBm“. Neznámá = „—“. */
export function signalText(rssi: number | null | undefined): string {
  if (rssi == null || !Number.isFinite(rssi)) return '—';
  const slovo = rssi >= -60 ? 'silný' : rssi >= -70 ? 'dobrý' : rssi >= -80 ? 'slabý' : 'velmi slabý';
  return `${slovo}, ${Math.round(rssi)} dBm`;
}

/** Posuvník jasu je v procentech, medvídek (LED_BRIGHTNESS) má 0–255. */
export const jasProPosuvnik = (ledBrightness: number): number => jasNaProcenta(ledBrightness);
export const jasDoMedvidka = (procenta: number): number => procentaNaJas(procenta);

export const ZKUSEBNI_VETA = 'Ahoj, takhle nahlas teď mluvím.';

/** Proč teď nejde vyzkoušet hlasitost (věta pro sestru), nebo null, když jde. */
export function duvodBezZkousky(spojeni: Pick<SpojeniZarizeni, 'pripojeno' | 'v_rozhovoru'> | null): string | null {
  if (!spojeni?.pripojeno) return 'Medvídek není připojený.';
  if (spojeni.v_rozhovoru) return 'Medvídek je v rozhovoru, zkouška by ho přerušila.';
  return null;
}
