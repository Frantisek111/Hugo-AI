import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'dotenv';
import Fastify from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { PEVNE_TAJNE, StavTajne, type WifiProfil } from '../../shared/schema.js';
import { appendHistory } from '../history.js';
import { revizeNastaveni } from '../storage/revizeNastaveni.js';
import { pouzitUcty } from '../ucty/pristup.js';
import { nastaveniRoutes } from './nastaveni.js';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

// Jen vlastní dočasný soubor. Při čtení nepřebíráme žádné položky z prostředí služby.
const izolace = vi.hoisted(() => ({
  soubor: '', predCtenim: undefined as (() => void) | undefined, predVymenou: undefined as (() => void) | undefined,
}));
vi.mock('../secrets.js', async (puvodni) => {
  const modul = await puvodni<typeof import('../secrets.js')>();
  return {
    ...modul,
    readSecrets: () => parse(fs.readFileSync(izolace.soubor, 'utf8')),
    writeSecret: (klic: string, hodnota: string, _file: string | undefined, overit?: (pred: string) => void) => {
      izolace.predCtenim?.();
      return modul.writeSecret(klic, hodnota, izolace.soubor, overit);
    },
  };
});
vi.mock('../history.js', async (puvodni) => ({
  ...await puvodni<typeof import('../history.js')>(), appendHistory: vi.fn(),
}));
vi.mock('../storage/atomic.js', async (puvodni) => {
  const { writeAtomic } = await puvodni<typeof import('../storage/atomic.js')>();
  return {
    writeAtomic: (cesta: string, text: string, kontrola?: () => void) => writeAtomic(cesta, text, () => {
      izolace.predVymenou?.();
      kontrola?.();
    }),
  };
});

