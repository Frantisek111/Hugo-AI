import { describe, expect, it } from 'vitest';
import { CHYBA_PLATI_MS, stitekZaloznihoHlasu, VAROVANI_HLASU } from './ChybaMedvidka';

const ted = Date.parse('2026-11-29T12:00:00.000Z');

describe('varování záložního hlasu', () => {
  it('ukáže varování při chybě TTS po dobu platnosti chyby', () => {
    expect(stitekZaloznihoHlasu({ faze: 'tts', cas: new Date(ted - 10_000).toISOString() }, false, ted)).toBe(VAROVANI_HLASU);
    expect(stitekZaloznihoHlasu({ faze: 'tts', cas: new Date(ted - CHYBA_PLATI_MS - 1).toISOString() }, false, ted)).toBeNull();
  });

  it('ukáže chybějící voice_id i bez chyby připojení', () => {
    expect(stitekZaloznihoHlasu(null, true, ted)).toBe(VAROVANI_HLASU);
    expect(stitekZaloznihoHlasu(null, null, ted)).toBeNull();
  });
});
