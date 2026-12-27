import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cilPredani } from '../../shared/predani.js';
import type { Device, DevicePatch } from '../../shared/schema.js';
import { faze2 } from '../events/hooks.js';
import { uceniHook } from '../uceni/hooks.js';
import { revizePameti } from '../ucty/pamet.js';
import { snapshotProPohled } from '../ucty/pohled.js';
import { verejny } from '../ucty/uloziste.js';
import { revizeVraceni } from '../ucty/vraceni.js';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const servery: TestovaciServer[] = [];
afterEach(async () => { await Promise.all(servery.splice(0).map((s) => s.app.close())); });
async function server(volny = false) {
  const s = await testovaciServer({ volny });
  servery.push(s);
  return s;
}
const post = (s: TestovaciServer, url: string, payload?: object, headers: Record<string, string> = {}) =>
  s.app.inject({ method: 'POST', url, payload, headers: { ...s.sestra, ...headers } });
const VYDAT = { jmeno: ' Ola ', vek: '7', vysetreni: 'uzv', umisteni: 'Sonografie 2', zacit: true };
function vybrane(s: TestovaciServer, id = 'hugo-01') {
  return { ...VYDAT, cil: cilPredani(s.zarizeni(id)) };
}
function potvrzeniVraceni(s: TestovaciServer, id = 'hugo-01') {
  const { uzivatel } = s.ucty.sluzba.prihlaseny(s.sestra.cookie.split('=')[1])!;
  const snimek = snapshotProPohled({ ...s.store.getSnapshot(), navstevy: s.navstevy.aktivniVsechny() },
    { uzivatel: verejny(uzivatel), zamceno: false });
  return { navsteva: snimek.navstevy?.[id]?.id ?? null, revize_vraceni: snimek.revize_vraceni![id] };
}
const predZmenou = ({ mac, oddeleni }: Device, hodnoty: DevicePatch) => ({ mac, oddeleni, hodnoty });

describe('Uložení a vrácení změn nastavení', () => {
  const id = 'hugo-01';
  const konflikt = 'Nastavení medvídka se mezitím změnilo. Zkontrolujte aktuální hodnoty a upravte je znovu.';
  const upravit = (s: TestovaciServer, payload: object, headers = s.sestra) =>
    s.app.inject({ method: 'PUT', url: '/api/zarizeni/' + id, headers, payload });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('uloží i vrátí místnost při téže návštěvě a zachová souběžnou poznámku i živý stav', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    expect((await post(s, '/api/zarizeni/' + id + '/vydat', vybrane(s))).statusCode).toBe(200);
    const navsteva = s.navstevy.aktivni(id)!.id;
    const mac = '02:00:00:00:00:71';
    const pred = { ...s.zarizeni(), mac };
    vi.spyOn(faze2, 'overlay').mockImplementation((seznam) => seznam.map((d) => ({ ...d, mac, stav: 'online' as const })));
    s.store.patch(id, { poznamka: 'Nová poznámka' });
    const umisteni = 'Pokoj 3';
    const r = await upravit(s, { navsteva, umisteni, pred_zmenou: predZmenou(pred, { umisteni: pred.umisteni }) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ...s.zarizeni(), mac, stav: 'online', umisteni, poznamka: 'Nová poznámka' });
    expect(s.navstevy.aktivni(id)?.umisteni).toBe(umisteni);
    const zpet = await upravit(s, { navsteva, umisteni: pred.umisteni, pred_zmenou: predZmenou(r.json(), { umisteni }) });
    expect(zpet.statusCode).toBe(200);
    expect(s.navstevy.aktivni(id)?.umisteni).toBe(pred.umisteni);
    expect(s.zarizeni()).toMatchObject({ umisteni: pred.umisteni, poznamka: 'Nová poznámka', stav: 'offline' });
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).not.toMatch(/pred_zmenou|navsteva|02:00:00:00:00:71/);
    expect(s.ucty.zaznamy.slice(-2).map((z) => z.popis)).toEqual(Array(2).fill('Bruno: upraveno umisteni'));
  });

  it('odmítne staré uložení i vrácení po další úpravě, včetně stejného cíle a změny více polí', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    await post(s, '/api/zarizeni/' + id + '/vydat', vybrane(s));
    const navsteva = s.navstevy.aktivni(id)!.id;
    const pred = s.zarizeni();
    const prvni = { navsteva, umisteni: 'Pokoj 3', pred_zmenou: predZmenou(pred, { umisteni: pred.umisteni }) };
    expect((await upravit(s, prvni)).statusCode).toBe(200);
    const zpet = { navsteva, umisteni: pred.umisteni, pred_zmenou: predZmenou(pred, { umisteni: prvni.umisteni }) };
    const dalsi = { ...zpet, umisteni: 'Pokoj 4' };
    expect((await upravit(s, dalsi, s.spravce)).statusCode).toBe(200);
    const soubor = fs.readFileSync(s.soubory.devices, 'utf8');
    const zaznamy = s.ucty.zaznamy.length;
    const historie = s.historie.length;
    for (const payload of [prvni, zpet, dalsi, {
      ...dalsi, poznamka: 'Jiná poznámka',
      pred_zmenou: predZmenou(pred, { umisteni: prvni.umisteni, poznamka: pred.poznamka }),
    }]) {
      const r = await upravit(s, payload);
      expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    }
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(soubor);
    expect(s.ucty.zaznamy).toHaveLength(zaznamy);
    expect(s.historie).toHaveLength(historie);
    expect(s.navstevy.aktivni(id)?.umisteni).toBe(dalsi.umisteni);
    expect(s.link.prikazy).toHaveLength(1);
    expect(s.link.configy).toEqual([]);
  });

  it('vyžaduje přesně původní hodnoty, odmítne chybný tvar a neprozradí zaslané údaje', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    const pred = s.zarizeni();
    const zmena = { navsteva: null, umisteni: 'Pokoj 9' };
    const puvodni = predZmenou(pred, { umisteni: pred.umisteni });
    for (const pred_zmenou of [undefined, { ...puvodni, hodnoty: {} },
      { ...puvodni, hodnoty: { poznamka: pred.poznamka } },
      { ...puvodni, hodnoty: { ...puvodni.hodnoty, poznamka: pred.poznamka } },
      { ...puvodni, hodnoty: { umisteni: ['Neveřejný údaj'] } },
    ]) {
      const r = await upravit(s, { ...zmena, pred_zmenou });
      expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    }
    for (const pred_zmenou of [null, { ...puvodni, navic: 'Neveřejný údaj' }, { ...puvodni, mac: undefined },
      { ...puvodni, oddeleni: 42 }, { ...puvodni, hodnoty: [] }, { ...puvodni, hodnoty: null }]) {
      const r = await upravit(s, { ...zmena, pred_zmenou });
      expect(r.statusCode).toBe(400);
      expect(r.body).not.toContain('Neveřejný údaj');
    }
    expect(s.zarizeni()).toEqual(pred);
    expect(s.ucty.zaznamy).toEqual([]);
    expect(s.historie).toEqual([]);
  });

  it('nepřepíše ruční změnu v YAML mezi přijetím požadavku a posledním načtením před zápisem', async () => {
    const s = await server();
    const pred = s.zarizeni();
    const novySoubor = fs.readFileSync(s.soubory.devices, 'utf8').replace('pokoj 1', 'pokoj 7');
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      fs.writeFileSync(s.soubory.devices, novySoubor);
      return patch(klic, zmena);
    });
    const r = await upravit(s, {
      navsteva: null, umisteni: 'Pokoj 9', poznamka: 'Jiná poznámka',
      pred_zmenou: predZmenou(pred, { umisteni: pred.umisteni, poznamka: pred.poznamka }),
    });
    expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(novySoubor);
    expect(s.zarizeni()).toEqual({ ...pred, umisteni: 'pokoj 7' });
    expect(s.historie).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('nepřevede neplatné původní ID hlasu na prázdný řetězec ze staršího YAML', async () => {
    const s = await server();
    const soubor = fs.readFileSync(s.soubory.devices, 'utf8').replace('nazev: Bruno', 'nazev: Bruno\n    VOICE_ID: ""');
    fs.writeFileSync(s.soubory.devices, soubor);
    const { mac, oddeleni, VOICE_ID } = s.zarizeni();
    expect(VOICE_ID).toBe('');
    const r = await upravit(s, {
      navsteva: null, VOICE_ID: 'syntetickyHlas12345', pred_zmenou: { mac, oddeleni, hodnoty: { VOICE_ID: null } },
    }, s.spravce);
    expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(soubor);
  });

  it('ověří aktuální párování, předání domů, oddělení a čekající potvrzení příkazu', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    const pred = s.zarizeni();
    const zmena = { navsteva: null, umisteni: 'Pokoj 9', pred_zmenou: predZmenou(pred, { umisteni: pred.umisteni }) };
    const overlay = vi.spyOn(faze2, 'overlay');
    for (const pohled of [[{ ...pred, mac: '02:00:00:00:00:72' }], [{ ...pred, mac: '' }], []]) {
      overlay.mockReturnValueOnce(pohled);
      const r = await upravit(s, zmena);
      expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    }
    for (const nepotvrzeno of ['ota', 'odparovat', 'vydat', 'vratit'] as const) {
      s.link.zive.set(id, { nepotvrzeno });
      const r = await upravit(s, zmena);
      expect(r.statusCode).toBe(409);
      expect(r.json().chyba).toContain('předchozí příkaz');
    }
    s.link.zive.clear();
    s.store.patch(id, { oddeleni: 'EKG' });
    const r = await upravit(s, zmena);
    expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    expect(s.zarizeni()).toEqual({ ...pred, oddeleni: 'EKG' });
    expect(s.ucty.zaznamy).toEqual([]);
  });
});

