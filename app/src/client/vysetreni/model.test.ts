import { describe, expect, it } from 'vitest';
import { bodu, casKroku, casSekundy, trvaniOsy, dalsiKrok, dychaniBezi, kodJazyka, krokyVysetreni, platnyKrok, stavKroku, stitekStrachu, strachTon, textCasoveOsy, zmenaStrachu } from './model';

const odber = krokyVysetreni('odber');

describe('kroky vyšetření', () => {
  it('prázdné a neznámé vyšetření nemá průvodce', () => {
    for (const typ of ['', 'neco', null, undefined, 'constructor', '__proto__']) {
      expect(krokyVysetreni(typ)).toEqual([]);
      expect(dalsiKrok(krokyVysetreni(typ), null)).toBeNull();
    }
    expect(odber).toEqual(['priprava', 'gumicka', 'dezinfekce', 'vpich', 'hotovo']);
    expect(krokyVysetreni('ekg')).toEqual(['priprava', 'nalepky', 'lezet', 'hotovo']);
    expect(krokyVysetreni('uzv')).toEqual(['priprava', 'gel', 'vysetreni', 'hotovo']);
    expect(krokyVysetreni('jine')).toEqual(['priprava', 'zakrok', 'hotovo']);
  });

  it('platný je jen krok z tohoto vyšetření', () => {
    expect(platnyKrok(odber, 'vpich')).toBe('vpich');
    expect(platnyKrok(odber, 'gel')).toBeNull();
    expect(platnyKrok(odber, null)).toBeNull();
    expect(platnyKrok(odber, undefined)).toBeNull();
  });

  it('další krok: první na začátku, nic po posledním', () => {
    expect(dalsiKrok(odber, null)).toBe('priprava');
    expect(dalsiKrok(odber, 'priprava')).toBe('gumicka');
    expect(dalsiKrok(odber, 'vpich')).toBe('hotovo');
    expect(dalsiKrok(odber, 'hotovo')).toBeNull();
  });

  it('stav kroku: hotové, aktuální, další, čekající', () => {
    const stavy = (a: Parameters<typeof stavKroku>[2]) => odber.map((k) => stavKroku(odber, k, a));
    expect(stavy(null)).toEqual(['dalsi', 'cekajici', 'cekajici', 'cekajici', 'cekajici']);
    expect(stavy('dezinfekce')).toEqual(['hotovo', 'hotovo', 'aktualni', 'dalsi', 'cekajici']);
    expect(stavy('hotovo')).toEqual(['hotovo', 'hotovo', 'hotovo', 'hotovo', 'hotovo']);
  });
});

describe('časová osa', () => {
  const osa = [
    { krok: 'vpich' as const, cas: '2026-11-28T10:42:15+01:00' },
    { krok: 'hotovo' as const, cas: '2026-11-28T10:43:02+01:00' },
  ];
  it('vezme poslední čas kroku', () => {
    expect(casKroku(osa, 'vpich')).toBe(osa[0].cas);
    expect(casKroku(osa, 'gel')).toBeNull();
    expect(casKroku([...osa, { krok: 'vpich', cas: osa[1].cas }], 'vpich')).toBe(osa[1].cas);
  });
  it('složí text s vteřinami', () => {
    expect(textCasoveOsy(osa)).toBe('Vpich 10:42:15, Hotovo 10:43:02');
    expect(textCasoveOsy([])).toBe('');
  });
  it('použije stejný čas na kroku i v popisu osy po půlnoci', () => {
    const cas = '2026-07-14T22:04:09Z';
    expect(casSekundy(cas)).toBe('00:04:09');
    expect(textCasoveOsy([{ krok: 'vpich', cas }, { krok: 'hotovo', cas: 'chyba' }])).toBe('Vpich 00:04:09');
    expect(casSekundy(null)).toBe('');
  });
  it('spočítá trvání', () => {
    expect(trvaniOsy(osa)).toBe('0:47');
    expect(trvaniOsy([osa[0]])).toBeNull();
    expect(trvaniOsy([osa[1], osa[0]])).toBeNull();
  });
  it('při opakované hodině počítá uplynulý čas z původních okamžiků', () => {
    const opakovani = [
      { krok: 'vpich' as const, cas: '2026-10-25T00:59:51Z' },
      { krok: 'hotovo' as const, cas: '2026-10-25T01:00:02Z' },
    ];
    expect(textCasoveOsy(opakovani)).toBe('Vpich 02:59:51, Hotovo 02:00:02');
    expect(trvaniOsy(opakovani)).toBe('0:11');
  });
});

describe('dýchání', () => {
  it('příznak z medvídka má přednost, bez něj rozhoduje krok', () => {
    expect(dychaniBezi(true, 'priprava')).toBe(true);
    expect(dychaniBezi(false, 'vpich')).toBe(false);
    expect(dychaniBezi(undefined, 'vpich')).toBe(true);
    expect(dychaniBezi(undefined, 'zakrok')).toBe(true);
    expect(dychaniBezi(undefined, 'gumicka')).toBe(false);
    expect(dychaniBezi(undefined, null)).toBe(false);
  });
});

describe('strach před a po', () => {
  it('tóny: klid, napětí, velký strach', () => {
    expect([0, 1, 2, 3, 4, 5].map(strachTon)).toEqual(['ok', 'ok', 'warn', 'warn', 'danger', 'danger']);
  });
  it('změna: body a procenta, jen když známe obě hodnoty', () => {
    expect(zmenaStrachu(4, 1)).toEqual({ smer: 'dolu', body: 3, procenta: 75 });
    expect(zmenaStrachu(2, 2)).toEqual({ smer: 'stejne', body: 0, procenta: 0 });
    expect(zmenaStrachu(1, 3)).toEqual({ smer: 'nahoru', body: 2, procenta: -200 });
    expect(zmenaStrachu(0, 0)).toEqual({ smer: 'stejne', body: 0, procenta: null });
    expect(zmenaStrachu(4, null)).toBeNull();
    expect(zmenaStrachu(undefined, 1)).toBeNull();
  });
  it('štítek na kartě', () => {
    expect(stitekStrachu(4, 1)).toBe('Strach 4 → 1');
    expect(stitekStrachu(4, null)).toBe('Strach 4 → …');
    expect(stitekStrachu(null, 2)).toBe('Strach ? → 2');
    expect(stitekStrachu(null, null)).toBeNull();
    expect(stitekStrachu(0, 0)).toBe('Strach 0 → 0');
  });
  it('skloňuje body', () => {
    expect([1, 2, 4, 5].map(bodu)).toEqual(['bod', 'body', 'body', 'bodů']);
  });
});

describe('jazyk', () => {
  it('čeština se neoznačuje', () => {
    expect(kodJazyka('cs')).toBeNull();
    expect(kodJazyka(undefined)).toBeNull();
    expect(kodJazyka('xx')).toBeNull();
    expect(kodJazyka('uk')).toBe('UK');
    expect(kodJazyka('auto')).toBe('AUTO');
  });
});
