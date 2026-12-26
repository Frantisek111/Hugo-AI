import { describe, expect, it } from 'vitest';
import type { Device } from '@shared/schema';
import type { SpojeniZarizeni } from '@shared/udalosti';
import type { Navsteva } from '@shared/vysetreni';
import { pohledZarizeni, videnoText } from '../../lib/zarizeni';
import {
  ODLOZENO, duvodBezAktualizace, jdeDoMedvidka, odpovidaHledani, odpovidaStavu, omezitHlasitost, vyhodnotit, zpetnyPatch,
} from './model';

const zarizeni = (zmeny: Partial<Device> = {}) =>
  ({
    id: 'hugo-01', nazev: 'Medvídek Bruno', umisteni: 'Odběrová místnost 1', oddeleni: 'Odběry', firmware_verze: '', mac: '02:48:55:47:4F:01',
    baterie: null, CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: 'odber', DEFAULT_VOLUME: 75, MIC_GAIN_DB: 36, pamet: [],
    ...zmeny,
  }) as Device;

const spojeni = (zmeny: Partial<SpojeniZarizeni> = {}): SpojeniZarizeni => ({
  pripojeno: true, posledni_kontakt: '2026-11-27T10:00:00Z', stav: 'klid', v_rozhovoru: false, hlasitost: 60, jas: null,
  ram_kb: null, uptime_s: null, rssi: null, fw: '1.0', ip: null, ota: null, ota_revize: 'bf6a7cd3-b94b-41fd-bdc3-13f1be2a1531', ...zmeny,
});

const pohled = (s?: Partial<SpojeniZarizeni> | null, d: Partial<Device> = {}) =>
  pohledZarizeni(zarizeni(d), { spojeni: s === null ? {} : { 'hugo-01': spojeni(s) } });

describe('obsazenost medvídka', () => {
  it('neoznačí jako volnou návštěvu bez jména ani medvídka se zbylými údaji', () => {
    expect(pohled().vydan).toBe(false);
    expect(pohled({}, { pas: true }).vydan).toBe(true);
    expect(pohled({}, { pamet: ['Dřívější vzpomínka'] }).vydan).toBe(true);
    const navstevy = { 'hugo-01': { id: 'navsteva', zarizeni: 'hugo-01' } as Navsteva };
    expect(pohledZarizeni(zarizeni(), { navstevy }).vydan).toBe(true);
  });
});

describe('vyhodnotit', () => {
  it('odložená akce platí i bez potvrzení medvídka', () => {
    expect(vyhodnotit({ ok: false, zprava: 'Medvídek je offline.', odlozeno: true }, 'x')).toEqual({ hotovo: true, tone: 'info', text: ODLOZENO });
  });
  it('odmítnutí ukáže českou zprávu serveru', () => {
    expect(vyhodnotit({ ok: false, zprava: 'Medvídek neodpověděl.' }, 'x')).toEqual({ hotovo: false, tone: 'danger', text: 'Medvídek neodpověděl.' });
    expect(vyhodnotit({ ok: false, zprava: '' }, 'x').text).toBe('Medvídek příkaz nepotvrdil.');
  });
  it('úspěch ukáže text akce', () => {
    expect(vyhodnotit({ ok: true, zprava: '' }, 'Medvídek bliká a pípá.')).toEqual({ hotovo: true, tone: 'ok', text: 'Medvídek bliká a pípá.' });
  });
});

