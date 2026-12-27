import { describe, expect, it, vi } from 'vitest';
import {
  datumOddeleni, datumText, isoDatum, moznostiTerminu, okamzikNavstevy, popisTerminu, posunDne, tydnyMesice, vyberData,
} from './termin';

describe('Český kalendář', () => {
  const ted = Date.parse('2026-03-28T23:30:00Z');
  const den = (datum: string) => vyberData(datum, undefined, undefined, ted).vybrany!;

  it.each([
    [' 3. 4. 2026 ', '2026-04-03'], ['29022028', '2028-02-29'], ['1.1.0099', '0099-01-01'],
    ['25.\u00a010.\u00a02026', '2026-10-25'], ['31129999', '9999-12-31'],
  ])('zachová %s po výběru i opětovném načtení', (text, iso) => {
    expect(isoDatum(text)).toBe(iso);
    expect(isoDatum(datumText(den(text), true))).toBe(iso);
  });

  it('nepřijme část data ani přebytečnou číslici a odliší chybný formát od neplatného dne', () => {
    for (const text of ['', ' ', '1. 2.', '1. 2. 26', '1.2.20266', '0101202', '010120260', '2026-01-01', '29022100', '31042026', '01010000']) {
      expect(isoDatum(text)).toBeNull();
    }
    expect(moznostiTerminu('1.2.', '930')).toMatchObject({ pole: 'datum', zprava: expect.stringContaining('čtyřmístný rok') });
    expect(moznostiTerminu('31.4.2026', '930')).toMatchObject({ pole: 'datum', zprava: expect.stringContaining('neexistuje') });
  });

  it('otevře výběr na platném dni, jinak na dodaném nebo pražském dnešku', () => {
    expect(vyberData('29022028', '2026-03-28', undefined, ted).zacatek).toEqual(den('29022028'));
    expect(vyberData('29. 2.', '2026-03-28', undefined, ted).zacatek).toEqual(den('28032026'));
    expect(vyberData('', '2026-02-29', '2026-04-31', ted).zacatek).toEqual(den('29032026'));
    expect(vyberData('', undefined, undefined, NaN).zacatek).toBeNull();
  });

  it('nepřekročí minimum při otevření, posunu po dnech ani návratu na začátek týdne', () => {
    const { zacatek, minimum } = vyberData('01012026', '2026-03-28', '2026-04-01', ted);
    expect(zacatek).toEqual(den('01042026'));
    for (const klavesa of ['ArrowLeft', 'ArrowUp', 'Home', 'PageUp']) {
      expect(posunDne(zacatek!, klavesa, false, minimum)).toEqual(zacatek);
    }
    expect(posunDne(den('03042026'), 'Home', false, minimum)).toEqual(zacatek);
  });

  it('řadí týdny od pondělí a nechává prázdné místo mimo měsíc', () => {
    const unor = tydnyMesice(den('29022028'));
    expect(unor).toHaveLength(5);
    expect(unor[0][0]).toBeNull();
    expect(unor[0][1]).toEqual(den('01022028'));
    expect(unor[4][1]).toEqual(den('29022028'));
    expect(unor[4][2]).toBeNull();
    expect(tydnyMesice(den('01022021'))).toHaveLength(4);
    expect(tydnyMesice(den('31032026'))).toHaveLength(6);
  });

  it.each([
    ['28022028', 'ArrowRight', '29022028'], ['01012027', 'ArrowLeft', '31122026'],
    ['29032026', 'ArrowDown', '05042026'], ['25102026', 'ArrowUp', '18102026'],
    ['25102026', 'Home', '19102026'], ['19102026', 'End', '25102026'],
    ['31012028', 'PageDown', '29022028'], ['31032026', 'PageUp', '28022026'],
    ['01010001', 'ArrowLeft', '01010001'], ['31129999', 'PageDown', '31129999'],
  ])('%s a %s přesunou jen fokus na %s', (od, klavesa, doDne) => {
    const puvodni = den(od);
    expect(posunDne(puvodni, klavesa, false, null)).toEqual(den(doDne));
    expect(puvodni).toEqual(den(od));
  });

  it('Shift mění rok a potvrzení, Tab i Escape nechává tlačítku a dialogu', () => {
    const datum = den('29022028');
    expect(posunDne(datum, 'PageDown', true, null)).toEqual(den('28022029'));
    expect(posunDne(datum, 'PageUp', true, null)).toEqual(den('28022027'));
    for (const klavesa of ['Enter', ' ', 'Escape', 'Tab']) {
      expect(posunDne(datum, klavesa, false, null)).toBeNull();
    }
  });
});

