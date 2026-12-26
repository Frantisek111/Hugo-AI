import { describe, expect, it } from 'vitest';
import { csvTabulka } from './csv.js';

describe('společný export CSV', () => {
  it.each(['=', '+', '-', '@', '  =', '\u00a0\t+', '\uFEFF\u200B-', ' \u0000@', '＝', '＋', '－', '＠'])(
    'chrání i text s předponou %j v záhlaví a v datech', (zacatek) => {
      const text = zacatek + '1';
      expect(csvTabulka([text], [[text]])).toBe(`\uFEFF'${text}\r\n'${text}\r\n`);
    },
  );

  it('ponechá číselné hodnoty, prázdné buňky i běžné texty beze změny', () => {
    expect(csvTabulka(['Před', 'Po', 'Snížení', 'Text'], [[0, 3, -3, '-3'], [null, 2.5, null, '  A+B']]))
      .toBe("\uFEFFPřed;Po;Snížení;Text\r\n0;3;-3;'-3\r\n;2.5;;  A+B\r\n");
  });

  it('uvozuje středníky, nové řádky a uvozovky uvnitř jedné buňky', () => {
    expect(csvTabulka(['Předání'], [['  =A;"B"\r\n+C'], ['\ttext'], ['\ntext']]))
      .toBe(`\uFEFFPředání\r\n"'  =A;""B""\r\n+C"\r\n'\ttext\r\n"'\ntext"\r\n`);
  });
});
