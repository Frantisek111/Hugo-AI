import { describe, expect, it } from 'vitest';
import { FIELDS } from '@shared/fields';
import { FirmwareConfig, LED_POPIS, type Device } from '@shared/schema';
import type { SpojeniZarizeni } from '@shared/udalosti';
import type { Navsteva } from '@shared/vysetreni';
import { pohledZarizeni, stavVeVete, videnoText } from '../../lib/zarizeni';
import {
  FILTRY_STAVU, ODLOZENO, duvodBezAktualizace, jdeDoMedvidka, odpovidaHledani, odpovidaStavu, omezitHlasitost, vyhodnotit,
} from './model';
import { upravaZarizeni, zpetnaUprava } from '../../lib/upravaZarizeni';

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
    const zprava = 'Před předáním počkejte na potvrzení medvídka.';
    expect(vyhodnotit({ ok: true, zprava, odlozeno: true }, 'x')).toEqual({ hotovo: true, tone: 'info', text: zprava });
    expect(vyhodnotit({ ok: true, zprava: '', odlozeno: true }, 'x').text).toBe(ODLOZENO);
    expect(vyhodnotit({ ok: false, zprava, odlozeno: true }, 'x').hotovo).toBe(false);
  });
  it('odmítnutí ukáže českou zprávu serveru', () => {
    expect(vyhodnotit({ ok: false, zprava: 'Medvídek neodpověděl.' }, 'x')).toEqual({ hotovo: false, tone: 'danger', text: 'Medvídek neodpověděl.' });
    expect(vyhodnotit({ ok: false, zprava: '' }, 'x').text).toBe('Medvídek příkaz nepotvrdil.');
  });
  it('úspěch ukáže text akce', () => {
    expect(vyhodnotit({ ok: true, zprava: '' }, 'Medvídek bliká a pípá.')).toEqual({ hotovo: true, tone: 'ok', text: 'Medvídek bliká a pípá.' });
  });
});

describe('popisky a ověření údajů medvídka', () => {
  it('zachová hodnoty stavů a přeloží popisky podle významu filtru', () => {
    const moznosti = FIELDS.find((pole) => pole.klic === 'stav')?.moznosti;
    expect(moznosti).toContainEqual({ hodnota: 'online', stitek: 'Připojený' });
    expect(moznosti).toContainEqual({ hodnota: 'offline', stitek: 'Odpojený' });
    expect(LED_POPIS.offline).toBe('Odpojený');
    expect(FILTRY_STAVU).toContainEqual({ value: 'online', label: 'Připojený' });
    expect(FILTRY_STAVU).toContainEqual({ value: 'offline', label: 'Bez připojení' });
    expect(odpovidaStavu(pohled(null, { mac: '' }), 'offline')).toBe(true);
  });

  it('povolí prázdný věk a celé roky od 0 do 18', () => {
    const vek = FirmwareConfig.shape.CHILD_AGE;
    for (const v of ['', '0', '18']) expect(vek.safeParse(v).success).toBe(true);
    for (const v of ['-1', '1.5', '19']) {
      expect(() => vek.parse(v)).toThrow('Věk zadejte celým číslem od 0 do 18 nebo nechte pole prázdné.');
    }
  });
});

describe('filtry', () => {
  it('připojení bez klidu ani čekající příkaz nestačí k vydání', () => {
    expect(pohled()).toMatchObject({ stav: 'online', stavText: 'Připojený' });
    for (const [stav, stavText] of [
      [null, 'Čekám na stav medvídka'], ['start', 'Spouští se'], ['wifi', 'Připojuje se k Wi-Fi'], ['mluví', 'Připojený, mluví'],
    ] as const) {
      const p = pohled({ stav });
      expect(p).toMatchObject({ stav: 'online', stavText });
      expect(odpovidaStavu(p, 'volny')).toBe(false);
    }
    const ceka = pohled({ nepotvrzeno: 'vydat' });
    expect(ceka.stavText).toBe('Čeká na potvrzení vydání');
    expect(odpovidaStavu(ceka, 'volny')).toBe(false);
  });

  it('poslední připojení ukáže jen se známým časem a bez čekajícího příkazu', () => {
    const ted = Date.parse('2026-11-27T10:00:15Z');
    expect(stavVeVete(pohled(null), ted)).toBe('Odpojený');
    expect(stavVeVete(pohled({ pripojeno: false }), ted)).toBe('Odpojený, naposledy připojen právě teď');
    expect(stavVeVete(pohled({ pripojeno: false, nepotvrzeno: 'vratit' }), ted)).toBe('Čeká na potvrzení smazání');
  });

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
    expect(pohled(null, { mac: '24:58:7C:AB:12:34' })).toMatchObject({ stav: 'offline', stavText: 'Odpojený', videnoNaposled: null });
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
    expect(duvodBezAktualizace(pohled({ pripojeno: false }))).toBe('Medvídek je odpojený');
    expect(duvodBezAktualizace(pohled(null))).toBe('Medvídek je odpojený');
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
    const d = zarizeni({ CHILD_NAME: 'Anička', pamet: ['Jen u návštěvy.'] });
    const uprava = upravaZarizeni(d, { DEFAULT_VOLUME: 60, MIC_GAIN_DB: 36 }, 'navsteva');
    expect(uprava.pred_zmenou.hodnoty).toEqual({ DEFAULT_VOLUME: 75, MIC_GAIN_DB: 36 });
    const zpet = zpetnaUprava({ ...d, DEFAULT_VOLUME: 60, umisteni: 'Nová ordinace' }, uprava);
    expect(zpet).toEqual({
      DEFAULT_VOLUME: 75, navsteva: 'navsteva',
      pred_zmenou: { mac: d.mac, oddeleni: d.oddeleni, hodnoty: { DEFAULT_VOLUME: 60 } },
    });
    expect(jdeDoMedvidka(zpet)).toBe(true);
  });
  it('při vrácení oddělení očekává právě uložené oddělení', () => {
    const d = zarizeni();
    const uprava = upravaZarizeni(d, { oddeleni: 'EKG' }, null);
    const zpet = zpetnaUprava({ ...d, oddeleni: 'EKG' }, uprava);
    expect(zpet).toEqual({
      oddeleni: d.oddeleni, navsteva: null,
      pred_zmenou: { mac: d.mac, oddeleni: 'EKG', hodnoty: { oddeleni: 'EKG' } },
    });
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
