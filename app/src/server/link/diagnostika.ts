import { POPIS_CHYBY_MEDVIDKA } from '../../shared/diagnostika.js';
import type { FirmwareUdalost } from '../../shared/udalosti.js';

type PopisChyby = Pick<Extract<FirmwareUdalost, { typ: 'chyba' }>, 'faze' | 'zprava'>;
const FAZE = new Map<string, PopisChyby['faze']>([
  ['stt', 'stt'], ['soniox', 'stt'], ['llm', 'llm'], ['claude', 'llm'],
  ['tts', 'tts'], ['wifi', 'wifi'], ['audio', 'audio'],
]);

/** Volný text od zařízení může obsahovat část rozhovoru. Pro personál stačí postižená funkce. */
export function verejnaChyba(vstup: unknown): PopisChyby {
  const faze = typeof vstup === 'string' ? FAZE.get(vstup.trim().toLowerCase()) ?? 'jine' : 'jine';
  return { faze, zprava: POPIS_CHYBY_MEDVIDKA[faze] };
}