describe('Mazání paměti podle zkontrolovaného seznamu', () => {
  const id = 'hugo-01';
  const url = '/api/zarizeni/' + id;
  const konflikt = 'Paměť se mezitím změnila. Zkontrolujte aktuální seznam.';
  const potvrzeni = (d: Device, navsteva: string | null = null) => ({ navsteva, revize_pameti: revizePameti(d, navsteva) });
  const smazat = (s: TestovaciServer, cesta: string, payload: object, headers = s.sestra) =>
    s.app.inject({ method: 'DELETE', url: url + '/pamet' + cesta, headers, payload });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('po smazání na první stanici druhá nesmaže další fakt na stejném místě ani celý seznam', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    expect((await post(s, url + '/vydat', vybrane(s))).statusCode).toBe(200);
    const pamet = ['Rád kreslí.', 'Má rád vláčky.'];
    s.store.patch(id, { pamet });
    const mac = '02:00:00:00:00:71';
    vi.spyOn(faze2, 'overlay').mockImplementation((seznam) => seznam.map((d) => ({ ...d, mac })));
    const sestra = s.ucty.uzivatel('sestra', ['Odběry']);
    const druha = s.ucty.relaceZa(sestra);
    const nacist = () => {
      const snimek = snapshotProPohled({ ...s.store.getSnapshot(), navstevy: s.navstevy.aktivniVsechny() },
        { uzivatel: verejny(sestra), zamceno: false });
      return { navsteva: snimek.navstevy![id].id, revize_pameti: snimek.revize_pameti![id] };
    };
    const pred = nacist();
    s.store.patch(id, { poznamka: 'Nezávislá změna' });
    const pocet = s.ucty.zaznamy.length;
    const prvni = await smazat(s, '/0', pred);
    expect([prvni.statusCode, prvni.json()]).toEqual([200, { ok: true }]);
    const soubor = fs.readFileSync(s.soubory.devices, 'utf8');
    const historie = s.historie.length;
    for (const cesta of ['/0', '']) {
      const r = await smazat(s, cesta, pred, druha);
      expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    }
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(soubor);
    expect(s.zarizeni()).toMatchObject({ pamet: [pamet[1]], poznamka: 'Nezávislá změna' });
    expect(s.historie).toHaveLength(historie);
    expect(s.ucty.zaznamy).toHaveLength(pocet + 1);
    const po = nacist();
    expect(po.revize_pameti).not.toBe(pred.revize_pameti);
    const vse = await smazat(s, '', po, druha);
    expect([vse.statusCode, vse.json()]).toEqual([200, { ok: true }]);
    expect(s.zarizeni().pamet).toEqual([]);
    expect(nacist().revize_pameti).toBeUndefined();
    expect(s.ucty.zaznamy).toHaveLength(pocet + 2);
    const zaznamy = JSON.stringify([s.ucty.zaznamy, s.historie]);
    for (const udaj of [...pamet, pred.revize_pameti, po.revize_pameti]) expect(zaznamy).not.toContain(udaj);
    expect(s.link.prikazy).toHaveLength(1);
    expect(s.link.configy).toEqual([]);
  });

  it.each(['/0', ''])('při DELETE /pamet%s zachová nový fakt v YAML i změněné pořadí', async (cesta) => {
    const s = await server();
    const pred = potvrzeni(s.zarizeni());
    const text = fs.readFileSync(s.soubory.devices, 'utf8').replace('- má psa', '- má psa\n      - rád čte');
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      fs.writeFileSync(s.soubory.devices, text);
      return patch(klic, zmena);
    });
    const r = await smazat(s, cesta, pred);
    expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(text);
    expect(s.zarizeni().pamet).toEqual(['má psa', 'rád čte']);
    const doplnene = potvrzeni(s.zarizeni());
    s.store.patch(id, { pamet: ['rád čte', 'má psa'] });
    expect((await smazat(s, cesta, doplnene)).statusCode).toBe(409);
    expect(s.zarizeni().pamet).toEqual(['rád čte', 'má psa']);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it.each(['/0', ''])('DELETE /pamet%s vyžaduje úplné potvrzení i ve vývoji a neprojde pro prázdný seznam', async (cesta) => {
    const s = await server();
    const pred = s.zarizeni();
    const platne = potvrzeni(pred);
    for (const data of [{}, { navsteva: null }, { revize_pameti: platne.revize_pameti },
      { ...platne, revize_pameti: 'soukromý údaj' }, { ...platne, revize_pameti: '0'.repeat(64) }]) {
      const r = await smazat(s, cesta, data);
      expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    }
    for (const data of [{ ...platne, navic: 'soukromý údaj' }, { ...platne, revize_pameti: 123 }]) {
      const r = await smazat(s, cesta, data);
      expect(r.statusCode).toBe(400);
      expect(r.body).not.toContain('soukromý údaj');
      expect(r.body).not.toContain(platne.revize_pameti);
    }
    expect(s.zarizeni()).toEqual(pred);
    expect(s.historie).toEqual([]);
    s.store.patch(id, { pamet: [] });
    expect((await smazat(s, cesta, potvrzeni(s.zarizeni()))).statusCode).toBe(409);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('kontroluje index, spárování, předání domů, oddělení a čekající příkaz', async () => {
    const s = await server();
    const pred = s.zarizeni();
    const data = potvrzeni(pred);
    expect((await smazat(s, '/-1', data)).statusCode).toBe(400);
    expect((await smazat(s, '/1', data)).statusCode).toBe(404);
    const overlay = vi.spyOn(faze2, 'overlay');
    for (const pohled of [[{ ...pred, mac: '02:00:00:00:00:72' }], []]) {
      overlay.mockReturnValueOnce(pohled);
      const r = await smazat(s, '/0', data);
      expect([r.statusCode, r.json()]).toEqual([409, { chyba: konflikt }]);
    }
    s.link.zive.set(id, { nepotvrzeno: 'ota' });
    expect((await smazat(s, '', data)).json().chyba).toContain('předchozí příkaz');
    s.link.zive.clear();
    s.store.patch(id, { oddeleni: 'EKG' });
    expect((await smazat(s, '', data)).statusCode).toBe(409);
    expect(s.zarizeni()).toEqual({ ...pred, oddeleni: 'EKG' });
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('po změně návštěvy zachová i seznam se stejným obsahem', async () => {
    const s = await server();
    const pred = s.zarizeni();
    const data = potvrzeni(pred);
    const navsteva = s.navstevy.vydat({
      zarizeni: id, nazev_zarizeni: pred.nazev, oddeleni: pred.oddeleni, umisteni: pred.umisteni, jazyk: pred.jazyk,
      dite_jmeno: pred.CHILD_NAME, dite_vek: pred.CHILD_AGE, vysetreni: pred.PROCEDURE,
    }).id;
    const r = await smazat(s, '/0', data);
    expect(r.statusCode).toBe(409);
    expect(r.json().chyba).toContain('Návštěva se mezitím změnila');
    expect((await smazat(s, '', { ...data, navsteva })).json()).toEqual({ chyba: konflikt });
    expect(s.zarizeni()).toEqual(pred);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('ve vývoji dovolí připravit prázdnou paměť, ale nelze ji přes PUT přepsat ani vymazat', async () => {
    const s = await server(true);
    const upravit = (payload: object) => s.app.inject({ method: 'PUT', url, headers: s.spravce, payload });
    const fakta = ['První', 'Druhý'];
    expect((await upravit({ pamet: fakta })).statusCode).toBe(200);
    const pred = s.zarizeni();
    for (const pamet of [[], ['Druhý'], ['Nový']]) {
      expect((await upravit({ pamet, poznamka: 'Změna' })).statusCode).toBe(409);
      expect((await upravit({ navsteva: null, pamet, pred_zmenou: predZmenou(pred, { pamet: fakta }) })).statusCode).toBe(409);
    }
    expect(s.zarizeni()).toEqual(pred);
    expect(s.ucty.zaznamy).toHaveLength(1);
  });
});

describe('Potvrzení vrácení medvídka', () => {
  const id = 'hugo-01';
  const url = '/api/zarizeni/' + id + '/';
  const konflikt = { chyba: 'Údaje pro vrácení se změnily. Zkontrolujte medvídka a návštěvu znovu.' };
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('váže potvrzení k medvídkovi, místu, návštěvě a dítěti, nikoli k živému stavu či poznámce', async () => {
    const s = await server();
    const d = s.zarizeni();
    const revize = revizeVraceni(d, null);
    expect(revize).toMatch(/^[a-f0-9]{64}$/);
    expect(revizeVraceni({ ...d, stav: 'online', posledni_aktivita: 'novější', VOICE_SPEED: 1.1, poznamka: 'Jiná' }, null)).toBe(revize);
    expect(revizeVraceni(d, '00000000-0000-4000-8000-000000000001')).not.toBe(revize);
    for (const zmena of [
      { id: 'hugo-02' }, { mac: '' }, { oddeleni: 'EKG' }, { nazev: 'Jiný' }, { umisteni: 'Jinde' },
      { CHILD_NAME: 'Ola' }, { CHILD_AGE: '7' },
    ]) expect(revizeVraceni({ ...d, ...zmena }, null)).not.toBe(revize);
  });

  it.each(['vratit', 'nove-dite'])('%s vyžaduje v provozu výslovné null a revizi i bez párování', async (cesta) => {
    const s = await server();
    vi.stubEnv('NODE_ENV', 'production');
    s.link.sparovane.clear();
    vi.spyOn(faze2, 'overlay').mockImplementation((ds) => ds.map((d) => ({ ...d, mac: '' })));
    const potvrzeni = potvrzeniVraceni(s);
    expect(potvrzeni.navsteva).toBeNull();
    expect(potvrzeni.revize_vraceni).toBe(revizeVraceni({ ...s.zarizeni(), mac: '' }, null));
    const pred = fs.readFileSync(s.soubory.devices, 'utf8');
    const zachytit = vi.spyOn(uceniHook, 'zachytit');
    const pripravit = vi.spyOn(s.link, 'pripravitVraceni');
    const chybi = await post(s, url + cesta, { revize_vraceni: potvrzeni.revize_vraceni });
    expect(chybi.statusCode).toBe(409);
    expect(chybi.json().chyba).toContain('Návštěva se mezitím změnila');
    for (const revize_vraceni of [undefined, null, 123, '', '0'.repeat(64), revizeVraceni(s.zarizeni(), null)]) {
      const r = await post(s, url + cesta, { navsteva: null, revize_vraceni });
      expect([r.statusCode, r.json()]).toEqual([409, konflikt]);
    }
    expect(zachytit).not.toHaveBeenCalled();
    expect(pripravit).not.toHaveBeenCalled();
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.historie).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(pred);
    const r = await post(s, url + cesta, potvrzeni);
    expect(r.statusCode).toBe(200);
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', pamet: [] });
    expect(s.link.prikazy).toEqual([[id, { prikaz: 'vratit' }]]);
    expect(zachytit).toHaveBeenCalledTimes(1);
    expect(pripravit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([r.json(), s.historie, s.ucty.zaznamy, fs.readFileSync(s.soubory.devices, 'utf8')]))
      .not.toContain(potvrzeni.revize_vraceni);
  });

  it.each(['vratit', 'nove-dite'])('%s ověří místnost při zápisu i při stejné probíhající návštěvě', async (cesta) => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    expect((await post(s, url + 'vydat', vybrane(s))).statusCode).toBe(200);
    const potvrzeni = potvrzeniVraceni(s);
    expect(potvrzeni.navsteva).toBe(s.navstevy.aktivni(id)!.id);
    const pred = s.zarizeni();
    const presun = fs.readFileSync(s.soubory.devices, 'utf8').replace(pred.umisteni, 'Pokoj 7');
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      fs.writeFileSync(s.soubory.devices, presun);
      return patch(klic, zmena);
    });
    const zachytit = vi.spyOn(uceniHook, 'zachytit');
    const pripravit = vi.spyOn(s.link, 'pripravitVraceni');
    const pocet = s.historie.length;
    const r = await post(s, url + cesta, potvrzeni);
    expect([r.statusCode, r.json()]).toEqual([409, konflikt]);
    expect(s.zarizeni()).toEqual({ ...pred, umisteni: 'Pokoj 7' });
    expect(s.navstevy.aktivni(id)?.id).toBe(potvrzeni.navsteva);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toBe(presun);
    expect(zachytit).not.toHaveBeenCalled();
    expect(pripravit).not.toHaveBeenCalled();
    expect(s.volaniFaze2).toHaveLength(1);
    expect(s.link.prikazy).toHaveLength(1);
    expect(s.ucty.zaznamy.map((z) => z.akce)).toEqual(['vydat']);
    expect(s.historie).toHaveLength(pocet);
    const aktualni = potvrzeniVraceni(s);
    s.store.patch(id, { poznamka: 'Nezávislá poznámka' });
    s.link.pripojene.clear();
    s.link.zive.set(id, { nepotvrzeno: 'vydat' });
    expect((await post(s, url + cesta, aktualni)).statusCode).toBe(200);
    expect(s.navstevy.aktivni(id)).toBeUndefined();
    expect(s.link.prikazy.at(-1)).toEqual([id, { prikaz: 'vratit' }]);
  });

  it.each(['párování', 'rezervace', 'dítě'])('odmítne staré potvrzení při změně během ukládání (%s)', async (co) => {
    const s = await server();
    vi.stubEnv('NODE_ENV', 'production');
    const potvrzeni = potvrzeniVraceni(s);
    const pred = s.zarizeni();
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      if (co === 'párování') vi.spyOn(faze2, 'overlay').mockImplementation((ds) => ds.map((d) => ({ ...d, mac: '02:00:00:00:00:72' })));
      if (co === 'rezervace') vi.spyOn(faze2, 'overlay').mockReturnValue([]);
      if (co === 'dítě') patch(klic, { CHILD_NAME: 'Ola' });
      return patch(klic, zmena);
    });
    const zachytit = vi.spyOn(uceniHook, 'zachytit');
    const pripravit = vi.spyOn(s.link, 'pripravitVraceni');
    const r = await post(s, url + 'vratit', potvrzeni);
    expect([r.statusCode, r.json()]).toEqual([409, konflikt]);
    expect(zachytit).not.toHaveBeenCalled();
    expect(pripravit).not.toHaveBeenCalled();
    expect(s.zarizeni()).toEqual(co === 'dítě' ? { ...pred, CHILD_NAME: 'Ola' } : pred);
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('ve vývoji dovolí revizi vynechat, ale předanou revizi vždy ověří', async () => {
    const s = await server();
    const pred = potvrzeniVraceni(s);
    s.store.patch(id, { CHILD_AGE: '8' });
    expect((await post(s, url + 'vratit', pred)).json()).toEqual(konflikt);
    expect(s.zarizeni().CHILD_AGE).toBe('8');
    expect((await post(s, url + 'vratit', { navsteva: null })).statusCode).toBe(200);
  });
});

describe('Cíl předání při souběžných změnách', () => {
  const id = 'hugo-01';
  const url = '/api/zarizeni/' + id + '/';
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('v provozu vyžaduje celý výběr z přehledu a neposílá ho medvídkovi ani do knihy', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    const pred = s.zarizeni();
    const cil = { ...cilPredani(pred), mac: '02:00:00:00:00:73' };
    vi.spyOn(faze2, 'overlay').mockImplementation((seznam) => seznam.map((d) => ({ ...d, mac: cil.mac })));
    for (const zmena of [
      VYDAT, vybrane(s), { ...VYDAT, cil: { ...cil, oddeleni: 'EKG' } },
      { ...VYDAT, cil: { ...cil, nazev: 'Bruno II' } },
      { ...VYDAT, umisteni: undefined, cil: { ...cil, umisteni: 'Pokoj 7' } },
    ]) {
      const r = await post(s, url + 'vydat', zmena);
      expect(r.statusCode).toBe(409);
      expect(r.json().chyba).toContain('vyberte medvídka znovu');
      expect(r.body).not.toContain(cil.mac);
      expect(r.body).not.toMatch(/Bruno|Pokoj 7|pokoj 1/);
    }
    for (const spatny of [
      { ...cil, id }, { mac: cil.mac, oddeleni: cil.oddeleni }, { ...cil, mac: 'x'.repeat(18) },
      { ...cil, nazev: '' }, { ...cil, umisteni: undefined }, { ...cil, umisteni: 'x'.repeat(81) },
    ]) {
      expect((await post(s, url + 'vydat', { ...VYDAT, cil: spatny })).statusCode).toBe(400);
    }
    expect(s.zarizeni()).toEqual(pred);
    expect(s.historie).toEqual([]);
    expect(s.navstevy.vse()).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.link.prikazy).toEqual([]);
    const r = await post(s, url + 'vydat', { ...VYDAT, cil });
    expect([r.statusCode, r.json()]).toEqual([200, { ok: true, zprava: '', odlozeno: false }]);
    expect(s.link.prikazy).toHaveLength(1);
    expect(s.link.prikazy[0][1]).not.toHaveProperty('cil');
    expect(JSON.stringify([s.link.prikazy, s.navstevy.vse(), s.ucty.zaznamy, s.historie])).not.toContain(cil.mac);
    expect(s.zarizeni().mac).toBe(pred.mac);
    expect(s.zarizeni().umisteni).toBe(VYDAT.umisteni);
    expect(s.navstevy.aktivni(id)).toMatchObject({ nazev_zarizeni: cil.nazev, umisteni: VYDAT.umisteni });
  });

  it('ve vývoji ověří úplnost i shodu cíle, prázdnou místnost přijme a dovolí změnit', async () => {
    const s = await server(true);
    s.store.patch(id, { umisteni: '' });
    const { cil } = vybrane(s);
    expect((await post(s, url + 'vydat', { ...VYDAT, cil: { ...cil, umisteni: undefined } })).statusCode).toBe(400);
    expect((await post(s, url + 'vydat', { ...VYDAT, cil: { ...cil, nazev: 'Jiný' } })).statusCode).toBe(409);
    expect((await post(s, url + 'vydat', { ...VYDAT, cil })).statusCode).toBe(200);
    expect(s.zarizeni().umisteni).toBe(VYDAT.umisteni);
    expect(s.link.prikazy).toHaveLength(1);
  });

  it.each(['párování', 'domov', 'obsazení', 'oddělení', 'název', 'místnost', 'hovor', 'aktualizace'])('při zápisu se změní %s a návštěva dál čeká', async (co) => {
    const s = await server(true);
    s.link.pripojene.add(id);
    const navsteva = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', oddeleni: 'Odběry', vysetreni: 'uzv' }).id;
    const vyber = { ...vybrane(s), navsteva };
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      if (co === 'párování') vi.spyOn(faze2, 'overlay').mockImplementation((ds) => ds.map((d) => ({ ...d, mac: '' })));
      if (co === 'domov') vi.spyOn(faze2, 'overlay').mockReturnValue([]);
      if (co === 'obsazení') patch(klic, { CHILD_NAME: 'Ema' });
      if (co === 'oddělení') patch(klic, { oddeleni: 'EKG' });
      if (co === 'název') patch(klic, { nazev: 'Bruno II' });
      if (co === 'místnost') patch(klic, { umisteni: 'Pokoj 7' });
      if (co === 'hovor') s.link.zive.set(klic, { v_rozhovoru: true });
      if (co === 'aktualizace') s.link.zive.set(klic, { nepotvrzeno: 'ota' });
      return patch(klic, zmena);
    });
    const r = await post(s, url + 'vydat', vyber);
    expect(r.statusCode).toBe(409);
    expect(s.navstevy.podleId(navsteva)?.stav).toBe('ceka');
    expect(s.zarizeni().CHILD_NAME).toBe(co === 'obsazení' ? 'Ema' : '');
    if (co === 'název') expect(s.zarizeni().nazev).toBe('Bruno II');
    if (co === 'místnost') expect(s.zarizeni().umisteni).toBe('Pokoj 7');
    expect(s.ucty.zaznamy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.link.prikazy).toEqual([]);
  });

  it('ve vývoji bez cíle a nové místnosti převezme údaje z posledního načtení YAML', async () => {
    const s = await server(true);
    const vyber = { ...VYDAT, umisteni: undefined };
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      patch(klic, { nazev: 'Bruno II', umisteni: 'Pokoj 7' });
      return patch(klic, zmena);
    });
    const r = await post(s, url + 'vydat', vyber);
    expect(r.json()).toMatchObject({ ok: true, odlozeno: true });
    expect(s.navstevy.aktivni(id)).toMatchObject({ nazev_zarizeni: 'Bruno II', umisteni: 'Pokoj 7' });
  });

  it('při nečitelném souboru zařízení neodešle pokyn podle posledních známých údajů', async () => {
    const s = await server();
    s.link.pripojene.add(id);
    s.zarizeni();
    fs.appendFileSync(s.soubory.devices, '  - [rozbité\n');
    const r = await post(s, url + 'rict', { text: 'Zkušební zpráva', hlas: 'sestra', navsteva: null });
    expect(r.statusCode).toBe(409);
    expect(s.link.prikazy).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('po změně návštěvy při posledním načtení nezahájí vrácení ani smazání paměti', async () => {
    const s = await server(true);
    await post(s, url + 'vydat', vybrane(s));
    const pred = s.zarizeni();
    const navsteva = s.navstevy.aktivni(id)!.id;
    const pripravit = vi.spyOn(s.link, 'pripravitVraceni');
    const zachytit = vi.spyOn(uceniHook, 'zachytit');
    const patch = s.store.patch.bind(s.store);
    vi.spyOn(s.store, 'patch').mockImplementationOnce((klic, zmena) => {
      s.navstevy.ukoncit(klic);
      return patch(klic, zmena);
    });
    const r = await post(s, url + 'vratit', { navsteva });
    expect(r.statusCode).toBe(409);
    expect(r.json().chyba).toContain('Návštěva se mezitím změnila');
    expect(pripravit).not.toHaveBeenCalled();
    expect(zachytit).not.toHaveBeenCalled();
    expect(s.zarizeni()).toEqual(pred);
    expect(s.link.prikazy).toHaveLength(1);
    expect(s.ucty.zaznamy.map((z) => z.akce)).toEqual(['vydat']);
  });

  it.each(['párování', 'relace', 'návštěva', 'název', 'místnost', 'místnost v knize'])('po zápisu se změní %s, Centrum nepošle profil a vrátí nejistý výsledek', async (co) => {
    const s = await server(true);
    s.link.pripojene.add(id);
    const vydat = s.navstevy.vydat.bind(s.navstevy);
    vi.spyOn(s.navstevy, 'vydat').mockImplementationOnce((...args) => {
      const n = vydat(...args);
      queueMicrotask(() => {
        if (co === 'párování') vi.spyOn(faze2, 'overlay').mockImplementation((ds) => ds.map((d) => ({ ...d, mac: '' })));
        if (co === 'relace') s.ucty.sluzba.relace.ukoncit(s.sestra.cookie.split('=')[1]);
        if (co === 'návštěva') s.navstevy.ukoncit(id);
        if (co === 'název') s.store.patch(id, { nazev: 'Bruno II' });
        if (co === 'místnost') s.store.patch(id, { umisteni: 'Pokoj 7' });
        if (co === 'místnost v knize') s.navstevy.upravit(id, { umisteni: 'Pokoj 7' });
      });
      return n;
    });
    const r = await post(s, url + 'vydat', { ...vybrane(s), kontext: 'Zkušební profil' });
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain('Zkušební profil');
    expect(s.zarizeni().CHILD_NAME).toBe('Ola');
    expect(s.volaniFaze2).toHaveLength(1);
    expect(s.link.prikazy).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it.each(['vratit', 'nove-dite'])('%s připraví trvalé smazání před uvolněním a dokončí je po vypršení relace', async (cesta) => {
    const s = await server();
    const kroky: string[] = [];
    vi.spyOn(uceniHook, 'zachytit').mockImplementation(() => { kroky.push('zachytit'); });
    s.link.pripravitVraceni = () => {
      kroky.push('připravit');
      expect(s.store.requireDevice(id).CHILD_NAME).toBe('Ema');
      expect(fs.readFileSync(s.soubory.devices, 'utf8')).toContain('CHILD_NAME: Ema');
      s.link.zive.set(id, { nepotvrzeno: 'vratit' });
      queueMicrotask(() => s.ucty.sluzba.relace.ukoncit(s.sestra.cookie.split('=')[1]));
    };
    const r = await post(s, url + cesta, { navsteva: null });
    expect(r.statusCode).toBe(503);
    expect(kroky).toEqual(['zachytit', 'připravit']);
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: '', pamet: [] });
    expect(s.volaniFaze2).toEqual([['noveDite', id, 0]]);
    expect(s.link.prikazy).toEqual([[id, { prikaz: 'vratit' }]]);
  });

  it('trvalé smazání po novém spárování nepřesměruje na jiného medvídka', async () => {
    const s = await server();
    s.link.pripravitVraceni = () => {
      queueMicrotask(() => {
        vi.spyOn(faze2, 'overlay').mockImplementation((ds) => ds.map((d) => ({ ...d, mac: '02:00:00:00:00:73' })));
      });
    };
    expect((await post(s, url + 'vratit', { navsteva: null })).statusCode).toBe(503);
    expect(s.link.prikazy).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });
});

