import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BearZprava, deviceToConfig } from '../../shared/protokol.js';
import type { DomovUdalost, PrihlaseniDomov } from '../../shared/domov.js';
import { cilPredani } from '../../shared/predani.js';
import { testovaciFaze2, testovaciZarizeni } from '../events/testovaci-jadro.js';
import { StorageError } from '../storage/index.js';
import { COOKIE } from '../ucty/pristup.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { vytvoritDomov } from './index.js';
import { chranitZarizeni } from './pristup.js';
import type { ZavislostiDomova } from './sluzba.js';
import { vlozit } from './zpravy.js';

const uklid: (() => unknown)[] = [];
afterEach(async () => { for (const f of uklid.splice(0).reverse()) await f(); });

const domov = { jmeno: 'Jana Nová', dite: 'Tonda', oddeleni: 'Odběry' };
const hlas = 'OAAjJsQDvpg3sVjiLgyl';
const medved = 'hugo-01';
const cil = cilPredani(testovaciZarizeni(medved, { mac: '02:00:00:00:00:01' }));
const jinaMac = '02:00:00:00:00:02';
const pin = '012345';

function pripravit() {
  const t = testovaciFaze2();
  uklid.push(() => rmSync(t.dir, { recursive: true, force: true }));
  t.jadro.upravZarizeni(medved, { CHILD_NAME: '', CHILD_AGE: '' });
  t.jadro.upravZarizeni('hugo-02', { CHILD_NAME: '', CHILD_AGE: '', oddeleni: 'EKG' });
  const pripojeni = { online: true, mluvi: false, vydan: false, nepotvrzeno: undefined as 'vratit' | undefined, stav: 'klid' as string | null };
  const registr = { mac: cil.mac, chybaSouboru: false };
  const nalehave = vi.fn();
  const vycistit = vi.fn(async (_id: string) => true);
  const najit = vi.fn(async (_id: string) => ({ ok: true }));
  const d: ZavislostiDomova = {
    dataDir: t.dir, cost: 4, now: () => t.hodiny.ted, getDevice: t.jadro.getDevice,
    zarizeniProPredani: (id) => {
      if (registr.chybaSouboru) throw new StorageError(409, 'Před předáním opravte chyby v nastavení Centra.');
      const zarizeni = t.jadro.getDevice(id);
      return zarizeni && { ...zarizeni, mac: registr.mac };
    },
    spojeni: () => ({ pripojeno: pripojeni.online, v_rozhovoru: pripojeni.mluvi, nepotvrzeno: pripojeni.nepotvrzeno, stav: pripojeni.stav } as ReturnType<ZavislostiDomova['spojeni']>),
    hlasy: () => [{ id: hlas, nazev: 'Denisa' }], oddeleni: () => ['Odběry', 'EKG'], vydany: () => pripojeni.vydan,
    zmena: t.jadro.notifyChange, nalehave, vycistit, najit, verejnaUrl: () => 'https://rodice.example',
  };
  const modul = vytvoritDomov(d);
  uklid.push(() => modul.sluzba.zastavit());
  const { sluzba } = modul;
  const { ucty } = sluzba;
  const rodic = ucty.vytvorit(domov);
  const aktivace = ucty.aktivace(rodic.id);
  const aktivovat = () => ucty.aktivovat(aktivace.kod, pin, 'ip');
  const volat = (metoda: string, cesta: string, token?: string, telo?: unknown) => modul.http({
    metoda, cesta: '/api/rodic/' + cesta, autorizace: token ? 'Bearer ' + token : undefined, ip: 'rodic', telo,
  });
  const pujcit = async () => {
    const { token } = await aktivovat();
    const z = await sluzba.pujcit(medved, rodic.id, '2026-11-29');
    return { token, z };
  };
  const soubor = path.join(t.dir, 'domov.json');
  return { ...t, pripojeni, registr, d, soubor, ucty, rodic, aktivace, aktivovat, sluzba, pujcit, modul, volat, vycistit, nalehave, najit };
}

