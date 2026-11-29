import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deviceToConfig } from '../../shared/protokol.js';
import type { Device } from '../../shared/schema.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import { povolenaCestaRodice } from '../rodic/relay-klient.js';
import { jeCestaDomov, vytvoritDomov } from './index.js';
import { SluzbaDomova, zmenaNaZarizeni } from './sluzba.js';

const slozky: string[] = [];
afterEach(() => { for (const s of slozky.splice(0)) fs.rmSync(s, { recursive: true, force: true }); });

function prostredi(nastaveni: { now?: number } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domov-'));
  slozky.push(dataDir);
  let ted = nastaveni.now ?? Date.parse('2026-11-29T10:00:00Z');
  const zarizeni: Record<string, Device> = {
    b1: { id: 'b1', nazev: 'Bruno', DEFAULT_VOLUME: 50, LED_BRIGHTNESS: 128, jazyk: 'cs', VOICE_ID: 'OAAjJsQDvpg3sVjiLgyl', hlas_vlastni: false } as unknown as Device,
  };
  const upozorneni: Upozorneni[] = [];
  const zmeny: Partial<Device>[] = [];
  const najite: string[] = [];
  const d = {
    dataDir, cost: 4, now: () => ted,
    getDevice: (id: string) => zarizeni[id],
    upravZarizeni: (id: string, z: Partial<Device>) => { zmeny.push(z); zarizeni[id] = { ...zarizeni[id], ...z }; },
    spojeni: () => ({ pripojeno: true, v_rozhovoru: false, posledni_kontakt: null } as never),
    najit: async (id: string) => { najite.push(id); return { ok: true }; },
    upozorneni: () => upozorneni,
    hlasy: () => [{ id: 'VoiceAbcdefghijklmn12', nazev: 'Hlas oddělení Děti' }],
    verejnaUrl: () => 'https://centrum.hugo-ai.cz',
  };
  const modul = vytvoritDomov(d);
  return { modul, sluzba: modul.sluzba, zarizeni, upozorneni, zmeny, najite, posun: (ms: number) => { ted += ms; } };
}

const alert = (id: string, uroven: Upozorneni['uroven'], extra: Partial<Upozorneni> = {}) => ({
  id, zarizeni: 'b1', nazev_zarizeni: 'Bruno', umisteni: '', cas: '2026-11-29T10:05:00Z', uroven, popis: 'Je mu zima',
  citace: 'je mi strašná zima a chci domů', zdroj: 'medvidek', stav: 'nove', eskalovano: false, ponechat: false, ...extra,
} as Upozorneni);

describe('aktivace a PIN', () => {
  it('jednorázový kód + PIN dá token, kód podruhé neplatí', async () => {
    const { sluzba, modul } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'Jana Nováková', dite: 'Tomáš' });
    const a = sluzba.aktivace(u.id);
    expect(a.qr).toEqual({ url: 'https://centrum.hugo-ai.cz', kod: a.kod, typ: 'domov' });
    const r = await modul.http({ metoda: 'POST', cesta: '/api/rodic/aktivovat', ip: '1.1.1.1', telo: { kod: a.kod.toLowerCase(), pin: '123456' } });
    expect(r.status).toBe(200);
    const token = (r.telo as { token: string }).token;
    expect((await modul.http({ metoda: 'GET', cesta: '/api/rodic/ja', ip: '', autorizace: `Bearer ${token}` })).status).toBe(200);
    const znovu = await modul.http({ metoda: 'POST', cesta: '/api/rodic/aktivovat', ip: '1.1.1.1', telo: { kod: a.kod, pin: '123456' } });
    expect(znovu.status).toBe(404);
    expect(sluzba.seznam()[0].pripojen).toBe(true);
    // v souboru jen hashe
    const soubor = fs.readFileSync(path.join((sluzba as unknown as { soubor: string }).soubor), 'utf8');
    expect(soubor).not.toContain(a.kod);
    expect(soubor).not.toContain(token);
    expect(soubor).not.toContain('123456');
  });

  it('kód po 72 h neplatí', async () => {
    const { sluzba, posun } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    const a = sluzba.aktivace(u.id);
    posun(73 * 3_600_000);
    await expect(sluzba.aktivovat(a.kod, '123456', 'ip')).rejects.toMatchObject({ status: 404 });
  });

  it('5 špatných PINů zamkne účet na 15 minut, pak správný PIN projde', async () => {
    const { sluzba, posun } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    await sluzba.aktivovat(sluzba.aktivace(u.id).kod, '123456', 'ip');
    for (let i = 0; i < 4; i++) await expect(sluzba.prihlasit(u.id, '000000')).rejects.toMatchObject({ status: 401 });
    await expect(sluzba.prihlasit(u.id, '000000')).rejects.toMatchObject({ status: 429 });
    await expect(sluzba.prihlasit(u.id, '123456')).rejects.toMatchObject({ status: 429 });
    posun(15 * 60_000 + 1000);
    const ok = await sluzba.prihlasit(u.id, '123456');
    expect(ok.token).toMatch(/^[0-9a-f]{64}$/);
    // nový token nahradí starý (jeden telefon)
    expect(sluzba.jeToken(ok.token)).toBe(true);
  });

  it('PIN musí mít 6 číslic', async () => {
    const { sluzba } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    await expect(sluzba.aktivovat(sluzba.aktivace(u.id).kod, '12ab', 'ip')).rejects.toMatchObject({ status: 400 });
  });
});