describe('Termín na hodinách českého oddělení', () => {
  it('ponechá obě pole prázdná, ale při zadání jednoho označí druhé', () => {
    expect(moznostiTerminu('  ', '\t')).toEqual({ typ: 'bez' });
    expect(moznostiTerminu(' ', '930')).toMatchObject({ typ: 'chyba', pole: 'datum' });
    expect(moznostiTerminu('2. 4. 2026', ' ')).toMatchObject({ typ: 'chyba', pole: 'cas' });
  });

  it.each([
    [' 3. 4. 2026 ', ' 9:05 ', '2026-04-03T07:05:00.000Z'],
    ['3.4.2026', '905', '2026-04-03T07:05:00.000Z'],
    ['03042026', '0905', '2026-04-03T07:05:00.000Z'],
    ['29.\u00a02.\u00a02028', '0:00', '2028-02-28T23:00:00.000Z'],
    ['01012027', '000', '2026-12-31T23:00:00.000Z'],
    ['29.3.2026', '0159', '2026-03-29T00:59:00.000Z'],
    ['29032026', '03:00', '2026-03-29T01:00:00.000Z'],
    ['25.10.2026', '03:00', '2026-10-25T02:00:00.000Z'],
  ])('převede %s %s na jednoznačný okamžik', (datum, cas, iso) => {
    expect(moznostiTerminu(datum, cas)).toEqual({ typ: 'jeden', iso });
  });

  it.each(['31.4.2026', '29.2.2026', '29022100', '00.1.2026', '01002026', '1.1.0000', '1.1.26', '010126', '1.1.', '2026-03-03'])(
    'nepřesune chybné datum %s do jiného dne nebo století', (datum) => {
      expect(moznostiTerminu(datum, '12:00')).toMatchObject({ typ: 'chyba', pole: 'datum' });
    },
  );

  it.each(['24:00', '12:60', '9:5', '2500', '12', '1:234', '09:30:00', '9.30', '-100'])('odmítne čas %s', (cas) => {
    expect(moznostiTerminu('1. 1. 2026', cas)).toMatchObject({ typ: 'chyba', pole: 'cas' });
  });

  it.each(['2:00', '230', '0259'])('neposune neexistující jarní čas %s o hodinu', (cas) => {
    expect(moznostiTerminu('29032026', cas)).toEqual({
      typ: 'chyba', pole: 'cas', zprava: expect.stringContaining('letní čas neexistuje'),
    });
  });

  it('na podzim vrátí obě možnosti bez předvolby', () => {
    expect(moznostiTerminu('25. 10. 2026', '02:30')).toEqual({
      typ: 'dva', prvni: '2026-10-25T00:30:00.000Z', druhy: '2026-10-25T01:30:00.000Z',
    });
  });

  it.each([
    ['2026-03-28T23:30:00Z', '29. 3. 2026', '30. 3. 2026'],
    ['2026-03-29T21:59:59Z', '29. 3. 2026', '30. 3. 2026'],
    ['2026-03-29T22:00:00Z', '30. 3. 2026', '31. 3. 2026'],
    ['2026-10-24T22:30:00Z', '25. 10. 2026', '26. 10. 2026'],
    ['2026-12-31T23:30:00Z', '1. 1. 2027', '2. 1. 2027'],
  ])('nabídne Dnes a Zítra podle Prahy pro %s', (iso, dnes, zitra) => {
    expect(datumOddeleni(Date.parse(iso))).toBe(dnes);
    expect(datumOddeleni(Date.parse(iso), 1)).toBe(zitra);
  });

  it('přijímá uložené okamžiky s posunem, ne neplatný den nebo čas bez pásma', () => {
    expect(okamzikNavstevy('2026-10-24T20:30:00-04:00')).toBe(Date.parse('2026-10-25T00:30:00Z'));
    for (const iso of ['2026-02-30T09:00:00Z', '2026-03-29T24:00:00Z', '2026-10-25T02:30:00', '2026-03-29']) {
      expect(okamzikNavstevy(iso)).toBeNull();
    }
    expect(datumOddeleni(NaN)).toBe('');
  });

  it('při nedostupnosti pražského pásma nepoužije čas přístroje', () => {
    const format = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(() => { throw new RangeError(); });
    try {
      expect(moznostiTerminu('1.1.2026', '930')).toMatchObject({ typ: 'chyba', pole: 'cas' });
      expect(datumOddeleni(0)).toBe('');
      expect(popisTerminu('2026-01-01T08:30:00Z', 0)).toBeNull();
    } finally {
      format.mockRestore();
    }
  });
});