describe('Vydat dítěti', () => {
  it('dokud připojený medvídek nepotvrdí klid mimo rozhovor, návštěva dál čeká', async () => {
    const s = await server(true);
    const id = 'hugo-01';
    const navsteva = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', oddeleni: 'Odběry', vysetreni: 'uzv' }).id;
    s.link.pripojene.add(id);
    for (const stav of [null, 'start', 'wifi', 'chyba', 'mluví', 'přemýšlí', 'poslouchá', 'klid'] as const) {
      s.link.zive.set(id, { stav, v_rozhovoru: stav === 'klid' });
      const r = await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva });
      expect(r.statusCode).toBe(409);
      expect(r.json().chyba).toContain('v klidu');
    }
    expect(s.navstevy.podleId(navsteva)?.stav).toBe('ceka');
    expect(s.zarizeni().CHILD_NAME).toBe('');
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    s.link.zive.clear();
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva })).statusCode).toBe(200);
  });

  it('v ostrém provozu nové vydání vyžaduje spojení, vrácení lze uložit i po výpadku', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    try {
      for (const id of ['hugo-01', 'hugo-02']) {
        expect((await post(s, '/api/zarizeni/' + id + '/vydat', vybrane(s, id))).statusCode).toBe(409);
      }
      expect(s.link.prikazy).toEqual([]);
      s.link.pripojene.add('hugo-01');
      expect((await post(s, '/api/zarizeni/hugo-01/vydat', vybrane(s))).statusCode).toBe(200);
      const potvrzeni = potvrzeniVraceni(s);
      s.link.pripojene.clear();
      expect((await post(s, '/api/zarizeni/hugo-01/vratit', potvrzeni)).json()).toMatchObject({ ok: true, odlozeno: true });
      expect(s.zarizeni().CHILD_NAME).toBe('');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('uloží dítě do yaml, vyčistí předchozí přepisy a pošle vydat', async () => {
    const s = await server(true);
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect([r.statusCode, r.json()]).toEqual([200, { ok: true, zprava: '', odlozeno: false }]);
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'Ola', CHILD_AGE: '7', PROCEDURE: 'uzv', umisteni: 'Sonografie 2', pamet: [] });
    expect(s.volaniFaze2).toEqual([['noveDite', 'hugo-01', 0]]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vydat', jmeno: 'Ola', vek: '7', vysetreni: 'uzv', zacit: true, jazyk: 'cs', pas: false }]]);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toContain('# Ručně psaný soubor');
  });

  it('PAS (autismus): uloží se u medvídka, jde ve „vydat“ a Odepnout pacienta ho vypne', async () => {
    const s = await server(true);
    s.link.pripojene.add('hugo-01');
    await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, pas: true });
    expect(s.zarizeni().pas).toBe(true);
    expect(s.link.prikazy[0]?.[1]).toMatchObject({ prikaz: 'vydat', pas: true });
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, pas: 'ano' })).statusCode).toBe(400);
    await post(s, '/api/zarizeni/hugo-01/vratit');
    expect(s.zarizeni().pas).toBe(false);
  });

  it('vydání k čekající návštěvě: dítě z IRIS vybrané při založení návštěvy jde do návštěvy i bez fhir_patient v těle', async () => {
    const s = await server(true);
    s.link.pripojene.add('hugo-01');
    const oddeleni = s.zarizeni().oddeleni;
    const n = s.navstevy.naplanovat({ jmeno: 'Ema', vek: '5', vysetreni: 'uzv', oddeleni, fhir_patient: '2665' });
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jmeno: 'Ema', vek: '5', navsteva: n.id });
    expect(r.statusCode).toBe(200);
    expect(s.navstevy.podleId(n.id)).toMatchObject({ stav: 'probiha', zarizeni: 'hugo-01', fhir_patient: '2665' });
    await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: n.id });
    const m = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', vysetreni: 'uzv', oddeleni, fhir_patient: '2665' });
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva: m.id, fhir_patient: '2669' })).statusCode).toBe(409);
    expect(s.navstevy.podleId(m.id)).toMatchObject({ stav: 'ceka', fhir_patient: '2665' });
  });

  it('nepřipojí plán jinému dítěti, na jiném oddělení ani po uzavření', async () => {
    const s = await server(true);
    const { id } = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', vysetreni: 'uzv', oddeleni: 'Odběry' });
    const vydat = (data: object = {}, zarizeni = 'hugo-01', headers = s.sestra) =>
      post(s, '/api/zarizeni/' + zarizeni + '/vydat', { ...VYDAT, navsteva: id, ...data }, headers);
    for (const zmena of [{ jmeno: 'Ema' }, { vek: '5' }, { vysetreni: 'ekg' }, { fhir_patient: '2665' }]) {
      expect((await vydat(zmena)).statusCode).toBe(409);
    }
    expect((await vydat({}, 'hugo-02', s.spravce)).statusCode).toBe(409);
    expect((await vydat({}, 'hugo-02', s.ucty.hlavicky('sestra', ['EKG']))).statusCode).toBe(403);
    s.navstevy.uzavrit(id);
    expect((await vydat()).statusCode).toBe(409);
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.zarizeni().CHILD_NAME).toBe('');
  });

  it('nedovolí přepsat starší údaje, aktivní návštěvu ani vrátit jiné dítě', async () => {
    const s = await server();
    const vydat = () => post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect((await vydat()).statusCode).toBe(409);
    expect(s.zarizeni().CHILD_NAME).toBe('Ema');
    expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: null })).statusCode).toBe(200);
    expect((await vydat()).statusCode).toBe(200);
    const n = s.navstevy.aktivni('hugo-01')!;
    expect((await vydat()).statusCode).toBe(409);
    expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: n.id })).statusCode).toBe(200);
    expect((await vydat()).statusCode).toBe(200);
    for (const navsteva of [null, n.id]) {
      expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva })).statusCode).toBe(409);
    }
    expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: 'x' })).statusCode).toBe(400);
    expect(s.navstevy.aktivni('hugo-01')!.id).not.toBe(n.id);
    expect(s.zarizeni().CHILD_NAME).toBe('Ola');
    expect(s.link.prikazy).toHaveLength(4);
  });

  it('při chybě zápisu návštěvy obnoví původní konfiguraci a nic nepošle', async () => {
    const s = await server(true);
    const pred = s.zarizeni();
    s.navstevy.vydat = () => { throw new Error('Zápis selhal.'); };
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect(r.statusCode).toBe(500);
    expect(s.zarizeni()).toEqual(pred);
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('po vydání propojené návštěvy chrání dítě i přesun na jiné oddělení', async () => {
    const s = await server(true);
    const { id } = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', vysetreni: 'uzv', oddeleni: 'Odběry' });
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva: id })).statusCode).toBe(200);
    for (const payload of [{ CHILD_NAME: 'Ema' }, { oddeleni: 'EKG' }, { CHILD_AGE: '8' }, { PROCEDURE: 'ekg' }]) {
      const r = await s.app.inject({ method: 'PUT', url: '/api/zarizeni/hugo-01', headers: s.spravce, payload });
      expect(r.statusCode).toBe(409);
    }
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'Ola', oddeleni: 'Odběry' });
    expect(s.navstevy.podleId(id)).toMatchObject({ dite_jmeno: 'Ola', oddeleni: 'Odběry' });
  });

  it.each([
    ['offline', (s: TestovaciServer) => { s.link.pripojene.clear(); }, /^Medvídek je odpojený\. Údaje jsou uložené a pošlou se po připojení\.$/],
    ['neodpověděl', (s: TestovaciServer) => { s.link.pripojene.add('hugo-01'); s.link.odpoved = { ok: false, zprava: 'Medvídek neodpověděl.' }; }, /^Medvídek příkaz zatím nepotvrdil\..*po připojení\.$/],
  ])('medvídek %s → uloženo a odloženo (ok, ať UI neukáže chybu)', async (_n, nastav, zprava) => {
    const s = await server(true);
    nastav(s);
    const r = (await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT)).json();
    expect(r).toMatchObject({ ok: true, odlozeno: true });
    expect(r.zprava).toMatch(zprava);
    expect(s.zarizeni().CHILD_NAME).toBe('Ola');
  });

  it('nespárované zařízení: údaje se uloží a odpověď to řekne', async () => {
    const s = await server();
    const r = (await post(s, '/api/zarizeni/hugo-02/vydat', VYDAT)).json();
    expect(r).toMatchObject({ ok: true, odlozeno: true });
    expect(r.zprava).toMatch(/spárovan/);
  });

  it('špatné údaje 400 česky, neznámé zařízení 404, rozbitý yaml 409 bez mazání dat', async () => {
    const s = await server();
    for (const telo of [{ ...VYDAT, jmeno: 'x'.repeat(41) }, { ...VYDAT, vek: '40' }, { ...VYDAT, vysetreni: 'rtg' }, { jmeno: 'A' }]) {
      const r = await post(s, '/api/zarizeni/hugo-01/vydat', telo);
      expect(r.statusCode).toBe(400);
      expect(r.json().chyba).toBeTruthy();
    }
    expect((await post(s, '/api/zarizeni/hugo-09/vydat', VYDAT)).statusCode).toBe(404);
    fs.appendFileSync(s.soubory.devices, '  - [rozbité\n');
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT)).statusCode).toBe(409);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.link.prikazy).toEqual([]);
  });
});

