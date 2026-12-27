import { describe, expect, it } from 'vitest';
import type { DnesKarta, SouhrnDne, Upozorneni } from '@shared/udalosti';
import { casKlic, cestaDoPrepisu, kratkyCas, nadpisDne, odezva, popisDeti, popisDitete, seradKarty, slozMomenty, textMomentu, trvani } from './model';

const upozorneni = (zmena: Partial<Upozorneni>): Upozorneni => ({
  id: 'a1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'Pokoj 1', cas: '10:00', uroven: 'info',
  popis: 'popis', citace: 'Chci maminku.', zdroj: 'medvidek', stav: 'nove', eskalovano: false, ponechat: false, ...zmena,
});

const souhrn = (momenty: SouhrnDne['dulezite_momenty']): SouhrnDne => ({
  zarizeni: 'hugo-01', den: '2026-01-01', vygenerovano: '2026-01-01T10:00:00', model: 'm', souhrn: 's', nalada: 'klidná',
  co_pomohlo: [], temata: [], dulezite_momenty: momenty,
});

describe('slozMomenty', () => {
  it('řadí podle úrovně sestupně a pak podle času', () => {
    const m = slozMomenty(souhrn([
      { cas: '11:00', uroven: 'info', text: 'c', citace: 'c' },
      { cas: '10:30', uroven: 'dulezite', text: 'b', citace: 'b' },
      { cas: '9:15', uroven: 'dulezite', text: 'a', citace: 'a' },
      { cas: '12:00', uroven: 'nalehave', text: 'n', citace: 'n' },
    ]), []);
    expect(m.map((x) => x.text)).toEqual(['n', 'a', 'b', 'c']);
  });

  it('upozornění bez souhrnu se ukážou', () => {
    expect(slozMomenty(null, [upozorneni({ uroven: 'nalehave' })])).toHaveLength(1);
  });

  it('pro upozornění použije krátký text místo odstavce a citace', () => {
    const moment = slozMomenty(null, [upozorneni({
      kratce: 'Chce deku, je mu zima',
      popis: 'Dítěti je zima na nohy a potřebuje deku, což vysvětlovalo dlouze.',
      citace: 'Je mi zima na nohy.',
    })])[0]!;
    expect(textMomentu(moment)).toBe('Chce deku, je mu zima');
  });

  it('u více upozornění stejné repliky použije nejzávažnější krátký text', () => {
    const moment = slozMomenty(null, [
      upozorneni({ id: 'info', uroven: 'info', replika_id: '1-1', kratce: 'Chce pít' }),
      upozorneni({ id: 'urgent', uroven: 'nalehave', replika_id: '1-1', kratce: 'Chce deku, je mu zima' }),
    ])[0]!;
    expect(textMomentu(moment)).toBe('Chce deku, je mu zima');
  });

  it('upozornění, které souhrn vynechal, se doplní', () => {
    const m = slozMomenty(souhrn([{ cas: '09:00', uroven: 'info', text: 'x', citace: 'Mám hlad.', replika_id: '1-1' }]),
      [upozorneni({ uroven: 'nalehave', replika_id: '1-9', citace: 'Bojím se ho.' })]);
    expect(m.map((x) => x.uroven)).toEqual(['nalehave', 'info']);
  });

  it('stejná replika se sloučí a platí vyšší úroveň', () => {
    const m = slozMomenty(souhrn([{ cas: '09:00', uroven: 'info', text: 'x', citace: 'y', replika_id: '1-1' }]),
      [upozorneni({ uroven: 'nalehave', replika_id: '1-1' })]);
    expect(m).toHaveLength(1);
    expect(m[0]!.uroven).toBe('nalehave');
    expect(m[0]!.upozorneni).toHaveLength(1);
  });

  it('souhrn nemůže úroveň upozornění snížit ani zvýšená úroveň souhrnu neklesne', () => {
    const m = slozMomenty(souhrn([{ cas: '09:00', uroven: 'nalehave', text: 'x', citace: 'y', replika_id: '1-1' }]),
      [upozorneni({ uroven: 'info', replika_id: '1-1' })]);
    expect(m[0]!.uroven).toBe('nalehave');
  });

  it('bez replika_id se páruje podle věty a replika se doplní', () => {
    const m = slozMomenty(souhrn([{ cas: '09:00', uroven: 'info', text: 'x', citace: 'chci maminku' }]),
      [upozorneni({ replika_id: '1-4' })]);
    expect(m).toHaveLength(1);
    expect(m[0]!.replika_id).toBe('1-4');
  });

  it('stejná věta v různých replikách zůstane dvakrát', () => {
    const m = slozMomenty(souhrn([{ cas: '09:00', uroven: 'info', text: 'x', citace: 'Chci maminku.', replika_id: '1-1' }]),
      [upozorneni({ replika_id: '1-7' })]);
    expect(m).toHaveLength(2);
  });

  it('prázdné (skryté) citace se nepárují mezi sebou', () => {
    const m = slozMomenty(souhrn([{ cas: '09:00', uroven: 'info', text: 'x', citace: '' }]), [upozorneni({ citace: '' })]);
    expect(m).toHaveLength(2);
  });
});

