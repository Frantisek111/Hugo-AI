import { describe, expect, it } from 'vitest';
import type { Navsteva } from '@shared/vysetreni';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { hledani, seraditCekajici, termin, vysetreniText } from './model';

const ted = new Date(2026, 9, 25, 16, 0).getTime();
const navsteva = (id: string, den?: number, hodina = 10): Navsteva => ({
  id, zarizeni: '', nazev_zarizeni: '', oddeleni: 'Dětská ambulance', umisteni: '', vysetreni: 'odber', jazyk: 'cs',
  dite_jmeno: 'Eliška', dite_vek: '8', zacatek: new Date(ted).toISOString(), konec: null, faze_aktualni: null,
  casova_osa: [], strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false, stav: 'ceka',
  planovano: den ? new Date(2026, 9, den, hodina, 30).toISOString() : null,
});

describe('Přehled návštěv', () => {
  it('nabídne dnešek, návštěvy bez termínu, dřívější a budoucí termíny, aniž mění původní data', () => {
    const vse = [navsteva('zitra', 26), navsteva('dopoledne', 25), navsteva('vcera', 24), navsteva('bez'), navsteva('rano', 25, 7)];
    expect(seraditCekajici(vse, ted).map((n) => n.id)).toEqual(['rano', 'dopoledne', 'bez', 'vcera', 'zitra']);
    expect(vse[0].id).toBe('zitra');
  });

  it('české časy se řídí místní půlnocí i v den změny času', () => {
    expect(termin(navsteva('a', 24), ted)?.den).toBe('Včera');
    expect(termin(navsteva('b', 25, 0), ted)).toMatchObject({ den: 'Dnes', cas: '00:30' });
    expect(termin(navsteva('c', 26), ted)?.den).toBe('Zítra');
    expect(termin(navsteva('d'), ted)).toBeNull();
    expect(termin({ ...navsteva('e'), planovano: 'chybí' }, ted)).toBeNull();
    expect(termin({ ...navsteva('f', 26), stav: 'probiha' }, ted)).toMatchObject({ den: 'Dnes', cas: '16:00' });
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
