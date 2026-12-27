/** Volný technický text od medvídka nemá patřit do přepisu, živého stavu ani do hlášení personálu. */
export const POPIS_CHYBY_MEDVIDKA = {
  stt: 'Nepodařilo se rozpoznat řeč.',
  llm: 'Nepodařilo se připravit odpověď.',
  tts: 'Nepodařilo se převést text na řeč.',
  wifi: 'Medvídek ohlásil chybu Wi-Fi.',
  audio: 'Medvídek ohlásil chybu zvuku.',
  jine: 'Medvídek ohlásil chybu.',
} as const;

const popisy = new Set<string>(Object.values(POPIS_CHYBY_MEDVIDKA));

/** I při postupné aktualizaci Centra může starší server ještě poslat původní zprávu. */
export function overenyPopisChyby(zprava: string): string {
  return popisy.has(zprava) ? zprava : POPIS_CHYBY_MEDVIDKA.jine;
}

/** Hlášení OTA neobsahuje číslo příkazu ani verzi skutečně spuštěného firmwaru. */
export function hlaseniAktualizace(ok: boolean): string {
  return ok ? 'Medvídek ohlásil dokončení aktualizace.' : 'Medvídek ohlásil chybu při aktualizaci.';
}