describe('aktivace telefonu rodiče', () => {
  it('bez adresy pro rodiče nepřepíše registraci telefonu nefunkčním kódem', async () => {
    const { aktivovat, rodic, ucty, d } = pripravit();
    const { token } = await aktivovat();
    d.verejnaUrl = () => '';
    expect(() => ucty.aktivace(rodic.id)).toThrow('správce');
    expect(ucty.overit(token)).toBe(rodic.id);
  });

  it('kód je jednorázový a odemčení vyžaduje současně správný telefon a PIN', async () => {
    const { volat, aktivace, rodic, soubor, ucty } = pripravit();
    expect(aktivace.qr).toEqual({ typ: 'domov', kod: aktivace.kod, url: 'https://rodice.example' });
    const data = { kod: aktivace.kod.toLowerCase(), pin };
    const r = await volat('POST', 'aktivovat', undefined, data);
    expect(r.status).toBe(200);
    const { token, ucet } = r.telo as PrihlaseniDomov;
    expect(ucet).toEqual({ id: rodic.id, jmeno: domov.jmeno, dite: domov.dite });
    expect((await volat('POST', 'aktivovat', undefined, data)).status).toBe(404);
    const telo = { ucet: ucet.id, pin };
    expect((await volat('POST', 'prihlasit', undefined, telo)).status).toBe(401);
    expect((await volat('POST', 'prihlasit', token, { ...telo, ucet: 'jiny' })).status).toBe(401);
    expect(await volat('POST', 'prihlasit', token, telo)).toEqual(r);
    expect(ucty.seznam()[0].pripojen).toBe(true);
    for (const tajne of [token, aktivace.kod, '"' + pin + '"']) expect(readFileSync(soubor, 'utf8')).not.toContain(tajne);
  });

  it('omezí pokusy, po 72 hodinách zruší kód a vyžaduje právě šest číslic', async () => {
    const { ucty, aktivace, hodiny } = pripravit();
    for (let i = 0; i < 5; i++) await expect(ucty.aktivovat('spatne', pin, 'ip')).rejects.toMatchObject({ status: 404 });
    await expect(ucty.aktivovat(aktivace.kod, pin, 'ip')).rejects.toMatchObject({ status: 429 });
    await expect(ucty.aktivovat(aktivace.kod, 'abcdef', 'jiná')).rejects.toMatchObject({ status: 400 });
    hodiny.ted += 72 * 3_600_000;
    await expect(ucty.aktivovat(aktivace.kod, pin, 'ip')).rejects.toMatchObject({ status: 404 });
  });

  it('během ověřování nepustí druhou aktivaci a respektuje zrušení kódu', async () => {
    const { aktivovat, ucty, rodic } = pripravit();
    const prvni = aktivovat();
    await expect(aktivovat()).rejects.toMatchObject({ status: 429 });
    ucty.odhlasit(rodic.id);
    await expect(prvni).rejects.toMatchObject({ status: 404 });
    expect(ucty.seznam()[0]).toMatchObject({ aktivace_do: null, pripojen: false });
  });

  it('po pěti chybách odpojí i živé spojení a zámek trvá 15 minut přes restart', async () => {
    const { aktivovat, ucty, rodic, modul, hodiny, d, sluzba, vycistit } = pripravit();
    const { token } = await aktivovat();
    const konec = vi.fn();
    const ws = modul.wsOtevrit(token, vi.fn(), konec);
    for (let i = 1; i <= 5; i++) {
      await expect(ucty.prihlasit(rodic.id, '000000', token)).rejects.toMatchObject({ status: i < 5 ? 401 : 429 });
    }
    expect(konec).toHaveBeenCalledOnce();
    ws?.zavrit();
    expect(ucty.seznam()[0].zamceno_do).toBe(new Date(hodiny.ted + 15 * 60_000).toISOString());
    await expect(sluzba.pujcit(medved, rodic.id, '2026-11-29')).rejects.toThrow('dočasně zamčený');
    expect(vycistit).not.toHaveBeenCalled();
    const poRestartu = vytvoritDomov(d).sluzba.ucty;
    await expect(poRestartu.prihlasit(rodic.id, pin, token)).rejects.toMatchObject({ status: 429 });
    hodiny.ted += 15 * 60_000;
    expect(ucty.seznam()[0].zamceno_do).toBeUndefined();
    expect((await poRestartu.prihlasit(rodic.id, pin, token)).token).toBe(token);
  });

  it('nový kód ihned zruší předchozí telefon, i když ještě čeká na ověření PINu', async () => {
    const { aktivovat, ucty, rodic, modul } = pripravit();
    const { token } = await aktivovat();
    const konec = vi.fn();
    const ws = modul.wsOtevrit(token, vi.fn(), konec);
    const pokus = ucty.prihlasit(rodic.id, pin, token);
    ucty.aktivace(rodic.id);
    await expect(pokus).rejects.toMatchObject({ status: 401 });
    expect(konec).toHaveBeenCalledOnce();
    expect(modul.wsOtevrit(token, vi.fn(), vi.fn())).toBeNull();
    ws?.zavrit();
  });

  it('při poškození souboru nespustí provoz s prázdným seznamem zápůjček', () => {
    const { d, soubor } = pripravit();
    for (const text of ['', '{"ucty":{}', '{}']) {
      writeFileSync(soubor, text);
      expect(() => vytvoritDomov(d)).toThrow('domov.json');
      expect(readFileSync(soubor, 'utf8')).toBe(text);
    }
  });
});