describe('směrování upozornění domov × nemocnice', () => {
  it('v nemocnici vidí sestra vše a rodič nic', () => {
    const { sluzba, upozorneni } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    upozorneni.push(alert('a1', 'dulezite'));
    sluzba.soulad();
    expect(sluzba.skrytSestre(upozorneni[0])).toBe(false);
    expect(sluzba.schranka(u.id)).toHaveLength(0);
  });

  it('doma: běžné jen rodiči, naléhavé oběma, bez citace dítěte', () => {
    const { sluzba, upozorneni } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    upozorneni.push(alert('stare', 'dulezite')); // před zápůjčkou → rodiči ne
    sluzba.pujcit('b1', u.id, '2026-12-12');
    upozorneni.push(alert('a1', 'dulezite', { prosba: true, vzkaz: 'Chce deku' }), alert('a2', 'nalehave'));
    sluzba.soulad();
    expect(sluzba.skrytSestre(upozorneni[1])).toBe(true);
    expect(sluzba.skrytSestre(upozorneni[2])).toBe(false);
    const schranka = sluzba.schranka(u.id);
    expect(schranka.map((p) => p.typ)).toEqual(['upozorneni', 'prosba', 'zapujcka']);
    expect(schranka[0].nalehave).toBe(true);
    expect(JSON.stringify(schranka)).not.toContain('strašná zima');
    sluzba.soulad();
    expect(sluzba.schranka(u.id)).toHaveLength(3); // nic dvakrát
  });

  it('ukončení zápůjčky vrátí upozornění sestrám a rodiči vezme medvídka', () => {
    const { sluzba, upozorneni } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    sluzba.pujcit('b1', u.id, '2026-12-12');
    expect(sluzba.medvidek(u.id)?.zapujcka.do).toContain('2026-12-12');
    sluzba.ukoncit('b1');
    upozorneni.push(alert('a3', 'dulezite'));
    expect(sluzba.skrytSestre(upozorneni[0])).toBe(false);
    expect(sluzba.medvidek(u.id)).toBeNull();
    expect(() => sluzba.nastaveni(u.id)).toThrow(/není zapůjčený/);
  });

  it('strach před → po a souhrn jdou rodiči jen doma', () => {
    const { sluzba } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    sluzba.strach('b1', 4, 'pred');
    sluzba.strach('b1', 1, 'po');
    expect(sluzba.schranka(u.id)).toHaveLength(0);
    sluzba.pujcit('b1', u.id, '2026-12-12');
    sluzba.strach('b1', 4, 'pred');
    sluzba.strach('b1', 1, 'po');
    sluzba.souhrn('b1', 'Tomáš si povídal o škole.');
    const [souhrn, strach] = sluzba.schranka(u.id);
    expect(strach.strach).toEqual({ pred: 4, po: 1 });
    expect(souhrn.typ).toBe('souhrn');
  });
});