describe('Vrátit', () => {
  it('smaže jméno, věk a paměť (obnoví výchozí vyšetření), data fáze 2 a pošle vratit', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vratit');
    expect(r.json()).toEqual({ ok: true, zprava: '', odlozeno: false });
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', pamet: [], PROCEDURE: s.store.getSettings().vychozi.PROCEDURE });
    expect(s.volaniFaze2).toEqual([['noveDite', 'hugo-01', 0]]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vratit' }]]);
  });

  it('offline → odloženo; příkaz jde přes link, který si smazání paměti zapamatuje', async () => {
    const s = await server();
    expect((await post(s, '/api/zarizeni/hugo-01/vratit')).json()).toMatchObject({ ok: true, odlozeno: true });
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vratit' }]]);
  });

  it('starší „Nové dítě" dělá totéž a medvídkovi taky smaže paměť', async () => {
    const s = await server();
    const r = await post(s, '/api/zarizeni/hugo-01/nove-dite');
    expect(r.json()).toMatchObject({ id: 'hugo-01', CHILD_NAME: '' });
    expect(s.volaniFaze2).toEqual([['noveDite', 'hugo-01', 0]]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vratit' }]]);
  });
});

describe('jednoduché příkazy', () => {
  it('najít, začít, ukončit a hlasitost smí sestra', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    for (const telo of [{ prikaz: 'najit' }, { prikaz: 'zacit' }, { prikaz: 'ukoncit' }, { prikaz: 'hlasitost', hodnota: 55 }]) {
      expect((await post(s, '/api/zarizeni/hugo-01/prikaz', telo)).json()).toEqual({ ok: true, zprava: '' });
    }
    expect(s.link.prikazy.map(([, p]) => p)).toEqual([{ prikaz: 'najit' }, { prikaz: 'zacit' }, { prikaz: 'ukoncit' }, { prikaz: 'hlasitost', hodnota: 55 }]);
  });

  it('restart jen správce; offline 409; odmítnutí medvídkem se vrátí; nesmysl 400', async () => {
    const s = await server();
    const offline = await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'najit' });
    expect([offline.statusCode, offline.json().chyba]).toEqual([409, 'Medvídek je odpojený.']);
    expect(s.link.prikazy).toEqual([]);
    s.link.pripojene.add('hugo-01');
    expect((await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }, s.spravce)).statusCode).toBe(200);
    s.link.odpoved = { ok: false, zprava: 'rozhovor už běží' };
    expect((await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'zacit' })).json()).toEqual({ ok: false, zprava: 'rozhovor už běží' });
    for (const telo of [{ prikaz: 'vydat' }, { prikaz: 'odparovat' }, { prikaz: 'ota', url: 'http://x' }, { prikaz: 'hlasitost' }, { prikaz: 'hlasitost', hodnota: 101 }, {}]) {
      expect((await post(s, '/api/zarizeni/hugo-01/prikaz', telo)).statusCode).toBe(400);
    }
    expect((await post(s, '/api/zarizeni/hugo-09/prikaz', { prikaz: 'najit' })).statusCode).toBe(404);
  });

  it('odpojení během restartu vrátí 409 bez zápisu do činností', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    s.link.odpoved = { ok: false, zprava: 'Medvídek je odpojený.' };
    const r = await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }, s.spravce);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'restart' }]]);
    expect([r.statusCode, r.json().chyba]).toEqual([409, 'Medvídek je odpojený.']);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('restart a hlasitost jdou do záznamu činností, najít ne; offline se nezapíše nic', async () => {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'hlasitost', hodnota: 40 });
    expect(s.ucty.zaznamy).toEqual([]);
    s.link.pripojene.add('hugo-01');
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'najit' });
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'hlasitost', hodnota: 40 });
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }, s.spravce);
    expect(s.ucty.zaznamy.map((z) => [z.akce, z.popis])).toEqual([
      ['nastaveni_zmeneno', expect.stringMatching(/hlasitost 40 %$/)],
      ['nastaveni_zmeneno', expect.stringMatching(/restart$/)],
    ]);
  });

  it('cizí webová stránka příkazy poslat nemůže', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vratit', undefined, { 'sec-fetch-site': 'cross-site', origin: 'http://evil.example' });
    expect(r.statusCode).toBe(403);
    expect(s.link.prikazy).toEqual([]);
  });
});