const profil = { nazev: 'Odběr', ssid: ' Testovací síť ' };
const wifi = 'WIFI_PASS_ODBER';
const klic = 'NTFY_TOPIC';
const zaklad = [
  'ANTHROPIC_API_KEY=TESTOVACI-KLIC-42', 'SONIOX_API_KEY=', 'ELEVENLABS_API_KEY=',
  'NTFY_TOPIC=TESTOVACI-TEMA-42', 'DEVICE_TOKEN=TESTOVACI-ZARIZENI',
  'WIFI_PASS_ODBER=TESTOVACI-HESLO-42', 'WIFI_PASS_MIMO=TESTOVACI-MIMO', '',
].join('\r\n');
let s: TestovaciServer;
beforeEach(async () => {
  vi.stubEnv('NODE_ENV', 'production');
  s = await testovaciServer();
  izolace.soubor = path.join(s.dir, 'synteticke.txt');
  fs.writeFileSync(izolace.soubor, zaklad);
  s.store.patchSettings({ wifi_profily: [profil] });
  s.historie.length = 0;
  vi.mocked(appendHistory).mockClear();
});
afterEach(async () => {
  izolace.predCtenim = izolace.predVymenou = undefined;
  vi.restoreAllMocks();
  await s.app.close();
  pouzitUcty(undefined);
  fs.rmSync(s.dir, { recursive: true, force: true });
  fs.rmSync(path.dirname(s.ucty.soubor), { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const soubor = () => fs.readFileSync(izolace.soubor, 'utf8');
const cist = (headers: Record<string, string> = s.spravce) => s.app.inject({ url: '/api/tajne', headers });
const ulozit = (nazev: string, revize?: string, hodnota = 'TESTOVACI-NOVE', headers: Record<string, string> = s.spravce) =>
  s.app.inject({
    method: 'PUT', url: '/api/tajne/' + nazev, payload: { hodnota },
    headers: { ...headers, ...(revize === undefined ? {} : { 'X-Hugo-Tajne': revize }) },
  });
async function stav(nazev = wifi) {
  const r = await cist();
  expect(r.statusCode).toBe(200);
  return StavTajne.array().parse(r.json()).find((t) => t.klic === nazev)!;
}
function zmenitSite(wifi_profily: WifiProfil[]) {
  const obsah = YAML.parse(fs.readFileSync(s.soubory.settings, 'utf8'));
  fs.writeFileSync(s.soubory.settings, YAML.stringify({ ...obsah, wifi_profily }));
}
function bezeZmeny(ocekavany = zaklad) {
  expect(soubor()).toBe(ocekavany);
  expect(s.ucty.zaznamy).toEqual([]);
  expect(appendHistory).not.toHaveBeenCalled();
  expect(fs.readdirSync(s.dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
}

it('vrací jen pevné klíče a jednoznačné sítě, bez částí hodnot či skrytých položek', async () => {
  zmenitSite([profil, { nazev: 'A', ssid: '1' }, { nazev: 'A', ssid: '2' }, { nazev: 'Mimo', ssid: ' ' }]);
  const r = await cist();
  expect(r.statusCode).toBe(200);
  expect(r.headers['cache-control']).toBe('no-store');
  expect(r.body).not.toMatch(/TESTOVACI|DEVICE_TOKEN|WIFI_PASS_MIMO|WIFI_PASS_A/);
  const seznam = StavTajne.array().parse(r.json());
  expect(seznam.map((t) => t.klic)).toEqual([...PEVNE_TAJNE, wifi]);
  expect(seznam.filter((t) => !t.profil).map((t) => t.klic)).toEqual([...PEVNE_TAJNE]);
  expect(new Set(seznam.map((t) => t.revize)).size).toBe(seznam.length);
  for (const t of seznam) {
    expect(t.revize).toMatch(/^[a-f0-9]{64}$/);
    expect(t.maska).toBe(t.nastaveno ? '•••••' : '');
  }
  const vybrany = await stav();
  expect(vybrany).toMatchObject({ klic: wifi, nastaveno: true, maska: '•••••', profil });
  expect(await stav('SONIOX_API_KEY')).toMatchObject({ nastaveno: false, maska: '', profil: null });
  for (const chyba of [
    { maska: '•••••42' }, { nastaveno: false }, { hodnota: 'TESTOVACI' }, { revize: 'A'.repeat(64) },
    { profil: null }, { profil: { ...profil, jine: true } }, { klic }, { klic: 'DEVICE_TOKEN', profil: null },
  ]) expect(StavTajne.safeParse({ ...vybrany, ...chyba }).success).toBe(false);
  zmenitSite([profil, { nazev: 'Odber', ssid: 'Jiná' }]);
  expect((await cist()).json().map((t: StavTajne) => t.klic)).toEqual([...PEVNE_TAJNE]);
  expect((await ulozit(wifi, vybrany.revize)).statusCode).toBe(409);
  bezeZmeny();
});

it('i ve vývoji vyžaduje revizi přesně tohoto klíče a nezpřístupní skryté klíče', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const jiny = await stav(klic);
  for (const revize of [undefined, '', 'chyba', 'A'.repeat(64), jiny.revize]) {
    const r = await ulozit(wifi, revize);
    expect(r.statusCode).toBe(409);
    expect(r.body).not.toMatch(/TESTOVACI|WIFI_PASS|[0-9a-f]{64}/);
  }
  for (const tajny of ['STAFF_PIN', 'TECH_PIN', 'DEVICE_TOKEN']) {
    expect((await ulozit(tajny, jiny.revize)).statusCode).toBe(404);
  }
  expect((await ulozit('WIFI_PASS_MIMO', jiny.revize)).statusCode).toBe(409);
  bezeZmeny();
});

it('neplatný vstup nemění soubor a chyba neobsahuje zadanou hodnotu', async () => {
  const { revize } = await stav();
  for (const hodnota of ['TESTOVACI\nKLIC', 'TESTOVACI\0', 'TESTOVACI' + 'x'.repeat(4096)]) {
    const r = await ulozit(wifi, revize, hodnota);
    expect(r.statusCode).toBe(400);
    expect(r.body).not.toMatch(/TESTOVACI|WIFI_PASS|[0-9a-f]{64}/);
  }
  bezeZmeny();
});

it('nezapisuje shodnou hodnotu, zachová mezery a neopakuje úpravu po změně', async () => {
  const pred = await stav();
  const stejna = await ulozit(wifi, pred.revize, 'TESTOVACI-HESLO-42');
  expect(stejna.statusCode).toBe(200);
  expect(stejna.json()).toEqual(pred);
  bezeZmeny();
  const nova = '  TESTOVACI-NOVE#42  ';
  const r = await ulozit(wifi, pred.revize, nova);
  expect(r.statusCode).toBe(200);
  expect(r.headers['cache-control']).toBe('no-store');
  expect(r.body).not.toContain('TESTOVACI');
  expect(parse(soubor())).toEqual({ ...parse(zaklad), [wifi]: nova });
  const po = await stav();
  expect(po.revize).not.toBe(pred.revize);
  expect(r.json()).toEqual(po);
  expect((await ulozit(wifi, pred.revize, nova)).statusCode).toBe(409);
  expect(appendHistory).toHaveBeenCalledTimes(1);
  expect(s.ucty.zaznamy).toHaveLength(1);
  expect(JSON.stringify([vi.mocked(appendHistory).mock.calls, s.ucty.zaznamy]))
    .not.toMatch(/TESTOVACI|WIFI_PASS|Odběr|Testovací|[a-f0-9]{64}/);
});

it('povolí nezávislou změnu služby, ale dvě úpravy téhož klíče se stejnou revizí se nepřepíšou', async () => {
  const pred = await stav(klic);
  const sit = await stav();
  expect((await ulozit(wifi, sit.revize)).statusCode).toBe(200);
  expect(await stav(klic)).toEqual(pred);
  const odpovedi = await Promise.all(['A', 'B'].map((v) => ulozit(klic, pred.revize, 'TESTOVACI-' + v + '-42')));
  expect(odpovedi.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  const po = await stav(klic);
  expect(odpovedi.find((r) => r.statusCode === 200)!.json()).toEqual(po);
  expect(po.revize).not.toBe(pred.revize);
  expect((await ulozit(klic, po.revize, '')).json()).toMatchObject({ nastaveno: false, maska: '', profil: null });
  expect(parse(soubor())[klic]).toBe('');
  expect(parse(soubor())[wifi]).toBe('TESTOVACI-NOVE');
});

it('po změně názvu nebo přesného SSID odmítne starou revizi i se shodným odvozeným klíčem', async () => {
  const pred = await stav();
  const sluzba = await stav(klic);
  for (const uprava of [{ ...profil, nazev: 'Odber' }, { ...profil, ssid: profil.ssid.trim() }]) {
    zmenitSite([uprava]);
    expect((await ulozit(wifi, pred.revize)).statusCode).toBe(409);
    expect((await stav()).revize).not.toBe(pred.revize);
  }
  zmenitSite([]);
  expect((await ulozit(wifi, pred.revize)).statusCode).toBe(409);
  fs.writeFileSync(s.soubory.settings, 'wifi_profily: [');
  expect((await cist()).statusCode).toBe(409);
  expect((await ulozit(klic, sluzba.revize)).statusCode).toBe(409);
  bezeZmeny();
});

it.each(['před požadavkem', 'před čtením zapisovače', 'před výměnou souboru'])(
  'zachová cizí změnu se stejnou koncovkou provedenou %s', async (kdy) => {
    const pred = await stav();
    const jiny = zaklad.replace('TESTOVACI-HESLO-42', 'TESTOVACI-JINE-42');
    const zmenit = () => fs.writeFileSync(izolace.soubor, jiny);
    if (kdy === 'před požadavkem') zmenit();
    else if (kdy === 'před čtením zapisovače') izolace.predCtenim = zmenit;
    else izolace.predVymenou = zmenit;
    const r = await ulozit(wifi, pred.revize);
    expect(r.statusCode).toBe(409);
    expect(r.body).not.toMatch(/TESTOVACI|[0-9a-f]{64}/);
    bezeZmeny(jiny);
  },
);

it('těsně před výměnou souboru s hesly ověří ještě jednou aktuální síť', async () => {
  const pred = await stav();
  izolace.predVymenou = () => zmenitSite([{ ...profil, ssid: 'Jiná' }]);
  expect((await ulozit(wifi, pred.revize)).statusCode).toBe(409);
  bezeZmeny();
});

it('při výměně YAML nepřipojí mezitím přidané heslo k novému profilu', async () => {
  const { wifi_profily } = revizeNastaveni(s.store.getSettings());
  const pred = fs.readFileSync(s.soubory.settings, 'utf8');
  izolace.predVymenou = () => fs.appendFileSync(izolace.soubor, 'WIFI_PASS_NOVA=TESTOVACI\r\n');
  const r = await s.app.inject({
    method: 'PUT', url: '/api/nastaveni', payload: { wifi_profily: [profil, { nazev: 'Nova', ssid: 'Jiná' }] },
    headers: { ...s.spravce, 'X-Hugo-Nastaveni': JSON.stringify({ wifi_profily }) },
  });
  expect(r.statusCode).toBe(409);
  expect(fs.readFileSync(s.soubory.settings, 'utf8')).toBe(pred);
  expect(s.historie).toEqual([]);
  bezeZmeny(zaklad + 'WIFI_PASS_NOVA=TESTOVACI\r\n');
});

it.each([['odebrání práv', 403], ['změna relace', 401], ['změna sítě', 409]] as const)(
  'po přijetí těla zastaví zápis při změně od kontroly hlaviček (%s)', async (zmena, kod) => {
    const { revize } = await stav();
    const { sluzba } = s.ucty;
    const p = sluzba.prihlaseny(s.spravce.cookie.split('=')[1])!;
    const app = Fastify();
    app.addHook('preValidation', async () => {
      if (zmena === 'odebrání práv') sluzba.uloziste.upravit(p.uzivatel.id, { role: 'sestra', oddeleni: ['Odběry'] });
      else if (zmena === 'změna sítě') zmenitSite([]);
      else {
        sluzba.relace.zamknout(p.relace);
        sluzba.relace.odemknout(p.relace);
      }
    });
    try {
      await app.register(nastaveniRoutes, { store: s.store });
      const r = await app.inject({
        method: 'PUT', url: '/api/tajne/' + wifi, payload: { hodnota: 'TESTOVACI' },
        headers: { ...s.spravce, 'X-Hugo-Tajne': revize },
      });
      expect(r.statusCode).toBe(kod);
      bezeZmeny();
    } finally { await app.close(); }
  },
);

it('přístup nemá sestra, vzdálený správce ani účet zamčený až před výměnou souboru', async () => {
  const { revize } = await stav();
  const zamitnute: Record<string, string>[] = [s.sestra, { ...s.spravce, 'x-forwarded-host': 'example.test' }];
  for (const headers of zamitnute) {
    expect((await cist(headers)).statusCode).toBe(403);
    expect((await ulozit(wifi, revize, 'TESTOVACI', headers)).statusCode).toBe(403);
  }
  const p = s.ucty.sluzba.prihlaseny(s.spravce.cookie.split('=')[1])!;
  izolace.predVymenou = () => s.ucty.sluzba.relace.zamknout(p.relace);
  expect((await ulozit(wifi, revize)).statusCode).toBe(423);
  expect((await cist()).statusCode).toBe(423);
  bezeZmeny();
});
