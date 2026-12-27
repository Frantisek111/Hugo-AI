import { describe, expect, it } from 'vitest';
import type { Navsteva } from '@shared/vysetreni';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { hledani, seraditCekajici, termin, vysetreniText } from './model';

const ted = Date.parse('2026-10-25T15:00:00Z');
const navsteva = (id: string, planovano: string | null = null): Navsteva => ({
  id, zarizeni: '', nazev_zarizeni: '', oddeleni: 'Dětská ambulance', umisteni: '', vysetreni: 'odber', jazyk: 'cs',
  dite_jmeno: 'Eliška', dite_vek: '8', zacatek: new Date(ted).toISOString(), konec: null, faze_aktualni: null,
  casova_osa: [], strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false, stav: 'ceka',
  planovano,
});

describe('Přehled návštěv', () => {
  it('nabídne dnešek, návštěvy bez termínu, dřívější a budoucí termíny, aniž mění původní data', () => {
    const vse = [
      navsteva('zitra', '2026-10-25T23:00:00Z'), navsteva('dopoledne', '2026-10-25T09:30:00Z'),
      navsteva('vcera', '2026-10-24T21:59:59Z'), navsteva('bez'), navsteva('rano', '2026-10-24T22:00:00Z'),
    ];
    expect(seraditCekajici(vse, ted).map((n) => n.id)).toEqual(['rano', 'dopoledne', 'bez', 'vcera', 'zitra']);
    expect(vse[0].id).toBe('zitra');
  });

  it('porovnává české kalendářní dny a u probíhající návštěvy používá skutečný začátek', () => {
    expect(termin(navsteva('a', '2026-10-24T21:59:59Z'), ted)?.den).toBe('Včera');
    expect(termin(navsteva('b', '2026-10-24T22:30:00Z'), ted)).toMatchObject({ den: 'Dnes', cas: '00:30' });
    expect(termin(navsteva('c', '2026-10-25T23:00:00Z'), ted)?.den).toBe('Zítra');
    expect(termin(navsteva('d'), ted)).toBeNull();
    expect(termin(navsteva('e', 'chybí'), ted)).toBeNull();
    expect(termin({ ...navsteva('f', '2026-10-26T09:30:00Z'), stav: 'probiha' }, ted)).toMatchObject({ den: 'Dnes', cas: '16:00' });
    expect(termin(navsteva('g', '2026-11-11T23:00:00Z'), ted)?.den).toBe('12. 11. 2026');
  });

  it('v opakované hodině řadí podle okamžiku a ponechá označení pásma mimo čas', () => {
    const letni = navsteva('prvni', '2026-10-25T02:30:00+02:00');
    const zimni = navsteva('druhy', '2026-10-25T02:30:00.500+01:00');
    const po = navsteva('po', '2026-10-25T02:00:00Z');
    expect(seraditCekajici([po, zimni, letni], ted)).toEqual([letni, zimni, po]);
    expect(termin(letni, ted)).toEqual({ iso: letni.planovano, den: 'Dnes', cas: '02:30', pasmo: 'letní čas' });
    expect(termin(zimni, ted)).toEqual({ iso: zimni.planovano, den: 'Dnes', cas: '02:30', pasmo: 'zimní čas' });
    expect(termin(po, ted)).toEqual({ iso: po.planovano, den: 'Dnes', cas: '03:00' });
  });

  it('na jaře se i poslední minuta třiadvacetihodinového dne řadí před návštěvy bez termínu', () => {
    const rano = Date.parse('2026-03-28T23:30:00Z');
    const vecer = navsteva('vecer', '2026-03-29T21:59:00Z');
    const pulnoc = navsteva('pulnoc', '2026-03-29T22:00:00Z');
    const vcera = navsteva('vcera', '2026-03-28T22:59:00Z');
    const starsi = navsteva('starsi', '2026-03-27T14:00:00Z');
    const bez = navsteva('bez');
    expect(seraditCekajici([pulnoc, starsi, bez, vecer, vcera], rano)).toEqual([vecer, bez, vcera, starsi, pulnoc]);
    expect(termin(vecer, rano)).toMatchObject({ den: 'Dnes', cas: '23:59' });
    expect(termin(pulnoc, rano)).toMatchObject({ den: 'Zítra', cas: '00:00' });
    expect(termin(vcera, rano)?.den).toBe('Včera');
  });

  it('hledá na oddělení bez ohledu na diakritiku a pořadí slov, nikoliv v soukromém plánu', () => {
    const n = navsteva('a');
    expect(hledani('  ODBER eliŠKa  ').navsteva(n)).toBe(true);
    expect(hledani('  ').aktivni).toBe(false);
    expect(hledani('tajný').navsteva({ ...n, plan: { text: 'Tajný plán', zdroj: 'domov', cas: n.zacatek } })).toBe(false);
    expect(hledani('luzko 8 ada').medvidek({
      device: { CHILD_NAME: 'Áda', nazev: 'Hugo', oddeleni: 'Příjem', umisteni: 'Lůžko 8', PROCEDURE: '' },
    } as PohledZarizeni)).toBe(true);
    expect(vysetreniText({ ...n, vysetreni: '' })).toBe('Bez vyšetření');
    expect(hledani('odběr').navsteva({ ...n, vysetreni: '' })).toBe(false);
  });
});
