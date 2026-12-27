import { describe, expect, it } from 'vitest';
import {
  TEXT_CEKAM, TEXT_ODESILAM, TEXT_ODESLANO, TEXT_OFFLINE, TEXT_ULOZENO, duvodBezZkousky, jasDoMedvidka, jasProPosuvnik, signalText, stavZmeny,
} from './NastaveniMedvidka.model';

const online = { pripojeno: true, hlasitost: 60, jas: 128, jazyk: 'cs' };

describe('stavZmeny: co napsat pod ovládací prvek', () => {
  it('nic neodesláno = nic', () => {
    expect(stavZmeny('hlasitost', null, online)).toBeNull();
  });

  it('offline medvídek: použije se po připojení', () => {
    expect(TEXT_OFFLINE).toBe('Medvídek není připojený. Změna se projeví po připojení.');
    for (const spojeni of [null, { ...online, pripojeno: false }]) {
      expect(stavZmeny('hlasitost', { hodnota: 70, put: 'ok' }, spojeni)).toEqual({ text: TEXT_OFFLINE, tone: 'muted' });
      expect(stavZmeny('preruseni', { hodnota: 1, put: 'probiha' }, spojeni)?.text).toBe(TEXT_ODESILAM);
    }
  });

  it('hlášená hodnota se shoduje s odeslanou: Uloženo ✓', () => {
    expect(stavZmeny('hlasitost', { hodnota: 60, put: 'ok' }, online)).toEqual({ text: TEXT_ULOZENO, tone: 'ok' });
    expect(stavZmeny('jas', { hodnota: 128, put: 'ok' }, online)?.text).toBe(TEXT_ULOZENO);
    expect(stavZmeny('jazyk', { hodnota: 'cs', put: 'ok' }, online)?.text).toBe(TEXT_ULOZENO);
  });

  it('rozliší jinou hodnotu hlášenou medvídkem od probíhajícího zápisu', () => {
    expect(stavZmeny('hlasitost', { hodnota: 80, put: 'ok' }, online)).toEqual({ text: TEXT_CEKAM, tone: 'muted' });
    expect(stavZmeny('jazyk', { hodnota: 'en', put: 'ok' }, online)?.text).toBe(TEXT_CEKAM);
    expect(stavZmeny('hlasitost', { hodnota: 60, put: 'probiha' }, online)?.text).toBe(TEXT_ODESILAM);
  });

  it('u nehlášeného klíče nebo staršího firmwaru potvrdí jen uložení v Centru', () => {
    expect(stavZmeny('preruseni', { hodnota: 0, put: 'ok' }, online)).toEqual({ text: TEXT_ODESLANO, tone: 'muted' });
    expect(stavZmeny('rychlost', { hodnota: 0.9, put: 'ok' }, online)?.text).toBe(TEXT_ODESLANO);
    expect(stavZmeny('hlas', { hodnota: 'abc', put: 'ok' }, online)?.text).toBe(TEXT_ODESLANO);
    expect(stavZmeny('jas', { hodnota: 128, put: 'ok' }, { ...online, jas: null })?.text).toBe(TEXT_ODESLANO);
    expect(stavZmeny('preruseni', { hodnota: 0, put: 'probiha' }, online)?.text).toBe(TEXT_ODESILAM);
  });

  it('chyba PUT: text chyby, i u offline medvídka', () => {
    const chyba = { hodnota: 70, put: 'chyba' as const, chyba: 'K této akci nemáte oprávnění.' };
    expect(stavZmeny('hlasitost', chyba, online)).toEqual({ text: 'K této akci nemáte oprávnění.', tone: 'danger' });
    expect(stavZmeny('hlasitost', chyba, null)?.tone).toBe('danger');
    expect(stavZmeny('jazyk', { hodnota: 'en', put: 'chyba' }, online)?.text).toBe('Změnu se nepodařilo uložit.');
  });
});

describe('signalText: síla Wi-Fi slovem', () => {
  it('hranice -60 / -70 / -80 dBm', () => {
    expect(signalText(-45)).toBe('silný, -45 dBm');
    expect(signalText(-60)).toBe('silný, -60 dBm');
    expect(signalText(-61)).toBe('dobrý, -61 dBm');
    expect(signalText(-70)).toBe('dobrý, -70 dBm');
    expect(signalText(-75)).toBe('slabý, -75 dBm');
    expect(signalText(-80)).toBe('slabý, -80 dBm');
    expect(signalText(-81)).toBe('velmi slabý, -81 dBm');
  });

  it('neznámá síla je pomlčka', () => {
    expect(signalText(null)).toBe('—');
    expect(signalText(undefined)).toBe('—');
  });
});

describe('jas: posuvník v %, medvídek 0–255', () => {
  it('procenta do medvídka', () => {
    expect([0, 50, 100].map(jasDoMedvidka)).toEqual([0, 128, 255]);
  });

  it('jas z medvídka na posuvník', () => {
    expect(jasProPosuvnik(70)).toBe(27);
    expect(jasProPosuvnik(255)).toBe(100);
  });
});

describe('duvodBezZkousky', () => {
  it('offline a rozhovor zkoušku zakážou', () => {
    expect(duvodBezZkousky(null)).toBe('Medvídek není připojený.');
    expect(duvodBezZkousky({ pripojeno: false, v_rozhovoru: false })).toBe('Medvídek není připojený.');
    expect(duvodBezZkousky({ pripojeno: true, v_rozhovoru: true })).toMatch(/v rozhovoru/);
    expect(duvodBezZkousky({ pripojeno: true, v_rozhovoru: false })).toBeNull();
  });
});