describe('Ovládání v ostrém provozu patří původní návštěvě', () => {
  const id = 'hugo-01';
  const url = '/api/zarizeni/' + id;
  afterEach(() => vi.unstubAllEnvs());

  it('neprovede příkaz ani změnu údajů z jiné návštěvy po novém vydání téhož medvídka', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    expect((await post(s, url + '/vydat', vybrane(s))).statusCode).toBe(200);
    const potvrzeni = potvrzeniVraceni(s);
    const predchozi = s.navstevy.aktivni(id)!.id;
    expect(potvrzeni.navsteva).toBe(predchozi);
    expect((await post(s, url + '/vratit', potvrzeni)).statusCode).toBe(200);
    expect((await post(s, url + '/vydat', { ...vybrane(s), jmeno: 'Tereza' })).statusCode).toBe(200);
    const nova = s.navstevy.aktivni(id)!.id;
    expect(nova).not.toBe(predchozi);
    const pred = s.zarizeni();
    const pocet = s.link.prikazy.length;
    const cesty: ['POST' | 'PUT' | 'DELETE', string, object][] = [
      ['POST', '/vratit', {}], ['POST', '/nove-dite', {}],
      ['POST', '/vratit', { revize_vraceni: potvrzeni.revize_vraceni }], ['POST', '/nove-dite', { revize_vraceni: 123 }],
      ['POST', '/prikaz', { prikaz: 'zacit' }], ['POST', '/prikaz', { prikaz: 'hlasitost', hodnota: 19 }],
      ['POST', '/faze', { faze: 'priprava' }], ['POST', '/souhrn', {}], ['POST', '/jazyk', { jazyk: 'uk' }],
      ['POST', '/rict', { text: 'Návrh pro první dítě', hlas: 'sestra' }], ['POST', '/kontext', { text: 'Původní profil' }],
      ['DELETE', '/pamet', {}], ['DELETE', '/pamet/0', {}], ['PUT', '', { umisteni: 'Jiný pokoj' }],
      ['PUT', '', { umisteni: 'Jiný pokoj', pred_zmenou: predZmenou(pred, { umisteni: 'Původní pokoj' }) }],
    ];
    for (const [method, cesta, telo] of cesty) {
      for (const navsteva of [undefined, null, predchozi]) {
        const payload = { ...telo, navsteva };
        const r = await s.app.inject({ method, url: url + cesta, payload, headers: s.sestra });
        expect(r.statusCode, method + ' ' + cesta + ' ' + r.payload).toBe(409);
        expect(r.json().chyba).toContain('Návštěva se mezitím změnila');
        expect(r.payload).not.toContain('Tereza');
      }
    }
    expect(s.navstevy.aktivni(id)?.id).toBe(nova);
    expect(s.zarizeni()).toEqual(pred);
    expect(s.link.prikazy).toHaveLength(pocet);
    expect(s.link.configy).toEqual([]);

    expect((await post(s, url + '/rict', { navsteva: nova, text: 'Ahoj', hlas: 'sestra' })).statusCode).toBe(200);
    expect((await post(s, url + '/prikaz', { navsteva: nova, prikaz: 'hlasitost', hodnota: 44 })).statusCode).toBe(200);
    expect(s.link.prikazy.slice(-2)).toEqual([
      [id, { prikaz: 'rict', text: 'Ahoj', hlas: 'sestra' }], [id, { prikaz: 'hlasitost', hodnota: 44 }],
    ]);
    expect((await post(s, url + '/kontext', { navsteva: nova, text: 'Pohádka o lišce.' })).statusCode).toBe(200);
    expect(s.link.configy).toEqual([[id, { kontext: 'Pohádka o lišce.' }]]);
  });

  it('nelze obejít vydání úpravou nastavení nebo odstranit přiřazeného medvídka', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    const upravit = (payload: object) => s.app.inject({ method: 'PUT', url, payload, headers: s.spravce });
    for (const zmena of [{ CHILD_NAME: 'Petr' }, { CHILD_AGE: '5' }, { pas: true }, { pamet: ['Tajné'] }, { mac: '01:02:03:04:05:06' }]) {
      const r = await upravit({ ...zmena, navsteva: null });
      expect(r.statusCode).toBe(409);
      expect(r.json().chyba).toContain('mac' in zmena ? 'při párování' : 'při vydání');
    }
    const pred = s.zarizeni();
    const pred_zmenou = predZmenou(pred, { umisteni: pred.umisteni });
    expect((await upravit({ umisteni: 'Jiná ordinace', navsteva: null, pred_zmenou })).statusCode).toBe(200);
    expect(s.zarizeni()).not.toHaveProperty('navsteva');
    expect(s.zarizeni()).not.toHaveProperty('pred_zmenou');
    expect((await post(s, url + '/vydat', vybrane(s))).statusCode).toBe(200);
    const navsteva = s.navstevy.aktivni(id)!.id;
    const postup = await upravit({ navsteva, PROCEDURE: 'ekg' });
    expect(postup.statusCode).toBe(409);
    expect(postup.json().chyba).toContain('při vydání');
    expect((await s.app.inject({ method: 'DELETE', url, headers: s.spravce })).statusCode).toBe(409);
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'Ola', PROCEDURE: 'uzv' });
    expect(s.navstevy.aktivni(id)?.id).toBe(navsteva);
  });

  it('při chybě zápisu pokynu k vrácení neuvolní medvídka ani neuzavře návštěvu', async () => {
    const s = await server(true);
    s.link.pripojene.add(id);
    expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(200);
    const navsteva = s.navstevy.aktivni(id)!.id;
    const pred = s.zarizeni();
    s.link.pripravitVraceni = () => { throw new Error('Zápis není možný'); };
    for (const cesta of ['/vratit', '/nove-dite']) {
      expect((await post(s, url + cesta, { navsteva })).statusCode).toBe(500);
      expect(s.zarizeni()).toEqual(pred);
      expect(s.navstevy.aktivni(id)?.id).toBe(navsteva);
    }
    expect(s.link.prikazy).toHaveLength(1);
  });

  it('po neověřeném smazání paměti čeká i při hlášeném klidu, nové vydání dovolí až po potvrzení', async () => {
    const s = await server(true);
    s.link.pripojene.add(id);
    for (const nepotvrzeno of ['vratit', 'vydat', 'odparovat'] as const) {
      s.link.zive.set(id, { stav: 'klid', nepotvrzeno });
      expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(409);
      expect((await post(s, url + '/rict', { navsteva: null, text: 'Ahoj', hlas: 'hugo' })).statusCode).toBe(409);
      expect((await s.app.inject({ method: 'DELETE', url, headers: s.spravce })).statusCode).toBe(409);
      expect(s.navstevy.aktivni(id)).toBeUndefined();
      expect(s.link.prikazy).toEqual([]);
    }
    s.link.zive.clear();
    expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(200);
  });
});