describe('zápůjčka × vydání v nemocnici', () => {
  it('medvídka vydaného dítěti nejde půjčit domů', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domov-'));
    slozky.push(dataDir);
    const s = new SluzbaDomova({
      dataDir, cost: 4, getDevice: () => ({ id: 'b1' } as never), upravZarizeni: () => {}, spojeni: () => undefined,
      najit: async () => ({ ok: true }), upozorneni: () => [], hlasy: () => [], verejnaUrl: () => '', vydany: () => true,
    });
    const u = s.vytvorit({ jmeno: 'J', dite: 'T' });
    expect(() => s.pujcit('b1', u.id, '2099-01-01')).toThrow(/u dítěte/);
  });
});

describe('nastavení z aplikace → config medvídka', () => {
  it('hlasitost, jas v %, jazyk a hlas se propíšou do zařízení a do config zprávy', async () => {
    const { modul, sluzba, zarizeni } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    const { token } = await sluzba.aktivovat(sluzba.aktivace(u.id).kod, '123456', 'ip');
    sluzba.pujcit('b1', u.id, '2026-12-12');
    const r = await modul.http({
      metoda: 'PUT', cesta: '/api/rodic/medvidek/nastaveni', ip: '', autorizace: `Bearer ${token}`,
      telo: { hlasitost: 70, jas: 100, jazyk: 'en', hlas: 'VoiceAbcdefghijklmn12' },
    });
    expect(r.status).toBe(200);
    expect(r.telo).toMatchObject({ hlasitost: 70, jas: 100, jazyk: 'en', hlas: 'VoiceAbcdefghijklmn12' });
    const config = deviceToConfig({ ...zarizeni.b1, CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '', LLM_MODEL: '', VOICE_SPEED: 1, BARGE_IN: 1, oddeleni: '' } as never);
    expect(config).toMatchObject({ hlasitost: 70, jas: 255, jazyk: 'en', hlas: 'VoiceAbcdefghijklmn12' });
  });

  it('cizí hlas odmítne; mapování bez vedlejších polí', async () => {
    const { modul, sluzba } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    const { token } = await sluzba.aktivovat(sluzba.aktivace(u.id).kod, '123456', 'ip');
    sluzba.pujcit('b1', u.id, '2026-12-12');
    const r = await modul.http({ metoda: 'PUT', cesta: '/api/rodic/medvidek/nastaveni', ip: '', autorizace: `Bearer ${token}`, telo: { hlas: 'NekdoJinyXXXXXXXXXXX' } });
    expect(r.status).toBe(400);
    expect(zmenaNaZarizeni({ jas: 50 })).toEqual({ LED_BRIGHTNESS: 128 });
    expect(zmenaNaZarizeni({ hlas: '' })).toEqual({ hlas_vlastni: false });
  });

  it('Najít medvídka pošle příkaz najit', async () => {
    const { sluzba, najite } = prostredi();
    const u = sluzba.vytvorit({ jmeno: 'J', dite: 'T' });
    sluzba.pujcit('b1', u.id, '2026-12-12');
    expect(await sluzba.najit(u.id)).toEqual({ ok: true, online: true });
    expect(najite).toEqual(['b1']);
  });
});

describe('cesty pro relay', () => {
  it('relay klient pustí prefix /api/rodic/ s GET/POST/PUT a nic jiného', () => {
    expect(povolenaCestaRodice('/api/rodic/medvidek/nastaveni', 'PUT')).toBe(true);
    expect(povolenaCestaRodice('/api/rodic/navsteva', 'GET')).toBe(true);
    expect(povolenaCestaRodice('/api/rodic/x', 'DELETE')).toBe(false);
    expect(povolenaCestaRodice('/api/navstevy', 'GET')).toBe(false);
    expect(povolenaCestaRodice('/api/rodic//x', 'GET')).toBe(false);
    expect(jeCestaDomov('POST', '/api/rodic/medvidek/najit')).toBe(true);
    expect(jeCestaDomov('GET', '/api/rodic/navsteva')).toBe(false);
  });
});