describe('předání a vrácení medvídka', () => {
  it('nepřepíše údaje dítěte, cizí oddělení, běžící rozhovor, offline ani nepotvrzené předání', async () => {
    const { sluzba, rodic, aktivovat, pripojeni, jadro, vycistit } = pripravit();
    const predat = (id = medved) => sluzba.pujcit(id, rodic.id, '2026-11-29');
    await expect(predat()).rejects.toThrow('aktivovat');
    await aktivovat();
    await expect(predat('hugo-02')).rejects.toThrow('oddělení');
    pripojeni.vydan = true;
    await expect(predat()).rejects.toThrow('dítěte');
    pripojeni.vydan = false;
    jadro.upravZarizeni(medved, { CHILD_NAME: 'Ema' });
    await expect(predat()).rejects.toThrow('dítěte');
    jadro.upravZarizeni(medved, { CHILD_NAME: '' });
    pripojeni.online = false;
    await expect(predat()).rejects.toThrow('připojte');
    pripojeni.online = true;
    pripojeni.mluvi = true;
    await expect(predat()).rejects.toThrow('rozhovor');
    pripojeni.mluvi = false;
    for (const stav of ['start', 'mluví', 'wifi', 'chyba', null]) {
      pripojeni.stav = stav;
      await expect(predat()).rejects.toThrow('připravený');
    }
    pripojeni.stav = 'klid';
    pripojeni.nepotvrzeno = 'vratit';
    await expect(predat()).rejects.toThrow('předchozí příkaz');
    pripojeni.nepotvrzeno = undefined;
    expect(vycistit).not.toHaveBeenCalled();
    vycistit.mockResolvedValueOnce(false);
    await expect(predat()).rejects.toThrow('nepotvrdil');
    expect(sluzba.rezervovano(medved)).toBe(false);
  });

  it.each([{ online: false }, { stav: 'wifi' }, { mluvi: true }])('po potvrzení smazání znovu ověří medvídka před zápisem (%o)', async (zmena) => {
    const { sluzba, rodic, aktivovat, pripojeni, vycistit } = pripravit();
    await aktivovat();
    const zmenitStav = async () => { Object.assign(pripojeni, zmena); return true; };
    vycistit.mockImplementationOnce(zmenitStav);
    await expect(sluzba.pujcit(medved, rodic.id, '2026-11-29')).rejects.toMatchObject({ status: 409 });
    expect(sluzba.zapujcky()).toEqual({});
    expect(sluzba.rezervovano(medved)).toBe(false);
    Object.assign(pripojeni, { online: true, mluvi: false, stav: 'klid' });
    const z = await sluzba.pujcit(medved, rodic.id, '2026-11-29');
    vycistit.mockImplementationOnce(zmenitStav);
    await expect(sluzba.ukoncit(medved, z)).rejects.toMatchObject({ status: 409 });
    expect(sluzba.zapujcky()[medved]?.od).toBe(z.od);
    expect(sluzba.rezervovano(medved)).toBe(true);
  });

  it('v průběhu čekání na zařízení nedovolí dvě předání ani odhlášený telefon', async () => {
    const { sluzba, rodic, aktivovat, ucty } = pripravit();
    await aktivovat();
    const prvni = sluzba.pujcit(medved, rodic.id, '2026-11-29');
    const druhe = sluzba.pujcit(medved, rodic.id, '2026-11-29');
    ucty.odhlasit(rodic.id);
    await expect(prvni).rejects.toMatchObject({ status: 409 });
    await expect(druhe).rejects.toMatchObject({ status: 409 });
    expect(sluzba.zapujcky()).toEqual({});
  });

  it('sdílí stejný den vrácení v Centru, v telefonu a v živém přehledu i po změně času', async () => {
    const { sluzba, modul, volat, aktivovat, rodic } = pripravit();
    const { token } = await aktivovat();
    const den = '2027-03-28';
    const z = await sluzba.pujcit(medved, rodic.id, den);
    const zapujcka = { den, od: z.od, do: z.do };
    expect(sluzba.zapujcky()[medved]).toMatchObject(zapujcka);
    const pohled = await volat('GET', 'medvidek', token);
    expect(pohled.status).toBe(200);
    expect(pohled.telo).toHaveProperty('zapujcka', zapujcka);
    const data: DomovUdalost[] = [];
    const ws = modul.wsOtevrit(token, (u) => data.push(u as DomovUdalost), vi.fn());
    expect(data[0]).toMatchObject({ typ: 'stav', medvidek: { zapujcka } });
    ws?.zavrit();
  });

  it('po obnově zachová sjednaný den a starou zápůjčku bez dne přečte podle Centra', async () => {
    const { d, pujcit, rodic, ucty } = pripravit();
    const { z } = await pujcit();
    const kontrola = () => {
      const obnoveno = vytvoritDomov(d);
      uklid.push(() => obnoveno.sluzba.zastavit());
      expect(obnoveno.sluzba.zapujcky()[medved].den).toBe('2026-11-29');
      expect(obnoveno.sluzba.medvidek(rodic.id)?.zapujcka).toEqual({ od: z.od, do: z.do, den: '2026-11-29' });
    };
    kontrola();
    ucty.zmen((data) => { delete data.zapujcky[medved].den; });
    kontrola();
  });

  it('upravená hlasitost a jas se dostanou do configu i po restartu, do YAML se nezapíšou', async () => {
    const { sluzba, pujcit, d, volat, rodic, najit, vycistit } = pripravit();
    const { token, z } = await pujcit();
    const medvidek = d.getDevice(medved)!;
    for (const hodnota of [{ jas: 101 }, { hlasitost: -1 }, { hlas: 'cizí' }, { jazyk: 'auto' }, { model: 'x' }]) {
      expect((await volat('PUT', 'medvidek/nastaveni', token, { od: z.od, ...hodnota })).status).toBe(400);
    }
    const uprava = { hlasitost: 0, jas: 100, hlas, jazyk: 'sk' };
    expect((await volat('PUT', 'medvidek/nastaveni', token, { od: z.od, ...uprava })).telo).toMatchObject(uprava);
    expect(deviceToConfig(vytvoritDomov(d).sluzba.konfigurace(medvidek))).toMatchObject({ ...uprava, jas: 255, vysetreni: '' });
    expect(medvidek.DEFAULT_VOLUME).toBe(75);
    expect((await volat('POST', 'medvidek/najit', token, { od: z.od })).telo).toEqual({ ok: true, online: true });
    expect(najit).toHaveBeenCalledWith(medved);
    await expect(sluzba.ukoncit(medved, { ...z, od: 'jiná zápůjčka' })).rejects.toThrow('změnila');
    vycistit.mockResolvedValueOnce(false);
    await expect(sluzba.ukoncit(medved, z)).rejects.toThrow('nepotvrdil');
    expect(sluzba.rezervovano(medved)).toBe(true);
    await sluzba.ukoncit(medved, z);
    expect(sluzba.medvidek(rodic.id)).toBeNull();
    expect(sluzba.konfigurace(medvidek)).toBe(medvidek);
    expect((await volat('POST', 'medvidek/najit', token, { od: z.od })).status).toBe(409);
  });

  it('opožděný příkaz neovládá další zápůjčku stejné rodiny', async () => {
    const { sluzba, pujcit, rodic, volat, hodiny, najit } = pripravit();
    const { token, z } = await pujcit();
    await sluzba.ukoncit(medved, z);
    hodiny.ted += 1000;
    const dalsi = await sluzba.pujcit(medved, rodic.id, '2026-11-29');
    expect((await volat('PUT', 'medvidek/nastaveni', token, { hlasitost: 0 })).status).toBe(400);
    expect((await volat('POST', 'medvidek/najit', token, {})).status).toBe(400);
    expect((await volat('PUT', 'medvidek/nastaveni', token, { od: z.od, hlasitost: 0 })).status).toBe(409);
    expect((await volat('POST', 'medvidek/najit', token, { od: z.od })).status).toBe(409);
    expect(najit).not.toHaveBeenCalled();
    expect(sluzba.nastaveni(rodic.id).hlasitost).toBe(75);
    expect((await volat('PUT', 'medvidek/nastaveni', token, { od: dalsi.od, hlasitost: 20 })).status).toBe(200);
    expect(sluzba.nastaveni(rodic.id).hlasitost).toBe(20);
  });

  it('rozliší odpojeného medvídka a nepotvrzený zvuk bez opakování příkazu', async () => {
    const { pujcit, volat, pripojeni, najit } = pripravit();
    const { token, z } = await pujcit();
    const hledat = () => volat('POST', 'medvidek/najit', token, { od: z.od });
    pripojeni.online = false;
    expect(await hledat()).toEqual({ status: 200, telo: { online: false, ok: false } });
    expect(najit).not.toHaveBeenCalled();
    pripojeni.online = true;
    najit.mockResolvedValueOnce({ ok: false });
    expect(await hledat()).toEqual({ status: 200, telo: { online: true, ok: false } });
    expect(najit).toHaveBeenCalledOnce();
  });

  it.each(['odhlášení', 'konec platnosti', 'vrácení', 'nová zápůjčka', 'jiná rodina', 'jiný začátek', 'jiný medvídek'])(
    'nepotvrdí hledání po změně během čekání (%s)', async (zmena) => {
      const { pujcit, volat, rodic, ucty, hodiny, sluzba, najit, jadro } = pripravit();
      const { token, z } = await pujcit();
      let odpovedet!: (vysledek: { ok: boolean }) => void;
      najit.mockImplementationOnce(() => new Promise<{ ok: boolean }>((resolve) => { odpovedet = resolve; }));
      const odpoved = volat('POST', 'medvidek/najit', token, { od: z.od });
      expect(najit).toHaveBeenCalledWith(medved);
      if (zmena === 'odhlášení') ucty.odhlasit(rodic.id);
      if (zmena === 'konec platnosti') hodiny.ted = Date.parse(z.do);
      if (zmena === 'vrácení' || zmena === 'nová zápůjčka') {
        await sluzba.ukoncit(medved, z);
        if (zmena === 'nová zápůjčka') {
          // Shodné ID i od. Vrácení a novou zápůjčku odliší revize účtu.
          const dalsi = await sluzba.pujcit(medved, rodic.id, '2026-11-29');
          expect(dalsi.od).toBe(z.od);
        }
      }
      if (zmena === 'jiná rodina') {
        const druha = ucty.vytvorit({ ...domov, jmeno: 'Eva', dite: 'Ema' });
        ucty.zmen((data) => { data.zapujcky[medved].ucet = druha.id; });
      }
      if (zmena === 'jiný začátek') {
        ucty.zmen((data) => { data.zapujcky[medved].od = new Date(hodiny.ted + 1000).toISOString(); });
      }
      if (zmena === 'jiný medvídek') {
        jadro.upravZarizeni('hugo-02', { oddeleni: domov.oddeleni });
        ucty.zmen((data) => {
          data.zapujcky['hugo-02'] = data.zapujcky[medved];
          delete data.zapujcky[medved];
        });
      }
      odpovedet({ ok: true });
      expect(await odpoved).toEqual({
        status: zmena === 'odhlášení' ? 401 : 409,
        telo: { chyba: expect.stringContaining(zmena === 'odhlášení' ? 'Telefon' : 'Zápůjčka') },
      });
      expect(najit).toHaveBeenCalledOnce();
    },
  );

  it('po termínu už rodič nemá přístup, sestra však musí převzít medvídka zpět', async () => {
    const { sluzba, hodiny, rodic, pujcit, volat, ucty, modul } = pripravit();
    const { token, z } = await pujcit();
    const posli = vi.fn();
    const ws = modul.wsOtevrit(token, posli, vi.fn());
    hodiny.ted = Date.parse(z.do) + 1;
    sluzba.zmeneno();
    expect(posli).toHaveBeenLastCalledWith({ typ: 'stav', medvidek: null });
    expect((await volat('GET', 'medvidek', token)).telo).toEqual({ zapujcka: null });
    expect((await volat('PUT', 'medvidek/nastaveni', token, { od: z.od, jas: 20 })).status).toBe(409);
    expect(sluzba.rezervovano(medved)).toBe(true);
    expect(() => ucty.smazat(rodic.id)).toThrow('vraťte');
    await expect(sluzba.pujcit(medved, rodic.id, '2026-12-05')).rejects.toThrow('zápůjčku');
    await sluzba.ukoncit(medved, z);
    expect(sluzba.rezervovano(medved)).toBe(false);
    ucty.smazat(rodic.id);
    expect((await volat('GET', 'ja', token)).status).toBe(401);
    ws?.zavrit();
  });

  it('zpožděné naléhavé hlášení i po termínu vyřídí jen jednou, včetně opakování po restartu', async () => {
    const { sluzba, pujcit, hodiny, nalehave, d, soubor } = pripravit();
    const { z } = await pujcit();
    hodiny.ted = Date.parse(z.do) + 1;
    const u = BearZprava.parse({ typ: 'upozorneni', id: 'mimo-termin', uroven: 'nalehave', popis: 'Osobní údaj', citace: '' });
    expect(sluzba.zprava(medved, u, hodiny.ted)).toBe(true);
    expect(sluzba.zprava(medved, u, hodiny.ted)).toBe(true);
    expect(nalehave).toHaveBeenCalledOnce();
    expect(readFileSync(soubor, 'utf8')).not.toContain('Osobní údaj');
    await sluzba.ukoncit(medved, z);
    const poRestartu = vytvoritDomov(d);
    uklid.push(() => poRestartu.sluzba.zastavit());
    expect(poRestartu.sluzba.zprava(medved, u, hodiny.ted + 10_000)).toBe(true);
    expect(poRestartu.sluzba.zprava(medved, { ...u, id: 'novy' } as typeof u, hodiny.ted + 10_000)).toBe(false);
    expect(nalehave).toHaveBeenCalledOnce();
  });

  it('neukládá citace, po návratu zastaví opožděné zprávy a nepřepošle je další rodině', async () => {
    const { sluzba, modul, nazev, pujcit, hodiny, nalehave, volat, rodic, soubor } = { ...pripravit(), nazev: 'Soukromá věta' };
    const { token, z } = await pujcit();
    const data: DomovUdalost[] = [];
    const ws = modul.wsOtevrit(token, (u) => data.push(u as DomovUdalost), vi.fn());
    expect(data[0]).toMatchObject({ typ: 'stav', medvidek: { posledni_rozhovor: null } });
    const poslat = (x: unknown, cas = hodiny.ted) => sluzba.zprava(medved, BearZprava.parse(x), cas);
    const prosba = { typ: 'upozorneni', id: 'a', uroven: 'dulezite', prosba: true, popis: nazev, citace: nazev, vzkaz: nazev };
    expect(poslat(prosba)).toBe(true);
    expect(poslat(prosba)).toBe(true);
    expect(poslat({ ...prosba, id: 'b' }, hodiny.ted - 5000)).toBe(true);
    expect(nalehave).not.toHaveBeenCalled();
    expect(poslat({ ...prosba, id: 'c', uroven: 'nalehave' })).toBe(true);
    expect(nalehave).toHaveBeenCalledOnce();
    expect(poslat({ typ: 'replika', kdo: 'dite', text: nazev })).toBe(true);
    expect(poslat({ typ: 'plan', text: nazev })).toBe(true);
    expect(poslat({ typ: 'strach', kdy: 'pred', hodnota: 4 })).toBe(true);
    expect(poslat({ typ: 'strach', kdy: 'po', hodnota: 1 })).toBe(true);
    expect(poslat({ typ: 'souhrn', text: nazev })).toBe(true);
    const schranka = sluzba.schranka(rodic.id);
    expect(schranka.map((p) => p.typ)).toEqual(['souhrn', 'strach', 'upozorneni', 'prosba', 'zapujcka']);
    expect(schranka[1].strach).toEqual({ pred: 4, po: 1 });
    expect(JSON.stringify(data) + readFileSync(soubor, 'utf8')).not.toContain(nazev);
    expect((await volat('GET', 'upozorneni', token)).telo).toEqual(schranka);
    await volat('POST', 'upozorneni/precteno', token, { id: schranka[0].id });
    expect(sluzba.ja(rodic.id).neprectene).toBe(4);
    await volat('POST', 'upozorneni/precteno', token, { zpravy: schranka.slice(1).map((p) => p.id) });
    expect(sluzba.ja(rodic.id).neprectene).toBe(0);
    hodiny.ted += 10_000;
    await sluzba.ukoncit(medved, z);
    expect(poslat(prosba)).toBe(true);
    expect(poslat({ typ: 'plan', text: nazev }, hodiny.ted - 4000)).toBe(true);
    expect(poslat({ typ: 'plan', text: 'Nový plán' }, hodiny.ted + 10_000)).toBe(false);
    expect(data.at(-1)).toEqual({ typ: 'stav', medvidek: null });
    ws?.zavrit();
  });
});

