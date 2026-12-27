import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { cilPredani } from '../../shared/predani.js';
import { UctyDomova } from '../domov/ucty.js';
import { revizeNastaveni } from '../storage/revizeNastaveni.js';
import { pouzitUcty } from '../ucty/pristup.js';
import { revizeVraceni } from '../ucty/vraceni.js';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const test = vi.hoisted(() => ({ historie: '', tajne: {} as Record<string, string> }));
vi.mock('../secrets.js', async (puvodni) => ({
  ...await puvodni<typeof import('../secrets.js')>(),
  readSecrets: () => test.tajne,
}));
vi.mock('../paths.js', async (puvodni) => ({
  ...await puvodni<typeof import('../paths.js')>(),
  get HISTORIE_LOG() { return test.historie; },
}));

let s: TestovaciServer;
beforeEach(async () => {
  vi.stubEnv('NODE_ENV', 'production');
  test.tajne = {};
  s = await testovaciServer({ volny: true });
  test.historie = path.join(s.dir, 'historie.log');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await s.app.close();
  pouzitUcty(undefined);
  fs.rmSync(s.dir, { recursive: true, force: true });
  fs.rmSync(path.dirname(s.ucty.soubor), { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const konflikt = { chyba: 'Nastavení se mezitím změnilo. Zkontrolujte aktuální hodnoty.' };
const revize = () => revizeNastaveni(s.store.getSettings());
const hlavicky = (pole: string[], pred = revize()) => ({
  ...s.spravce, 'X-Hugo-Nastaveni': JSON.stringify(Object.fromEntries(pole.map((k) => [k, pred[k]]))),
});
const ulozit = (payload: object, headers: Record<string, string> = hlavicky(Object.keys(payload))) =>
  s.app.inject({ method: 'PUT', url: '/api/nastaveni', headers, payload });

it('vyžaduje přesně revize ukládaných částí a při odmítnutí nezapisuje hodnoty ani revize', async () => {
  const pred = fs.readFileSync(s.soubory.settings, 'utf8');
  const { firmware_slozka, hlasy } = revize();
  const zmena = { firmware_slozka: 'SOUKROME' };
  for (const hodnota of [
    undefined, '', 'chyba', 'null', '[]', '{}', '1', '{"firmware_slozka":null}',
    JSON.stringify({ hlasy }), JSON.stringify({ firmware_slozka, hlasy }),
    JSON.stringify({ firmware_slozka: hlasy }), JSON.stringify({ firmware_slozka: 'SOUKROME' }),
    JSON.stringify({ firmware_slozka: 'A'.repeat(64) }),
    `{"firmware_slozka":"stara","firmware_slozka":"${firmware_slozka}"}`,
    `{"__proto__":"${firmware_slozka}"}`,
  ]) {
    const r = await ulozit(zmena, hodnota === undefined ? s.spravce : { ...s.spravce, 'X-Hugo-Nastaveni': hodnota });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual(konflikt);
  }
  const chybi = await ulozit({ ...zmena, hlasy: [] }, hlavicky(['firmware_slozka']));
  expect(chybi.statusCode).toBe(409);
  expect(chybi.json()).toEqual(konflikt);
  expect(fs.readFileSync(s.soubory.settings, 'utf8')).toBe(pred);
  expect(s.historie).toEqual([]);
  expect(s.ucty.zaznamy).toEqual([]);
});

it('chyba mapy hlasů ani adresy ntfy nevrátí název oddělení nebo zadané hodnoty', async () => {
  for (const zmena of [
    { hlas_oddeleni: { SOUKROME: { voice_id: 'kratke', rychlost: 1 } } },
    { hlas_oddeleni: { SOUKROME: { voice_id: 'kratke', rychlost: 5 } } },
    { upozorneni: { ntfy_zapnuto: true, ntfy_server: 'https://example.test/?tema=SOUKROME' } },
  ]) {
    const r = await ulozit(zmena);
    expect(r.statusCode).toBe(400);
    expect(r.body).not.toMatch(/SOUKROME|kratke|example\.test/);
  }
  expect(s.historie).toEqual([]);
  expect(s.ucty.zaznamy).toEqual([]);
});

it('ze dvou souběžných zápisů jedné části uspěje jen první, jinou část lze dál uložit', async () => {
  const pred = revize();
  const potvrzeni = hlavicky(['firmware_slozka'], pred);
  const zmeny = ['SOUKROME-A', 'SOUKROME-B'];
  const odpovedi = await Promise.all(zmeny.map((firmware_slozka) => ulozit({ firmware_slozka }, potvrzeni)));
  expect(odpovedi.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  expect(odpovedi.find((r) => r.statusCode === 409)!.json()).toEqual(konflikt);
  const ulozenaSlozka = zmeny[odpovedi.findIndex((r) => r.statusCode === 200)];
  expect(s.store.getSettings().firmware_slozka).toBe(ulozenaSlozka);
  const wifi_profily = [{ nazev: 'Profil', ssid: 'SOUKROME' }];
  const smes = await ulozit({ firmware_slozka: 'znovu', wifi_profily }, hlavicky(['wifi_profily', 'firmware_slozka'], pred));
  expect(smes.statusCode).toBe(409);
  expect(smes.json()).toEqual(konflikt);
  expect(revize().wifi_profily).toBe(pred.wifi_profily);
  expect(s.historie).toHaveLength(1);
  expect(s.ucty.zaznamy).toHaveLength(1);
  const jina = await ulozit({ wifi_profily }, hlavicky(['wifi_profily'], pred));
  expect(jina.statusCode).toBe(200);
  expect(jina.json()).toEqual(s.store.getSettings());
  expect(jina.json()).toMatchObject({ firmware_slozka: ulozenaSlozka, wifi_profily });
  expect(JSON.stringify([s.historie, s.ucty.zaznamy])).not.toMatch(/SOUKROME|[a-f0-9]{64}/);
});

it('heslo nepřipojí k jiné síti, kolizi ani znovu použitému názvu, při odebrání ho ponechá', async () => {
  const sit = { nazev: 'Odběr', ssid: ' Testovací síť ' };
  const jina = { nazev: 'Jiná', ssid: 'Jiná síť' };
  s.store.patchSettings({ wifi_profily: [sit, jina] });
  test.tajne = { WIFI_PASS_ODBER: 'SOUKROME' };
  const pred = fs.readFileSync(s.soubory.settings, 'utf8');
  const zmeny = s.historie.length;
  for (const wifi_profily of [
    [{ ...sit, ssid: sit.ssid.trim() }], [{ ...sit, nazev: 'Odber' }], [sit, { ...sit, nazev: 'Odber' }], [sit, sit],
  ]) {
    const r = await ulozit({ wifi_profily, firmware_slozka: 'jinde' });
    expect(r.statusCode).toBe(409);
    expect(r.json().chyba).toContain('heslo');
    expect(r.body).not.toMatch(/SOUKROME|Odběr|WIFI_PASS|Testovací/);
  }
  expect(fs.readFileSync(s.soubory.settings, 'utf8')).toBe(pred);
  expect(s.historie).toHaveLength(zmeny);
  expect(s.ucty.zaznamy).toEqual([]);
  expect((await ulozit({ wifi_profily: [{ ...jina, ssid: 'Změna' }, sit] })).statusCode).toBe(200);
  expect((await ulozit({ wifi_profily: [] })).statusCode).toBe(200);
  expect((await ulozit({ wifi_profily: [sit] })).statusCode).toBe(409);
  expect((await ulozit({ wifi_profily: [{ ...sit, nazev: 'Odber' }] })).statusCode).toBe(409);
  expect(test.tajne).toEqual({ WIFI_PASS_ODBER: 'SOUKROME' });
  expect((await ulozit({ firmware_slozka: 'jiná část' })).statusCode).toBe(200);
  test.tajne.WIFI_PASS_ODBER = '';
  expect((await ulozit({ wifi_profily: [sit] })).statusCode).toBe(200);
});

it('neaktivuje uložené heslo výběrem jednoho ze dvou kolidujících profilů', async () => {
  const sit = { nazev: 'Odběr', ssid: 'A' };
  s.store.patchSettings({ wifi_profily: [sit, { nazev: 'Odber', ssid: 'B' }] });
  test.tajne = { WIFI_PASS_ODBER: 'SOUKROME' };
  expect((await ulozit({ wifi_profily: [sit] })).statusCode).toBe(409);
  expect((await ulozit({ wifi_profily: [] })).statusCode).toBe(200);
});

it('před kontrolou načte ruční změnu YAML a odmítne celou zastaralou úpravu', async () => {
  const pred = revize();
  const obsah = YAML.parse(fs.readFileSync(s.soubory.settings, 'utf8'));
  obsah.firmware_slozka = 'SOUKROME';
  const soubor = YAML.stringify(obsah);
  fs.writeFileSync(s.soubory.settings, soubor);
  const r = await ulozit({ hlasy: [], firmware_slozka: 'jinde' }, hlavicky(['firmware_slozka', 'hlasy'], pred));
  expect(r.statusCode).toBe(409);
  expect(r.json()).toEqual(konflikt);
  expect(s.store.getSettings().firmware_slozka).toBe('SOUKROME');
  expect(fs.readFileSync(s.soubory.settings, 'utf8')).toBe(soubor);
  expect(s.historie).toEqual([]);
  expect(s.ucty.zaznamy).toEqual([]);
  expect((await ulozit({ firmware_slozka: 'jinde' })).statusCode).toBe(200);
});

it('hlavička nestačí sestře, vzdálenému požadavku ani správci zamčenému během načítání', async () => {
  const zmena = { firmware_slozka: 'SOUKROME' };
  const headers = hlavicky(['firmware_slozka']);
  expect((await ulozit(zmena, { ...headers, ...s.sestra })).statusCode).toBe(403);
  expect((await ulozit(zmena, { ...headers, 'x-forwarded-host': 'example.test' })).statusCode).toBe(403);
  const p = s.ucty.sluzba.prihlaseny(s.spravce.cookie.split('=')[1])!;
  const reload = s.store.reload.bind(s.store);
  vi.spyOn(s.store, 'reload').mockImplementationOnce(() => {
    reload();
    s.ucty.sluzba.relace.zamknout(p.relace);
  });
  expect((await ulozit(zmena, headers)).statusCode).toBe(423);
  expect(s.historie).toEqual([]);
  expect(s.ucty.zaznamy).toEqual([]);
});

it('ve vývoji dovolí staršího klienta bez hlavičky, předanou revizi ověří vždy', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const pred = hlavicky(['firmware_slozka']);
  const zmena = { firmware_slozka: 'ukazka' };
  expect((await ulozit(zmena, s.spravce)).statusCode).toBe(200);
  expect((await ulozit(zmena, pred)).statusCode).toBe(409);
  expect((await ulozit(zmena, { ...s.spravce, 'X-Hugo-Nastaveni': '{}' })).statusCode).toBe(409);
});

it('čte starou historii podle aktuálního oddělení a chrání hodnoty i před správcem', async () => {
  const radky = [
    'nastaveni | WIFI_PASS_SOUKROME | SOUKROME → SOUKROME',
    'hugo-01 | poznamka | SOUKROME → SOUKROME',
    'hugo-02 | DEFAULT_VOLUME | 25 → 45',
    'hugo-03 | umisteni | SOUKROME → SOUKROME',
  ];
  fs.writeFileSync(test.historie, radky.map((r) => '2026-01-02T03:04:05.000Z | ' + r).join('\n'));
  const sestra = s.ucty.hlavicky('sestra', ['Odběry']);
  const cti = (headers: { cookie: string }, dotaz = '') => s.app.inject({ url: '/api/historie' + dotaz, headers });
  const zaznamy = await cti(s.spravce);
  expect(zaznamy.statusCode).toBe(200);
  expect(zaznamy.headers['cache-control']).toBe('no-store');
  expect(zaznamy.json()).toHaveLength(4);
  expect(zaznamy.body).not.toContain('SOUKROME');
  expect((await cti(sestra)).json()).toMatchObject([{ zarizeni: 'hugo-01', pole: 'poznamka', stara: '***', nova: '***' }]);
  expect((await cti(sestra, '?zarizeni=hugo-02')).json()).toEqual([]);
  expect((await cti(sestra, '?zarizeni=nastaveni')).json()).toEqual([]);
  const soubor = s.soubory.devices;
  fs.writeFileSync(soubor, fs.readFileSync(soubor, 'utf8').replace('oddeleni: Odběry', 'oddeleni: EKG'));
  expect((await cti(sestra)).json()).toEqual([]);
});

it('neprozradí cestu při chybě čtení historie', async () => {
  fs.mkdirSync(test.historie);
  const r = await s.app.inject({ url: '/api/historie', headers: s.spravce });
  expect(r.statusCode).toBe(500);
  expect(r.json().chyba).toContain('oprávnění ke čtení');
  expect(r.body).not.toContain(s.dir);
});

it('před přejmenováním ověří aktuální účty i otevřené návštěvy bez předání jmen', async () => {
  const domov = new UctyDomova({ dataDir: s.dir, verejnaUrl: () => '' }, () => {});
  s.store.hlidatOddeleni({
    personal: () => s.ucty.sluzba.seznam(),
    domov: () => domov.seznam(),
    navstevy: () => s.navstevy.vse(),
  });
  const puvodni = ['Odběry', 'EKG', 'Echo'];
  const nove = ['Odběry', 'EKG', 'Sono'];
  expect((await ulozit({ oddeleni: puvodni })).statusCode).toBe(200);
  const pred = fs.readFileSync(s.soubory.settings, 'utf8');
  const pocetZmen = s.historie.length;
  const odmitne = async (duvod: string) => {
    const r = await ulozit({ oddeleni: nove });
    expect(r.statusCode).toBe(409);
    expect(r.json().chyba).toContain(duvod);
    expect(r.body).not.toContain('SOUKROME');
    expect(s.store.getSettings().oddeleni).toEqual(puvodni);
    expect(fs.readFileSync(s.soubory.settings, 'utf8')).toBe(pred);
    expect(s.historie).toHaveLength(pocetZmen);
  };
  const sestra = s.ucty.uzivatel('sestra', ['EKG', 'Echo'], { jmeno: 'SOUKROME' });
  await odmitne('účty zaměstnanců');
  s.ucty.sluzba.uloziste.upravit(sestra.id, { oddeleni: ['EKG'] });
  const ucet = domov.vytvorit({ jmeno: 'SOUKROME', dite: 'SOUKROME', oddeleni: 'Echo' });
  await odmitne('účty rodičů');
  domov.smazat(ucet.id);
  const n = s.navstevy.naplanovat({ jmeno: 'SOUKROME', vek: '8', oddeleni: 'Echo', vysetreni: 'uzv' });
  await odmitne('návštěvy');
  s.navstevy.vydat({ ...n, zarizeni: 'hugo-03', nazev_zarizeni: 'Hugo' }, n.id);
  await odmitne('návštěvy');
  s.navstevy.uzavrit(n.id);
  expect((await ulozit({ oddeleni: nove })).statusCode).toBe(200);
  expect(s.navstevy.podleId(n.id)?.oddeleni).toBe('Echo');
});

it('do výchozích údajů ani do historie nepřenese údaje dítěte při vydání a vrácení', async () => {
  const vychozi = s.store.getSettings().vychozi;
  for (const zmena of [{ CHILD_NAME: 'SOUKROME' }, { CHILD_AGE: '7' }]) {
    const chyba = await ulozit({ vychozi: { ...vychozi, ...zmena } });
    expect(chyba.statusCode).toBe(400);
    expect(chyba.json().chyba).toContain('při vydání');
    expect(chyba.body).not.toContain('SOUKROME');
  }
  expect((await ulozit({ oddeleni: ['Odběry', 'EKG'] })).statusCode).toBe(200);
  expect((await ulozit({ oddeleni: ['EKG'] })).statusCode).toBe(409);
  expect((await ulozit({ vychozi: { ...vychozi, DEFAULT_VOLUME: 44 } })).json().vychozi.DEFAULT_VOLUME).toBe(44);
  s.link.pripojene.add('hugo-01');
  const post = (akce: string, payload?: object) => s.app.inject({
    method: 'POST', url: '/api/zarizeni/hugo-01/' + akce, headers: s.sestra, payload,
  });
  const cil = cilPredani(s.zarizeni());
  const vydano = await post('vydat', { jmeno: 'SOUKROME', vek: '7', vysetreni: 'uzv', pas: true, zacit: false, cil });
  expect(vydano.statusCode).toBe(200);
  expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'SOUKROME', CHILD_AGE: '7', pas: true });
  const navsteva = s.navstevy.aktivni('hugo-01')!.id;
  expect((await post('vratit', { navsteva, revize_vraceni: revizeVraceni(s.zarizeni(), navsteva) })).statusCode).toBe(200);
  expect(s.zarizeni()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', pas: false });
  expect(JSON.stringify(s.historie)).not.toContain('SOUKROME');
  expect(fs.readFileSync(s.soubory.settings, 'utf8')).not.toContain('SOUKROME');
});
