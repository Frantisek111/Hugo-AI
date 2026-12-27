import { describe, expect, it } from 'vitest';
import { wifiProExport } from './wifi.js';

describe('výběr Wi-Fi pro firmware', () => {
  const sit = { nazev: 'Dětské odd.', ssid: '  Testovací síť  ' };

  it('jen prázdný výběr znamená provoz bez sítě', () => {
    expect(wifiProExport('', [{ nazev: 'Profil', ssid: 'test' }])).toEqual({ stav: 'zadny' });
    expect(wifiProExport(' ', [{ ...sit, nazev: ' ' }])).toEqual({ stav: 'chybi' });
    expect(wifiProExport(sit.nazev, [])).toEqual({ stav: 'chybi' });
    expect(wifiProExport('Detske odd', [sit])).toEqual({ stav: 'chybi' });
  });

  it('zachová přesný název sítě a odvodí klíč jen pro vybraný profil', () => {
    expect(wifiProExport(sit.nazev, [sit, { nazev: 'Doma', ssid: 'test' }])).toEqual({
      stav: 'vybrany', profil: sit, klic: 'WIFI_PASS_DETSKE_ODD',
    });
  });

  it('nevrátí údaje pro prázdnou nebo neplatnou síť', () => {
    for (const ssid of ['', ' \t ', 'x'.repeat(65)]) {
      expect(wifiProExport(sit.nazev, [{ ...sit, ssid }])).toEqual({ stav: 'chybi' });
    }
  });

  it('odmítne dvojí název i jiný název se stejným klíčem', () => {
    for (const nazev of [sit.nazev, 'detske-odd', 'DĚTSKÉ ODD']) {
      const jina = { nazev, ssid: 'jiná' };
      expect(wifiProExport(sit.nazev, [sit, jina])).toEqual({ stav: 'kolize' });
      expect(wifiProExport(nazev, [jina, sit])).toEqual({ stav: 'kolize' });
    }
  });
});
