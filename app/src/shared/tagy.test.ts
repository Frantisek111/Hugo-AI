import { describe, expect, it } from 'vitest';
import { extractTags, urovenZTextu } from './tagy';

describe('extractTags – stejné chování jako firmware', () => {
  it('bez značek vrátí ořezaný text', () => {
    expect(extractTags('  Ahoj, jak se máš?  ')).toEqual({ text: 'Ahoj, jak se máš?', pamatuj: [], upozorneni: [], pribeh: false });
  });
  it('pamatuj na konci', () => {
    const r = extractTags('Bertík, to je dobrý jméno.{{pamatuj: má psa Bertíka}}');
    expect(r.text).toBe('Bertík, to je dobrý jméno.');
    expect(r.pamatuj).toEqual(['má psa Bertíka']);
  });
  it('příliš krátký fakt se zahodí', () => expect(extractTags('Jo.{{pamatuj: ok}}').pamatuj).toEqual([]));
  it('upozornění info', () => {
    const r = extractTags('Maminka bude brzo tady.{{upozorneni: info | chce za maminkou}}');
    expect(r.text).toBe('Maminka bude brzo tady.');
    expect(r.upozorneni).toEqual([{ uroven: 'info', popis: 'chce za maminkou' }]);
  });
  it('upozornění naléhavé s diakritikou a velkými písmeny', () => {
    const r = extractTags('To není tvoje vina.{{Upozornění: Naléhavé | říká, že ho někdo bije}}');
    expect(r.upozorneni).toEqual([{ uroven: 'nalehave', popis: 'říká, že ho někdo bije' }]);
  });
  it('důležité s diakritikou', () => expect(extractTags('x{{upozorneni: důležité | bolí ho ruka}}').upozorneni[0].uroven).toBe('dulezite'));
  it('neznámá úroveň → dulezite (radši víc než míň)', () =>
    expect(extractTags('x{{upozorneni: hodne | pláče}}').upozorneni[0]).toEqual({ uroven: 'dulezite', popis: 'pláče' }));
  it('bez svislítka: samotná úroveň', () => expect(extractTags('x{{upozorneni: nalehave}}').upozorneni[0]).toEqual({ uroven: 'nalehave', popis: '' }));
  it('bez svislítka: jen popis', () => expect(extractTags('x{{upozorneni: chce na záchod}}').upozorneni[0]).toEqual({ uroven: 'dulezite', popis: 'chce na záchod' }));
  it('víc značek + pohádka', () => {
    const r = extractTags('{{pribeh}}Byl jednou drak.{{pamatuj: má rád draky}}{{upozorneni: info | nudí se}}');
    expect(r).toEqual({ text: 'Byl jednou drak.', pamatuj: ['má rád draky'], upozorneni: [{ uroven: 'info', popis: 'nudí se' }], pribeh: true });
  });
  it('useknutá značka sahá do konce textu', () => {
    const r = extractTags('Sestřička už jde.{{upozorneni: nalehave | nemůže dých');
    expect(r.text).toBe('Sestřička už jde.');
    expect(r.upozorneni).toEqual([{ uroven: 'nalehave', popis: 'nemůže dých' }]);
  });
  it('značka uprostřed věty', () => expect(extractTags('Jo {{pamatuj: bojí se jehel}}to chápu.').text).toBe('Jo to chápu.'));
  it('neznámá značka se jen odstraní', () => expect(extractTags('Ahoj.{{neco: x}}').text).toBe('Ahoj.'));
  it('urovenZTextu', () => {
    expect(urovenZTextu(' NALEHAVE ')).toBe('nalehave');
    expect(urovenZTextu('informace')).toBe('info');
    expect(urovenZTextu('')).toBe('dulezite');
  });
});
