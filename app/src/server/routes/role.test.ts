/** Co smí sestra a co jen správce: kontrola na serveru, ne schovaná tlačítka. */
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cilPredani } from '../../shared/predani.js';
import { revizePameti } from '../ucty/pamet.js';
import { revizeVraceni } from '../ucty/vraceni.js';
import { uceniHook } from '../uceni/hooks.js';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const env = vi.hoisted(() => ({ FIRMWARE_DIR: '', DEVICE_TOKEN: 'synthetic-role-token' }));
vi.mock('../secrets.js', async (original) => ({
  ...await original<typeof import('../secrets.js')>(),
  readSecrets: () => env,
  writeSecret: () => { throw new Error('Zápis do skutečného prostředí není povolen.'); },
}));

const servery: TestovaciServer[] = [];
afterEach(async () => { await Promise.all(servery.splice(0).map((s) => s.app.close())); });
async function server() {
  const s = await testovaciServer();
  env.FIRMWARE_DIR = s.dir;
  servery.push(s);
  return s;
}

type Volani = ['GET' | 'PUT' | 'POST' | 'DELETE', string, unknown?];

const JEN_SPRAVCE: Volani[] = [
  ['GET', '/api/tajne'],
  ['PUT', '/api/tajne/NTFY_TOPIC', { hodnota: '0000' }],
  ['PUT', '/api/nastaveni', { oddeleni: ['Nové'] }],
  ['POST', '/api/system/otevrit-slozku'],
  ['GET', '/api/zarizeni/hugo-01/export'],
  ['GET', '/api/zarizeni/hugo-01/config.h'],
  ['GET', '/api/zarizeni/hugo-01/config.h?stahnout=1'],
  ['GET', '/api/zarizeni/hugo-01/config'],
  ['POST', '/api/zarizeni/hugo-01/zapsat-firmware'],
  ['GET', '/api/firmware'],
  ['GET', '/api/firmware/prehled'],
  ['POST', '/api/firmware'],
  ['DELETE', '/api/firmware/hugo.bin'],
  ['POST', '/api/zarizeni/hugo-01/ota', { soubor: 'hugo.bin' }],
  ['POST', '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }],
  ['POST', '/api/zarizeni', {}],
  ['DELETE', '/api/zarizeni/hugo-01'],
  ['PUT', '/api/zarizeni/hugo-01', { MIC_GAIN_DB: 30 }],
  ['PUT', '/api/zarizeni/hugo-01', { LLM_MODEL: 'claude-sonnet-5-5' }],
  ['PUT', '/api/zarizeni/hugo-01', { oddeleni: 'EKG' }],
  ['PUT', '/api/zarizeni/hugo-01', { wifi_profil: 'jiná síť' }],
  ['PUT', '/api/zarizeni/hugo-01', { mac: 'AA:BB:CC:DD:EE:FF' }],
  ['PUT', '/api/zarizeni/hugo-01', { CHILD_NAME: 'Ola', LLM_MODEL: 'claude-sonnet-5-5' }],
];

/** zařízení hugo-02 je na oddělení EKG */
const CIZI_ODDELENI: Volani[] = [
  ['PUT', '/api/zarizeni/hugo-02', { CHILD_NAME: 'Ola' }],
  ['POST', '/api/zarizeni/hugo-02/vydat', { jmeno: 'Ola', vek: '7', vysetreni: 'uzv', zacit: false }],
  ['POST', '/api/zarizeni/hugo-02/vratit'],
  ['POST', '/api/zarizeni/hugo-02/nove-dite'],
  ['POST', '/api/zarizeni/hugo-02/prikaz', { prikaz: 'najit' }],
  ['POST', '/api/zarizeni/hugo-02/prikaz', { prikaz: 'hlasitost', hodnota: 10 }],
  ['DELETE', '/api/zarizeni/hugo-02/pamet'],
  ['DELETE', '/api/zarizeni/hugo-02/pamet/0'],
];

async function vsechnoZamitne(s: TestovaciServer, volani: Volani, headers: Record<string, string>, kod: number) {
  s.link.pripojene.add('hugo-01');
  s.link.pripojene.add('hugo-02');
  const pred = [s.zarizeni('hugo-01'), s.zarizeni('hugo-02')];
  const [method, url, payload] = volani;
  const r = await s.app.inject({ method, url, headers, payload: payload as object | undefined });
  expect(r.statusCode, `${method} ${url}: ${r.body}`).toBe(kod);
  expect(r.json().chyba).toBeTruthy();
  expect([s.zarizeni('hugo-01'), s.zarizeni('hugo-02')]).toEqual(pred);
  expect(s.link.prikazy).toEqual([]);
  expect(s.volaniFaze2).toEqual([]);
  expect(s.ucty.zaznamy).toEqual([]);
}

describe('jen správce', () => {
  it.each(JEN_SPRAVCE)('sestra: %s %s %j → 403 a nic se nezmění', async (...volani) => {
    const s = await server();
    await vsechnoZamitne(s, volani as Volani, s.sestra, 403);
  });

  it.each(JEN_SPRAVCE)('bez přihlášení: %s %s %j → 401', async (...volani) => {
    const s = await server();
    await vsechnoZamitne(s, volani as Volani, {}, 401);
  });

  it('vymyšlená nebo stará hlavička nic neotevře', async () => {
    const s = await server();
    for (const headers of [{ cookie: 'hugo_relace=vymyslena' }, { 'x-hugo-relace': s.sestra.cookie.split('=')[1] }]) {
      expect((await s.app.inject({ method: 'GET', url: '/api/tajne', headers })).statusCode).toBe(401);
    }
  });

  it('správce smí číst klíče, měnit nastavení i technická pole a config.h stáhne obyčejným odkazem', async () => {
    const s = await server();
    const headers = s.spravce;
    expect((await s.app.inject({ method: 'GET', url: '/api/tajne', headers })).statusCode).toBe(200);
    expect((await s.app.inject({ method: 'PUT', url: '/api/nastaveni', headers, payload: { oddeleni: ['Nové'] } })).statusCode).toBe(200);
    const r = await s.app.inject({ method: 'PUT', url: '/api/zarizeni/hugo-01', headers, payload: { MIC_GAIN_DB: 30 } });
    expect(r.json().MIC_GAIN_DB).toBe(30);
    const preview = await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/export', headers });
    expect(preview.statusCode).toBe(200);
    const url = '/api/zarizeni/hugo-01/config.h?stahnout=1&revize_exportu=' + preview.json().revize_exportu;
    expect((await s.app.inject({ method: 'GET', url, headers })).statusCode).toBe(200);
    expect((await s.app.inject({ method: 'DELETE', url: '/api/zarizeni/hugo-02', headers })).statusCode).toBe(200);
    expect(s.volaniFaze2).toEqual([['smazano', 'hugo-02', 0]]);
    expect(s.ucty.zaznamy.map((z) => z.akce)).toEqual(['nastaveni_zmeneno', 'nastaveni_zmeneno', 'nastaveni_zmeneno', 'nastaveni_zmeneno']);
  });
});

describe('sestra a oddělení', () => {
  it.each(['vratit', 'nove-dite'])('%s neprovede s platnou revizí mimo oddělení ani po zamčení při zápisu', async (cesta) => {
    const s = await server();
    const pred = s.zarizeni();
    const payload = { navsteva: null, revize_vraceni: revizeVraceni(pred, null) };
    const vratit = (headers: { cookie: string }) => s.app.inject({
      method: 'POST', url: '/api/zarizeni/' + pred.id + '/' + cesta, headers, payload,
    });
    const zachytit = vi.spyOn(uceniHook, 'zachytit');
    const pripravit = vi.spyOn(s.link, 'pripravitVraceni');
    try {
      expect((await vratit(s.ucty.hlavicky('sestra', ['EKG']))).statusCode).toBe(403);
      const { relace } = s.ucty.sluzba.prihlaseny(s.sestra.cookie.split('=')[1])!;
      const patch = s.store.patch.bind(s.store);
      vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
        s.ucty.sluzba.relace.zamknout(relace);
        return patch(klic, zmena);
      });
      expect((await vratit(s.sestra)).statusCode).toBe(403);
      expect(s.zarizeni()).toEqual(pred);
      expect(zachytit).not.toHaveBeenCalled();
      expect(pripravit).not.toHaveBeenCalled();
      expect(s.volaniFaze2).toEqual([]);
      expect(s.link.prikazy).toEqual([]);
      expect(s.ucty.zaznamy).toEqual([]);
    } finally { zachytit.mockRestore(); }
  });

  it.each(['vydat', 'vratit', 'nove-dite', 'jazyk'])('%s zastaví přesun oddělení uvnitř zápisu ještě před úklidem', async (cesta) => {
    const s = await testovaciServer({ volny: cesta === 'vydat' });
    servery.push(s);
    const pred = s.zarizeni();
    const { id, oddeleni } = pred;
    s.link.pripojene.add(id);
    const headers = s.ucty.hlavicky('sestra', [oddeleni]);
    const payload = cesta === 'vydat' ? { jmeno: 'Ola', vek: '7', vysetreni: 'uzv', zacit: false, cil: cilPredani(pred) }
      : cesta === 'jazyk' ? { navsteva: null, jazyk: 'uk' } : { navsteva: null };
    const presun = fs.readFileSync(s.soubory.devices, 'utf8').replace('oddeleni: Odběry', 'oddeleni: EKG');
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      fs.writeFileSync(s.soubory.devices, presun);
      return patch(klic, zmena);
    });
    const zachytit = vi.spyOn(uceniHook, 'zachytit');
    const pripravit = vi.spyOn(s.link, 'pripravitVraceni');
    try {
      const r = await s.app.inject({ method: 'POST', url: '/api/zarizeni/' + id + '/' + cesta, headers, payload });
      expect(r.statusCode).toBe(403);
      expect(s.zarizeni()).toEqual({ ...pred, oddeleni: 'EKG' });
      expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(presun);
      expect(zachytit).not.toHaveBeenCalled();
      expect(pripravit).not.toHaveBeenCalled();
      expect(s.navstevy.vse()).toEqual([]);
      expect(s.volaniFaze2).toEqual([]);
      expect(s.link.prikazy).toEqual([]);
      expect(s.link.configy).toEqual([]);
      expect(s.ucty.zaznamy).toEqual([]);
    } finally { zachytit.mockRestore(); }
  });

  const pokyny: [string, object][] = [
    ['prikaz', { prikaz: 'zacit' }], ['faze', { faze: 'priprava' }], ['souhrn', {}],
    ['rict', { text: 'Zkušební zpráva', hlas: 'sestra' }], ['kontext', { text: 'Zkušební profil' }],
  ];
  it.each(pokyny)('po načtení těla %s neodešle pokyn do jiného oddělení', async (cesta, telo) => {
    const s = await server();
    const { id, oddeleni } = s.zarizeni();
    s.link.pripojene.add(id);
    const headers = s.ucty.hlavicky('sestra', [oddeleni]);
    const presun = fs.readFileSync(s.soubory.devices, 'utf8').replace('oddeleni: Odběry', 'oddeleni: EKG');
    const puvodni = s.store.getDevice.bind(s.store);
    // Po první kontrole onRequest, před zpracováním JSON a odesláním příkazu.
    vi.spyOn(s.store, 'getDevice').mockImplementationOnce((klic) => {
      const d = puvodni(klic);
      queueMicrotask(() => fs.writeFileSync(s.soubory.devices, presun));
      return d;
    });
    const r = await s.app.inject({
      method: 'POST', url: '/api/zarizeni/' + id + '/' + cesta, headers, payload: { ...telo, navsteva: null },
    });
    expect(r.statusCode).toBe(403);
    expect(s.link.prikazy).toEqual([]);
    expect(s.link.configy).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('správce po změně role nemůže odeslat rozpracovaný restart', async () => {
    const s = await server();
    const { id, oddeleni } = s.zarizeni();
    s.link.pripojene.add(id);
    const ucet = s.ucty.uzivatel('spravce');
    const puvodni = s.store.getDevice.bind(s.store);
    vi.spyOn(s.store, 'getDevice').mockImplementationOnce((klic) => {
      queueMicrotask(() => s.ucty.sluzba.uloziste.upravit(ucet.id, { role: 'sestra', oddeleni: [oddeleni] }));
      return puvodni(klic);
    });
    const r = await s.app.inject({
      method: 'POST', url: '/api/zarizeni/' + id + '/prikaz', headers: s.ucty.relaceZa(ucet),
      payload: { prikaz: 'restart', navsteva: null },
    });
    expect(r.statusCode).toBe(403);
    expect(s.link.prikazy).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it.each(['', '/0'])('DELETE /pamet%s odmítne i platnou revizi, když sestra přišla o oddělení', async (cesta) => {
    const s = await server();
    const pred = s.zarizeni();
    const sestra = s.ucty.uzivatel('sestra', [pred.oddeleni]);
    const headers = s.ucty.relaceZa(sestra);
    const payload = { navsteva: null, revize_pameti: revizePameti(pred, null) };
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((id, zmena) => {
      s.ucty.sluzba.uloziste.upravit(sestra.id, { oddeleni: ['EKG'] });
      return patch(id, zmena);
    });
    const r = await s.app.inject({ method: 'DELETE', url: '/api/zarizeni/' + pred.id + '/pamet' + cesta, headers, payload });
    expect(r.statusCode).toBe(403);
    expect(r.body).not.toContain(payload.revize_pameti);
    expect(r.body).not.toContain(pred.pamet[0]);
    expect(s.zarizeni()).toEqual(pred);
    expect(s.historie).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('při přesunu v YAML těsně před zápisem znovu ověří oprávnění k oddělení', async () => {
    const s = await server();
    const { id, mac, oddeleni, umisteni } = s.zarizeni();
    const headers = s.ucty.hlavicky('sestra', [oddeleni]);
    const presun = fs.readFileSync(s.soubory.devices, 'utf8').replace('oddeleni: Odběry', 'oddeleni: EKG');
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      fs.writeFileSync(s.soubory.devices, presun);
      return patch(klic, zmena);
    });
    const r = await s.app.inject({
      method: 'PUT', url: '/api/zarizeni/' + id, headers,
      payload: { navsteva: null, umisteni: 'Pokoj 3', pred_zmenou: { mac, oddeleni, hodnoty: { umisteni } } },
    });
    expect(r.statusCode).toBe(403);
    expect(s.zarizeni()).toMatchObject({ oddeleni: 'EKG', umisteni });
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(presun);
    expect(s.historie).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('po změně správce na sestru před zápisem nepovolí ani část úpravy s technickým polem', async () => {
    const s = await server();
    const pred = s.zarizeni();
    const { mac, oddeleni, umisteni, MIC_GAIN_DB } = pred;
    const ucet = s.ucty.uzivatel('spravce');
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((id, zmena) => {
      s.ucty.sluzba.uloziste.upravit(ucet.id, { role: 'sestra', oddeleni: [oddeleni] });
      return patch(id, zmena);
    });
    const r = await s.app.inject({
      method: 'PUT', url: '/api/zarizeni/' + pred.id, headers: s.ucty.relaceZa(ucet),
      payload: {
        navsteva: null, umisteni: 'Pokoj 3', MIC_GAIN_DB: MIC_GAIN_DB === 30 ? 27 : 30,
        pred_zmenou: { mac, oddeleni, hodnoty: { umisteni, MIC_GAIN_DB } },
      },
    });
    expect(r.statusCode).toBe(403);
    expect(s.zarizeni()).toEqual(pred);
    expect(s.historie).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it.each(CIZI_ODDELENI)('cizí oddělení: %s %s %j → 403', async (...volani) => {
    const s = await server();
    await vsechnoZamitne(s, volani as Volani, s.ucty.hlavicky('sestra', ['Odběry']), 403);
  });

  it('na svém oddělení upraví údaje o medvídkovi, dítěti a hlasitost – i když pošle nezměněná technická pole', async () => {
    const s = await server();
    const r = await s.app.inject({
      method: 'PUT', url: '/api/zarizeni/hugo-01', headers: s.ucty.hlavicky('sestra', ['Odběry']),
      payload: { nazev: 'Bruno II', umisteni: 'pokoj 5', poznamka: 'x', CHILD_NAME: 'Ola', CHILD_AGE: '7', PROCEDURE: 'uzv', DEFAULT_VOLUME: 40, MIC_GAIN_DB: s.zarizeni().MIC_GAIN_DB, oddeleni: 'Odběry' },
    });
    expect(r.statusCode).toBe(200);
    expect(s.zarizeni()).toMatchObject({ nazev: 'Bruno II', CHILD_NAME: 'Ola', DEFAULT_VOLUME: 40 });
    // hodnoty (údaje o dítěti) se do záznamu nepíšou
    expect(s.ucty.zaznamy).toHaveLength(1);
    expect(s.ucty.zaznamy[0].popis).toContain('CHILD_NAME');
    expect(s.ucty.zaznamy[0].popis).not.toContain('Ola');
  });

  it('u vydání a vrácení zůstane kdo a který medvídek, bez jména, věku a vyšetření dítěte', async () => {
    const s = await testovaciServer({ volny: true });
    servery.push(s);
    const headers = s.ucty.relaceZa(s.ucty.uzivatel('sestra', ['Odběry'], { jmeno: 'Jana Nováková' }));
    await s.app.inject({ method: 'POST', url: '/api/zarizeni/hugo-01/vydat', headers, payload: { jmeno: 'Ola', vek: '7', vysetreni: 'uzv', zacit: false } });
    await s.app.inject({ method: 'POST', url: '/api/zarizeni/hugo-01/vratit', headers });
    expect(s.ucty.zaznamy).toEqual([
      { uzivatel: { id: expect.any(String), jmeno: 'Jana Nováková' }, akce: 'vydat', popis: 'Medvídek Bruno vydán dítěti', zarizeni: 'hugo-01' },
      { uzivatel: { id: expect.any(String), jmeno: 'Jana Nováková' }, akce: 'vratit', popis: 'Medvídek Bruno vrácen', zarizeni: 'hugo-01' },
    ]);
  });

  it('historie: jen zařízení jejích oddělení', async () => {
    const s = await server();
    const r = await s.app.inject({ method: 'GET', url: '/api/historie', headers: s.ucty.hlavicky('sestra', ['Nikde']) });
    expect([r.statusCode, r.json()]).toEqual([200, []]);
  });
});