describe('seradKarty', () => {
  const karta = (zarizeni: string, u: Upozorneni[]): DnesKarta => ({
    zarizeni, nazev: zarizeni, umisteni: '', oddeleni: '', dite: { jmeno: '', vek: '', procedura: '' },
    souhrn: null, generuje_se: false, repliky: 1, upozorneni: u,
  });

  it('nepřevzaté naléhavé je první, převzaté naléhavé před důležitým, klidné poslední', () => {
    const r = seradKarty([
      karta('klid', []),
      karta('dulezite', [upozorneni({ uroven: 'dulezite' })]),
      karta('prevzate', [upozorneni({ uroven: 'nalehave', stav: 'prevzato' })]),
      karta('hori', [upozorneni({ uroven: 'nalehave' })]),
    ]);
    expect(r.map((k) => k.zarizeni)).toEqual(['hori', 'prevzate', 'dulezite', 'klid']);
  });
});

describe('formátování', () => {
  it('trvání', () => {
    expect([trvani(0), trvani(20), trvani(2520), trvani(3600), trvani(7500)]).toEqual(['0 min', 'méně než 1 min', '42 min', '1 h', '2 h 5 min']);
    expect(trvani(3599)).toBe('1 h');
  });
  it('odezva s desetinnou čárkou', () => {
    expect(odezva(2400)).toBe('2,4 s');
    expect(odezva(3000)).toBe('3,0 s');
    expect(odezva(null)).toBe('—');
  });
  it('skloňování dětí', () => {
    expect(popisDeti(1)).toMatch(/^dítě/);
    expect(popisDeti(3)).toMatch(/^děti/);
    expect(popisDeti(0)).toMatch(/^dětí/);
  });
  it('popis dítěte', () => {
    expect(popisDitete({ jmeno: 'A', vek: '6', procedura: 'odber' })).toBe('6 let, odběr krve');
    expect(popisDitete({ jmeno: 'A', vek: '4', procedura: 'ekg' })).toBe('4 roky, EKG');
    expect(popisDitete({ jmeno: 'A', vek: '', procedura: 'uzv' })).toBe('Ultrazvuk');
    expect(popisDitete({ jmeno: 'A', vek: '', procedura: '' })).toBe('Bez vyšetření');
  });
  it('časy a odkaz do přepisu', () => {
    expect(casKlic('8:05')).toBe('08:05:00');
    expect(kratkyCas('2026-01-01T08:05:09')).toBe('08:05');
    expect(cestaDoPrepisu('hugo-01', '12-3')).toEqual({ pathname: '/zarizeni/hugo-01/rozhovory', hash: '#replika-12-3' });
    expect(cestaDoPrepisu('hugo-01').hash).toBe('');
  });
  it('použije hodiny oddělení i pro události s posunem a odmítne neplatný čas', () => {
    expect(casKlic('2026-07-14T22:04:09Z')).toBe('00:04:09');
    expect(kratkyCas('2026-01-01T22:15:00Z')).toBe('23:15');
    expect(casKlic('24:00')).toBe('');
    expect(kratkyCas('08:61')).toBe('—');
    expect(kratkyCas('neplatný údaj')).toBe('—');
    expect(nadpisDne('2026-07-15')).toMatch(/^Středa\s+15\.\s+července\s+2026$/);
    expect(nadpisDne('2026-02-31')).toBe('Neznámé datum');
  });
});
