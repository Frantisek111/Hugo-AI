import { describe, expect, it } from 'vitest';
import { BearZprava } from '../../shared/protokol.js';
import { verejnaChyba } from './diagnostika.js';
import { naUdalost, zkratitPole } from './prevod.js';

const klic = { boot: 15, seq: 3 };
const soukrome = 'NEVEREJNY-DETAIL-42';

describe('chyba ze spojení medvídka', () => {
  it.each([
    ['STT', 'stt', 'Nepodařilo se rozpoznat řeč.'],
    ['Soniox', 'stt', 'Nepodařilo se rozpoznat řeč.'],
    ['llm', 'llm', 'Nepodařilo se připravit odpověď.'],
    [' CLAUDE ', 'llm', 'Nepodařilo se připravit odpověď.'],
    ['TtS', 'tts', 'Nepodařilo se převést text na řeč.'],
    ['WiFi', 'wifi', 'Medvídek ohlásil chybu Wi-Fi.'],
    ['audio', 'audio', 'Medvídek ohlásil chybu zvuku.'],
    [soukrome, 'jine', 'Medvídek ohlásil chybu.'],
    ['__proto__', 'jine', 'Medvídek ohlásil chybu.'],
  ])('z fáze %s vrátí jen veřejné údaje a čas v milisekundách', (vstup, faze, zprava) => {
    const z = BearZprava.parse(zkratitPole({
      typ: 'chyba', ts: 123, faze: vstup, zprava: soukrome.repeat(50), detail: { text: soukrome },
    }));
    expect(naUdalost(z, klic)).toEqual({ ...klic, ts: 123_000, uptime_ms: 0, typ: 'chyba', faze, zprava });
    expect(verejnaChyba(faze)).toEqual({ faze, zprava });
  });

  it('nepoužije klíče prototypu, části řetězce ani převod objektu na text', () => {
    const objekt = { toString() { throw new Error('Nevyžádaný převod'); } };
    for (const faze of [null, undefined, 0, false, 'constructor', 'toString', 'stt detail', ['wifi'], objekt]) {
      expect(verejnaChyba(faze)).toEqual({ faze: 'jine', zprava: 'Medvídek ohlásil chybu.' });
    }
    expect(zkratitPole({ typ: objekt })).toEqual({ typ: objekt });
  });

  it('nemění znění replik, překladů ani proseb dítěte', () => {
    const replika = { typ: 'replika', kdo: 'hugo', text: 'WiFi?', preklad: 'Wi-Fi?', preklad_dite: 'Co je Wi-Fi?' };
    const prosba = { typ: 'upozorneni', uroven: 'info', popis: 'Prosba', citace: 'Chci deku.', prosba: true, vzkaz: 'Je mi zima.' };
    for (const data of [replika, prosba]) {
      const z = BearZprava.parse(zkratitPole({ ...data, id: 'zkouska' }));
      expect(naUdalost(z, klic)).toMatchObject(data);
    }
  });
});