describe('filtry', () => {
  it('rozliší rozhovor, offline a neznámý stav', () => {
    expect(odpovidaStavu(pohled({ v_rozhovoru: true }), 'v_rozhovoru')).toBe(true);
    expect(pohled({ v_rozhovoru: true }).stavText).toBe('V rozhovoru');
    expect(odpovidaStavu(pohled({ pripojeno: false }), 'offline')).toBe(true);
    expect(odpovidaStavu(pohled(null), 'offline')).toBe(true);
    expect(odpovidaStavu(pohled({ stav: 'chyba' }), 'chyba')).toBe(true);
    expect(odpovidaStavu(pohled(), 'v_rozhovoru')).toBe(false);
    expect(odpovidaStavu(pohled(), '')).toBe(true);
  });
  it('spárovaný medvídek, který se neozval, je offline; bez MAC je nespárovaný', () => {
    expect(pohled(null, { mac: '24:58:7C:AB:12:34' })).toMatchObject({ stav: 'offline', stavText: 'Offline', videnoNaposled: null });
    expect(pohled(null, { mac: '' })).toMatchObject({ stav: 'neznamy', stavText: 'Nespárovaný' });
  });
  it('volný je jen připojený medvídek bez dítěte', () => {
    expect(odpovidaStavu(pohled(), 'volny')).toBe(true);
    expect(odpovidaStavu(pohled(), 'volny', false)).toBe(false);
    expect(odpovidaStavu(pohled(), '', false)).toBe(true);
    expect(odpovidaStavu(pohled({ stav: null }), 'volny')).toBe(false);
    expect(odpovidaStavu(pohled({ v_rozhovoru: true }), 'volny')).toBe(false);
    expect(odpovidaStavu(pohled({ stav: 'mluví' }), 'volny')).toBe(false);
    expect(odpovidaStavu(pohled({ stav: 'mluví' }), 'v_rozhovoru')).toBe(true);
    expect(odpovidaStavu(pohled({}, { CHILD_NAME: 'Anička' }), 'volny')).toBe(false);
    expect(odpovidaStavu(pohled({ pripojeno: false }), 'volny')).toBe(false);
  });
  it('hledá bez diakritiky a vyžaduje všechna slova', () => {
    const p = pohled({}, { CHILD_NAME: 'Anička', CHILD_AGE: '6' });
    expect(odpovidaHledani(p, 'anicka odber')).toBe(true);
    expect(odpovidaHledani(p, 'bruno mistnost')).toBe(true);
    expect(odpovidaHledani(p, 'anicka ekg')).toBe(false);
  });
  it('u volného medvídka nehledá ve vyšetření, které v řádku není vidět', () => {
    expect(odpovidaHledani(pohled(), 'krve')).toBe(false);
  });
});

describe('akce', () => {
  it('firmware nejde aktualizovat offline ani v rozhovoru', () => {
    expect(duvodBezAktualizace(pohled({ pripojeno: false }))).toBe('Medvídek je offline');
    expect(duvodBezAktualizace(pohled(null))).toBe('Medvídek je offline');
    expect(duvodBezAktualizace(pohled({ v_rozhovoru: true }))).toBe('Medvídek je v rozhovoru');
    expect(duvodBezAktualizace(pohled())).toBeNull();
    expect(duvodBezAktualizace(pohled({ stav: 'chyba' }))).toBe('Chyba medvídka');
    expect(duvodBezAktualizace(pohled({ nepotvrzeno: 'ota' }))).toMatch(/nové připojení/);
  });
  it('hlasitost zůstává v mezích', () => {
    expect(omezitHlasitost(105)).toBe(100);
    expect(omezitHlasitost(-5)).toBe(0);
  });
});

describe('vrácení úprav', () => {
  it('vrátí jen uložené hodnoty změněných polí', () => {
    const d = zarizeni({ CHILD_NAME: 'Anička' });
    const rozpracovane: Record<string, unknown> = { CHILD_NAME: 'Ema' };
    const zpet = zpetnyPatch(d, (k) => (k in rozpracovane ? rozpracovane[k] : d[k]));
    expect(zpet).toEqual({ CHILD_NAME: 'Anička' });
    expect(jdeDoMedvidka(zpet)).toBe(true);
  });
  it('ladění mikrofonu se do běžícího medvídka neposílá', () => {
    expect(jdeDoMedvidka({ MIC_GAIN_DB: 30 })).toBe(false);
  });
});

describe('naposledy viděno', () => {
  const t = Date.parse('2026-11-27T10:00:00Z');
  it('je krátké a neznámé je pomlčka', () => {
    expect(videnoText(pohled(null), t)).toBe('—');
    expect(videnoText(pohled(), t + 20_000)).toBe('právě teď');
    expect(videnoText(pohled(), t - 5_000)).toBe('právě teď');
    expect(videnoText(pohled({ pripojeno: false }), t + 12 * 60_000)).toBe('před 12 min');
  });
});