describe('potvrzení zpráv ze schránky rodiče', () => {
  const cesta = 'upozorneni/precteno';

  it('neoznačí novější naléhavou zprávu, vrátí přesné pořadí a dovolí potvrdit vlastní řádek znovu', async () => {
    const { pujcit, sluzba, rodic, volat, hodiny, nalehave } = pripravit();
    const { token } = await pujcit();
    sluzba.zprava(medved, BearZprava.parse({ typ: 'souhrn', text: 'Zkouška' }), hodiny.ted);
    const zpravy = sluzba.schranka(rodic.id).map((p) => p.id).reverse();
    expect(zpravy).toHaveLength(2);
    // Stejný čas jako poslední zobrazená zpráva, ale do výběru rodiče už nepatří.
    const nova = BearZprava.parse({ typ: 'upozorneni', id: 'nova', uroven: 'nalehave', popis: '', citace: '' });
    sluzba.zprava(medved, nova, hodiny.ted);
    const id = sluzba.schranka(rodic.id)[0].id;
    expect(await volat('POST', cesta, token, { zpravy })).toEqual({ status: 200, telo: { ok: true, zpravy } });
    expect(sluzba.schranka(rodic.id).filter((p) => !p.precteno)).toEqual([expect.objectContaining({ id, nalehave: true })]);
    const potvrdit = () => volat('POST', cesta, token, { id });
    expect(await potvrdit()).toEqual({ status: 200, telo: { ok: true } });
    expect(await potvrdit()).toEqual({ status: 200, telo: { ok: true } });
    expect(await volat('POST', cesta, token, { zpravy: [id] })).toEqual({ status: 200, telo: { ok: true, zpravy: [id] } });
    expect(sluzba.ja(rodic.id).neprectene).toBe(0);
    expect(nalehave).toHaveBeenCalledOnce();
  });

  it('prázdný, smíšený, opakovaný ani příliš velký výběr se nezapíše', async () => {
    const { pujcit, sluzba, rodic, volat, ucty } = pripravit();
    const { token } = await pujcit();
    const id = sluzba.schranka(rodic.id)[0].id;
    const zapis = vi.spyOn(ucty, 'zmen');
    for (const telo of [
      undefined, null, {}, { id: '' }, { id: 'cizí' }, { id, zpravy: [id] }, { id, jine: true },
      { zpravy: [] }, { zpravy: id }, { zpravy: [id, 'chyba'] }, { zpravy: [id, id] },
      { zpravy: [id], jine: true }, { zpravy: Array.from({ length: 101 }, () => randomUUID()) },
    ]) {
      expect((await volat('POST', cesta, token, telo)).status).toBe(400);
    }
    expect((await volat('POST', cesta, undefined, { id })).status).toBe(401);
    expect(zapis).not.toHaveBeenCalled();
    expect(sluzba.ja(rodic.id).neprectene).toBe(1);
  });

  it('cizí a neznámou zprávu odmítne stejně a nezmění ani vlastní část výběru', async () => {
    const { pujcit, rodic, sluzba, ucty, volat } = pripravit();
    const { token } = await pujcit();
    const druha = ucty.vytvorit({ oddeleni: 'EKG', jmeno: 'Eva', dite: 'Ema' });
    const telefon = await ucty.aktivovat(ucty.aktivace(druha.id).kod, pin, 'jina');
    await sluzba.pujcit('hugo-02', druha.id, '2026-11-29');
    const vlastni = sluzba.schranka(rodic.id)[0].id;
    const cizi = sluzba.schranka(druha.id)[0].id;
    const chyba = { status: 409, telo: { chyba: 'Výběr zpráv už není platný. Obnovte schránku.' } };
    for (const id of [cizi, randomUUID()]) {
      expect(await volat('POST', cesta, token, { id })).toEqual(chyba);
      expect(await volat('POST', cesta, token, { zpravy: [vlastni, id] })).toEqual(chyba);
    }
    expect(sluzba.ja(rodic.id).neprectene).toBe(1);
    expect(sluzba.ja(druha.id).neprectene).toBe(1);
    expect((await volat('POST', cesta, telefon.token, { id: cizi })).status).toBe(200);
    expect(sluzba.ja(rodic.id).neprectene).toBe(1);
    expect(sluzba.ja(druha.id).neprectene).toBe(0);
  });

  it('po vytlačení nejstarší položky vyžádá nový výběr a přijme přesně sto platných zpráv', async () => {
    const { pujcit, rodic, sluzba, ucty, volat } = pripravit();
    const { token, z } = await pujcit();
    const obsah = { typ: 'souhrn', nadpis: 'Rozhovor', text: 'Zkouška', nalehave: false } as const;
    ucty.zmen((data) => {
      for (let i = 0; i < 99; i++) vlozit(data, rodic.id, z.od, obsah);
    });
    const vyber = () => sluzba.schranka(rodic.id).map((p) => p.id);
    const puvodni = vyber();
    ucty.zmen((data) => { vlozit(data, rodic.id, z.od, obsah); });
    expect((await volat('POST', cesta, token, { zpravy: puvodni })).status).toBe(409);
    expect(sluzba.ja(rodic.id).neprectene).toBe(100);
    const zpravy = vyber();
    expect(await volat('POST', cesta, token, { zpravy })).toEqual({ status: 200, telo: { ok: true, zpravy } });
    expect(sluzba.ja(rodic.id).neprectene).toBe(0);
  });
});

describe('předání domů z přihlášeného Centra v produkci', () => {
  const url = '/api/zarizeni/' + medved + '/domov';
  async function predani() {
    const t = pripravit();
    await t.aktivovat();
    t.d.tunelPripojen = () => true;
    const personal = testovaciUcty();
    uklid.push(() => rmSync(path.dirname(personal.soubor), { recursive: true, force: true }));
    const sestra = personal.uzivatel('sestra', [domov.oddeleni]);
    const { relace, token } = personal.sluzba.relace.vytvorit(sestra.id);
    const headers = { host: '127.0.0.1', cookie: COOKIE + '=' + token };
    const app = Fastify();
    uklid.push(() => app.close());
    chranitZarizeni(app, (id) => t.sluzba.rezervovano(id));
    await app.register(t.modul.sestraRoutes);
    vi.stubEnv('NODE_ENV', 'production');
    uklid.push(() => vi.unstubAllEnvs());
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, remoteAddress: '127.0.0.1', payload });
    const zadost = { ucet: t.rodic.id, revize: t.ucty.ucet(t.rodic.id).revize, do: '2026-12-01' };
    const vydat = () => post(url, { ...zadost, cil });
    const vratit = (od: string) => post(url + '/konec', { ucet: zadost.ucet, od });
    return { ...t, personal, sestra, relace, post, zadost, vydat, vratit };
  }

  it('před smazáním odmítne neúplný výběr, jinou adresu či oddělení i chybu souborů', async () => {
    const { post, zadost, vydat, registr, jadro, vycistit, d } = await predani();
    expect((await post(url, zadost)).statusCode).toBe(409);
    for (const spatny of [
      { mac: cil.mac, oddeleni: cil.oddeleni }, { ...cil, navic: true }, { ...cil, oddeleni: '' },
      { ...cil, nazev: undefined }, { ...cil, umisteni: null }, { ...cil, nazev: 'x'.repeat(61) },
    ]) {
      expect((await post(url, { ...zadost, cil: spatny })).statusCode).toBe(400);
    }
    expect((await post(url, { ...zadost, cil, navic: true })).statusCode).toBe(400);
    expect((await post(url, { ...zadost, cil: { ...cil, oddeleni: 'EKG' } })).statusCode).toBe(409);
    // Ani shodná adresa v YAML nenahrazuje chybějící či jiné párování.
    jadro.upravZarizeni(medved, { mac: cil.mac });
    for (const mac of ['', jinaMac]) {
      registr.mac = mac;
      const r = await vydat();
      expect(r.statusCode).toBe(409);
      expect(r.body).not.toMatch(/Tonda|Jana|02:00:00|token|pinHash/);
    }
    registr.mac = cil.mac;
    registr.chybaSouboru = true;
    expect((await vydat()).statusCode).toBe(409);
    registr.chybaSouboru = false;
    delete d.zarizeniProPredani;
    expect((await vydat()).statusCode).toBe(409);
    expect(vycistit).not.toHaveBeenCalled();
  });

  it('po změně názvu nebo místnosti vyžaduje nový výběr ještě před smazáním', async () => {
    const { post, zadost, vydat, jadro, vycistit, sluzba, personal, soubor } = await predani();
    const pred = readFileSync(soubor, 'utf8');
    for (const zmena of [{ nazev: 'Bruno II' }, { nazev: cil.nazev, umisteni: '' }]) {
      jadro.upravZarizeni(medved, zmena);
      const r = await vydat();
      expect(r.statusCode).toBe(409);
      expect(r.json().chyba).toContain('Zkontrolujte');
      expect(r.body).not.toMatch(/Bruno|pokoj 12|02:00:00/);
      expect(vycistit).not.toHaveBeenCalled();
      expect(sluzba.zapujcky()).toEqual({});
      expect(readFileSync(soubor, 'utf8')).toBe(pred);
      expect(personal.zaznamy.some((z) => z.akce === 'zapujcka')).toBe(false);
    }
    const r = await post(url, { ...zadost, cil: { ...cil, umisteni: '' } });
    expect(r.statusCode).toBe(200);
    expect(vycistit).toHaveBeenCalledTimes(1);
  });

  it('potvrdí ID zařízení jen při zápůjčce a ID účtu jen mimo aktivační QR', async () => {
    const { post, vydat, vratit, zadost, ucty, sluzba, soubor, jadro } = await predani();
    jadro.upravZarizeni(medved, { mac: jinaMac });
    const r = await vydat();
    expect(r.statusCode).toBe(200);
    const z = sluzba.zapujcky()[medved];
    expect(r.json()).toEqual({ ...z, zarizeni: medved });
    expect(z.ucet).toBe(zadost.ucet);
    expect(z).not.toHaveProperty('zarizeni');
    expect(JSON.parse(readFileSync(soubor, 'utf8')).zapujcky[medved]).toEqual({
      ucet: zadost.ucet, od: z.od, do: z.do, den: z.den, nastaveni: {},
    });
    expect((await vratit(z.od)).statusCode).toBe(200);
    const a = await post('/api/domov/ucty/' + zadost.ucet + '/aktivace', { revize: ucty.ucet(zadost.ucet).revize });
    expect(a.statusCode).toBe(200);
    expect(a.json().ucet).toBe(zadost.ucet);
    expect(a.json().qr).toEqual({ url: 'https://rodice.example', typ: 'domov', kod: a.json().kod });
  });

  it('při pozdní změně cíle nebo chybě souborů nezapíše zápůjčku', async () => {
    const { registr, jadro, sluzba, vycistit, vydat, personal } = await predani();
    for (const zmenit of [
      () => { registr.mac = jinaMac; },
      () => { registr.chybaSouboru = true; },
      () => { jadro.upravZarizeni(medved, { oddeleni: 'EKG' }); },
      () => { jadro.upravZarizeni(medved, { nazev: 'Bruno II' }); },
      () => { jadro.upravZarizeni(medved, { umisteni: 'Pokoj 7' }); },
    ]) {
      vycistit.mockImplementationOnce(async () => {
        expect(sluzba.rezervovano(medved)).toBe(true);
        zmenit();
        return true;
      });
      expect((await vydat()).statusCode).toBe(409);
      expect(sluzba.zapujcky()).toEqual({});
      expect(sluzba.rezervovano(medved)).toBe(false);
      registr.mac = cil.mac;
      registr.chybaSouboru = false;
      jadro.upravZarizeni(medved, { oddeleni: cil.oddeleni, nazev: cil.nazev, umisteni: cil.umisteni });
    }
    expect(vycistit).toHaveBeenCalledTimes(5);
    expect(personal.zaznamy.some((z) => z.akce === 'zapujcka')).toBe(false);
  });

  it('po změně role ani po zamčení a odemčení během mazání už původní předání neplatí', async () => {
    const { personal, sestra, relace, vydat, vycistit, sluzba } = await predani();
    const { uloziste, relace: relaceUctu } = personal.sluzba;
    vycistit.mockImplementationOnce(async () => {
      uloziste.upravit(sestra.id, { role: 'spravce' });
      return true;
    });
    const zmena = await vydat();
    expect(zmena.statusCode).toBe(409);
    expect(zmena.headers['x-hugo-obnovit-ucet']).toBe('1');
    vycistit.mockImplementationOnce(async () => {
      relaceUctu.zamknout(relace);
      relaceUctu.odemknout(relace);
      return true;
    });
    expect((await vydat()).statusCode).toBe(409);
    expect(vycistit).toHaveBeenCalledTimes(2);
    expect(sluzba.zapujcky()).toEqual({});
    expect(personal.zaznamy.some((z) => z.akce === 'zapujcka')).toBe(false);
  });

  it('pozdní potvrzení nesmaže další zápůjčku stejné rodiny na stejném zařízení', async () => {
    const { sluzba, ucty, vycistit, vydat, vratit } = await predani();
    const { ucet, od } = (await vydat()).json();
    const pozdeji = new Date(Date.parse(od) + 60_000).toISOString();
    vycistit.mockImplementationOnce(async () => {
      // I bez změny revize účtu musí rozhodnout přesný čas původní zápůjčky.
      ucty.zmen((data) => { data.zapujcky[medved].od = pozdeji; });
      return true;
    });
    expect((await vratit(od)).statusCode).toBe(409);
    expect(sluzba.zapujcky()[medved]).toMatchObject({ ucet, od: pozdeji });
    expect((await vratit(od)).statusCode).toBe(409);
    expect(vycistit).toHaveBeenCalledTimes(2);
    expect((await vratit(pozdeji)).statusCode).toBe(200);
  });

  it('při změnách během vrácení zachová rezervaci a po opravě ji uvolní i bez tunelu', async () => {
    const { registr, personal, relace, sluzba, ucty, vycistit, vydat, vratit, d, pripojeni } = await predani();
    const { ucet, od } = (await vydat()).json();
    d.tunelPripojen = () => false;
    const zachovano = () => {
      expect(sluzba.rezervovano(medved)).toBe(true);
      expect(sluzba.zapujcky()[medved]).toMatchObject({ ucet, od });
    };
    registr.chybaSouboru = true;
    expect((await vratit(od)).statusCode).toBe(409);
    registr.chybaSouboru = false;
    expect(vycistit).toHaveBeenCalledTimes(1);
    vycistit.mockImplementationOnce(async () => { registr.mac = jinaMac; return true; });
    expect((await vratit(od)).statusCode).toBe(409);
    zachovano();
    registr.mac = cil.mac;
    vycistit.mockImplementationOnce(async () => { personal.sluzba.relace.zamknout(relace); return true; });
    expect((await vratit(od)).statusCode).toBe(423);
    zachovano();
    personal.sluzba.relace.odemknout(relace);
    vycistit.mockImplementationOnce(async () => { ucty.odhlasit(ucet); return true; });
    expect((await vratit(od)).statusCode).toBe(409);
    zachovano();
    vycistit.mockResolvedValueOnce(false);
    expect((await vratit(od)).statusCode).toBe(409);
    zachovano();
    pripojeni.nepotvrzeno = 'vratit';
    vycistit.mockImplementationOnce(async () => { pripojeni.nepotvrzeno = undefined; return true; });
    expect((await vratit(od)).statusCode).toBe(200);
    expect(sluzba.rezervovano(medved)).toBe(false);
  });
});

describe('práva oddělení a oboustranná kontrola zápůjčky', () => {
  it('i bez předaného cíle si před smazáním zapamatuje název a umístění medvídka', async () => {
    const { aktivovat, rodic, jadro, sluzba, vycistit } = pripravit();
    await aktivovat();
    for (const zmena of [{ nazev: 'Bruno II' }, { umisteni: 'Pokoj 7' }]) {
      vycistit.mockImplementationOnce(async () => {
        jadro.upravZarizeni(medved, zmena);
        return true;
      });
      await expect(sluzba.pujcit(medved, rodic.id, '2026-11-29')).rejects.toMatchObject({ status: 409 });
      expect(sluzba.rezervovano(medved)).toBe(false);
    }
    expect(vycistit).toHaveBeenCalledTimes(2);
  });

  it('samostatná vývojová zkouška telefonu bez správce párování může předat i vrátit', async () => {
    const { d, pujcit, sluzba } = pripravit();
    delete d.zarizeniProPredani;
    const { z } = await pujcit();
    await sluzba.ukoncit(medved, z);
    expect(sluzba.rezervovano(medved)).toBe(false);
  });

  it('dva zásahy do stejného medvídka nepustí současně a po chybě zámek uvolní', async () => {
    const app = Fastify();
    uklid.push(() => app.close());
    chranitZarizeni(app, () => false);
    let zacatek!: () => void;
    let konec!: () => void;
    const probiha = new Promise<void>((resolve) => { zacatek = resolve; });
    const pokracovat = new Promise<void>((resolve) => { konec = resolve; });
    app.post('/api/zarizeni/:id/vydat', async () => {
      zacatek();
      await pokracovat;
      throw new Error('Ztráta spojení');
    });
    app.post('/api/zarizeni/:id/vratit', async () => ({ ok: true }));
    const vratit = (id: string) => app.inject({ method: 'POST', url: '/api/zarizeni/' + id + '/vratit' });
    const prvni = app.inject({ method: 'POST', url: '/api/zarizeni/' + medved + '/vydat' }).then((r) => r.statusCode);
    await probiha;
    try {
      expect((await vratit(medved)).statusCode).toBe(409);
      expect((await vratit('hugo-02')).statusCode).toBe(200);
      expect((await vratit(medved)).statusCode).toBe(409);
    } finally { konec(); }
    expect(await prvni).toBe(500);
    expect((await vratit(medved)).statusCode).toBe(200);
  });

  it('nedovolí přístup bez relace ani přes jiné oddělení, a to ani při znalosti id', async () => {
    const { sluzba, modul, rodic, aktivovat, soubor } = pripravit();
    const u = testovaciUcty();
    uklid.push(() => rmSync(path.dirname(u.soubor), { recursive: true, force: true }));
    const moje = u.hlavicky('sestra', ['Odběry']);
    const cizi = u.hlavicky('sestra', ['EKG']);
    const obe = u.hlavicky('sestra', ['Odběry', 'EKG']);
    const app = Fastify();
    uklid.push(() => app.close());
    chranitZarizeni(app, (id) => sluzba.rezervovano(id));
    await app.register(modul.sestraRoutes);
    app.post('/api/zarizeni/:id/vydat', async () => ({ ok: true }));
    const ucetUrl = '/api/domov/ucty/' + rodic.id;
    const url = '/api/zarizeni/' + medved + '/domov';
    const payload = { ucet: rodic.id, revize: rodic.revize, do: '2026-12-01' };
    const kod = async (method: 'GET' | 'POST' | 'DELETE', url: string, headers: { cookie: string }, data?: object) =>
      (await app.inject({ method, url, headers, payload: data })).statusCode;
    expect((await app.inject({ url: '/api/domov/ucty' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/domov' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/domov', headers: cizi })).json()).toMatchObject({ ucty: [], zapujcky: {} });
    expect((await app.inject({ url: '/api/domov/ucty', headers: cizi })).json()).toEqual([]);
    expect(await kod('POST', '/api/domov/ucty', cizi, domov)).toBe(403);
    expect(await kod('POST', '/api/domov/ucty', u.hlavicky(), { ...domov, oddeleni: 'Neexistuje' })).toBe(400);
    expect(await kod('POST', ucetUrl + '/aktivace', cizi)).toBe(403);
    expect(await kod('POST', ucetUrl + '/odhlasit', cizi)).toBe(403);
    expect(await kod('DELETE', ucetUrl, cizi)).toBe(403);
    expect(await kod('POST', url, cizi, payload)).toBe(403);
    await aktivovat();
    expect(await kod('POST', url, moje, payload)).toBe(409);
    payload.revize = sluzba.ucty.ucet(rodic.id).revize;
    expect(await kod('POST', url, moje, { ...payload, cil: { ...cil, umisteni: undefined } })).toBe(400);
    expect(await kod('POST', '/api/zarizeni/hugo-02/domov', obe, payload)).toBe(409);
    expect(await kod('POST', url, moje, payload)).toBe(200);
    const prehled = (await app.inject({ url: '/api/domov', headers: moje })).json();
    expect(prehled).toMatchObject({ pristup: 'zkouska', ucty: [{ pripojen: true, zarizeni: medved }] });
    expect(prehled.zapujcky[medved]).toMatchObject({ pripraven: true, vyprsela: false, den: '2026-12-01' });
    expect(JSON.stringify(prehled)).not.toMatch(/(pinHash|kodHash|tokenHash|kodVyprsi)/);
    expect((await app.inject({ url: '/api/domov', headers: cizi })).json()).toMatchObject({ ucty: [], zapujcky: {} });
    expect(await kod('POST', '/api/zarizeni/hugo-01/vydat', moje)).toBe(409);
    expect((await app.inject({ url: '/api/domov/zapujcky', headers: cizi })).json()).toEqual({});
    const { ucet, od } = sluzba.zapujcky()[medved];
    expect(await kod('POST', url + '/konec', cizi, { ucet, od })).toBe(403);
    expect(await kod('POST', url + '/konec', moje, { ucet, od })).toBe(200);
    expect(await kod('POST', '/api/zarizeni/hugo-01/vydat', moje)).toBe(200);
    expect(await kod('DELETE', ucetUrl, moje, { revize: prehled.ucty[0].revize })).toBe(409);
    expect(await kod('DELETE', ucetUrl, moje, { revize: sluzba.ucty.ucet(rodic.id).revize })).toBe(200);
    expect(readFileSync(soubor, 'utf8') + JSON.stringify(u.zaznamy)).not.toContain(domov.jmeno);
  });

  it('při výpadku tunelu nedovolí novou aktivaci ani předání, odhlášení zůstane dostupné', async () => {
    const { sluzba, modul, rodic, d, aktivovat, vycistit } = pripravit();
    const u = testovaciUcty();
    uklid.push(() => rmSync(path.dirname(u.soubor), { recursive: true, force: true }));
    const headers = u.hlavicky('sestra', ['Odběry']);
    const app = Fastify();
    uklid.push(() => app.close());
    await app.register(modul.sestraRoutes);
    const { token } = await aktivovat();
    const cesta = '/api/domov/ucty/' + rodic.id;
    const akce = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload });
    const revize = sluzba.ucty.ucet(rodic.id).revize;
    d.tunelPripojen = () => false;
    expect((await app.inject({ url: '/api/domov', headers })).json().pristup).toBe('odpojeno');
    expect((await akce('/api/domov/ucty', domov)).statusCode).toBe(503);
    expect((await akce(cesta + '/aktivace', { revize })).statusCode).toBe(503);
    expect((await akce('/api/zarizeni/' + medved + '/domov', { ucet: rodic.id, revize })).statusCode).toBe(503);
    expect(vycistit).not.toHaveBeenCalled();
    expect(sluzba.ucty.overit(token)).toBe(rodic.id);
    expect((await akce(cesta + '/odhlasit', { revize })).statusCode).toBe(200);
    expect(() => sluzba.ucty.overit(token)).toThrow();
    d.tunelPripojen = () => true;
    expect((await akce(cesta + '/aktivace', { revize })).statusCode).toBe(409);
    const aktualni = sluzba.ucty.ucet(rodic.id);
    const pozvanka = await akce(cesta + '/aktivace', { revize: aktualni.revize });
    expect(pozvanka.statusCode).toBe(200);
    expect(pozvanka.json().revize).not.toBe(aktualni.revize);
    expect((await akce(cesta + '/odhlasit', { revize: aktualni.revize })).statusCode).toBe(409);
  });
});
