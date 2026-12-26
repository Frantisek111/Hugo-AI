import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { vytvorBranu } from '../brana.js';
import { PredaniFirmwaru } from '../firmware/predani.js';
import { az, MAC, MAC2, testovaciSpojeni, zavritVse } from '../link/testovaci-medvidek.js';
import { firmwareRoutes, otaBrana } from './firmware.js';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const apps: FastifyInstance[] = [];
const servery: TestovaciServer[] = [];
afterEach(async () => {
  await Promise.all([...apps.splice(0), ...servery.splice(0).map((s) => s.app)].map((a) => a.close()));
  await zavritVse();
});

async function server(povoleno = true) {
  const predani = povoleno ? new PredaniFirmwaru({
    ted: Date.now, zmena: () => {}, pripraveny: () => undefined,
    poslat: async () => { throw new Error('Zkouška skladu nesmí volat medvídka.'); },
  }) : undefined;
  const s = await testovaciServer({ predani });
  servery.push(s);
  return { ...s, technik: s.spravce };
}

const bin = (delka = 2048, magic = 0xe9) => {
  const b = Buffer.alloc(delka, 7);
  b[0] = magic;
  return b;
};
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');

type S = Awaited<ReturnType<typeof server>>;
const nahrat = (s: S, nazev: string | undefined, data: Buffer, navic: Record<string, string> = {}) => s.app.inject({
  method: 'POST', url: '/api/firmware', payload: data,
  headers: { ...s.technik, 'content-type': 'application/octet-stream', ...(nazev === undefined ? {} : { 'x-nazev-souboru': encodeURIComponent(nazev) }), ...navic },
});
const seznam = async (s: S) => (await s.app.inject({ method: 'GET', url: '/api/firmware', headers: s.technik })).json();

describe('sklad firmwaru', () => {
  it('vypnutá správa nepřečte ani existující sklad a odmítne přenos před čtením těla', async () => {
    const s = await server(false);
    fs.mkdirSync(s.slozkaFirmware);
    fs.writeFileSync(path.join(s.slozkaFirmware, 'v1.bin'), bin());
    expect(await seznam(s)).toEqual([]);
    const r = await s.app.inject({ method: 'GET', url: '/api/firmware/prehled', headers: s.technik });
    expect(r.json()).toEqual({ povoleno: false, soubory: [] });
    expect((await nahrat(s, 'v1.bin', bin(4 * 1024 * 1024))).statusCode).toBe(403);
    expect((await s.app.inject({ method: 'DELETE', url: '/api/firmware/v1.bin', headers: s.technik })).statusCode).toBe(403);
    expect((await s.app.inject({ method: 'POST', url: '/api/zarizeni/hugo-01/ota', headers: s.technik })).statusCode).toBe(403);
    expect(fs.readdirSync(s.slozkaFirmware)).toEqual(['v1.bin']);
    const brana = vytvorBranu({ naSpojeni: (ws) => ws.close(), pluginy: [otaBrana({ slozka: s.slozkaFirmware, overToken: s.link.overToken })] });
    apps.push(brana);
    expect((await brana.inject({ method: 'GET', url: '/ota/v1.bin', headers: { 'x-hugo-token': 'token-hugo-01' } })).statusCode).toBe(404);
  });

  it('nahraje, vypíše verzi a odstraní jen původní obraz', async () => {
    const s = await server();
    const data = bin();
    const r = await nahrat(s, 'Hugo verze 28.11.bin', data);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ soubor: 'Hugo-verze-28.11.bin', velikost: 2048, md5: md5(data), sha256: sha256(data), nahrano: expect.any(String) });
    expect(await seznam(s)).toEqual([r.json()]);
    expect(fs.readFileSync(path.join(s.slozkaFirmware, 'Hugo-verze-28.11.bin')).equals(data)).toBe(true);
    const stav = await s.app.inject({ method: 'GET', url: '/api/firmware/prehled', headers: s.technik });
    expect(stav.headers['cache-control']).toBe('no-store');
    expect(stav.json()).toEqual({ povoleno: true, soubory: [r.json()] });
    expect((await nahrat(s, 'Hugo verze 28.11.bin', bin(200))).statusCode).toBe(409);
    const smazat = (verze?: string) => s.app.inject({
      method: 'DELETE', url: '/api/firmware/Hugo-verze-28.11.bin', headers: s.technik, payload: { sha256: verze },
    });
    expect((await smazat()).statusCode).toBe(400);
    expect((await smazat(sha256(bin(200)))).statusCode).toBe(409);
    expect((await smazat(sha256(data))).json()).toEqual({ ok: true });
    expect(await seznam(s)).toEqual([]);
    expect((await smazat(sha256(data))).statusCode).toBe(404);
  });

  it.each([
    ['../../.env.bin', 'env.bin'],
    ['..\\..\\data\\zarizeni.bin', 'zarizeni.bin'],
    ['/etc/passwd.bin', 'passwd.bin'],
    ['čeština – ěšč.BIN', 'cestina-esc.bin'],
  ])('název %s uloží bezpečně jako %s uvnitř skladu', async (nazev, ocekavany) => {
    const s = await server();
    expect((await nahrat(s, nazev, bin())).json().soubor).toBe(ocekavany);
    expect(fs.readdirSync(s.slozkaFirmware)).toEqual([ocekavany]);
  });

  it.each([
    ['bez názvu', undefined, bin(), 400],
    ['jiná přípona', 'virus.exe', bin(), 400],
    ['jen přípona', '.bin', bin(), 400],
    ['vyhrazené jméno Windows', 'CON.bin', bin(), 400],
    ['prázdný soubor', 'a.bin', Buffer.alloc(0), 400],
    ['není to obraz ESP32', 'a.bin', bin(100, 0x7f), 400],
    ['větší než 3 MB', 'a.bin', bin(3 * 1024 * 1024 + 1), 413],
  ])('%s → odmítne česky a nic neuloží', async (_n, nazev, data, kod) => {
    const s = await server();
    const r = await nahrat(s, nazev, data);
    expect(r.statusCode).toBe(kod);
    expect(r.json().chyba).toMatch(/[a-zěščřžýáíé]/i);
    expect(fs.existsSync(s.slozkaFirmware) ? fs.readdirSync(s.slozkaFirmware) : []).toEqual([]);
  });

  it('přesně 3 MB projde', async () => {
    const s = await server();
    expect((await nahrat(s, 'velky.bin', bin(3 * 1024 * 1024))).statusCode).toBe(201);
  });
});

const id = 'hugo-01';
const volny = { typ: 'stav', stav: 'klid', v_rozhovoru: false };
const data = bin(70_000);
const soubor = 'v2.bin';

async function technik(adresa?: () => Promise<string | undefined>) {
  const kontrola = { chyba: false };
  const t = await testovaciSpojeni({
    predAktualizaci: () => { if (kontrola.chyba) throw new Error('Změna nastavení'); },
    casy: { ackMs: 2000, necinnostMs: 12000 },
  });
  const d = t.zarizeni.get(id)!;
  t.zarizeni.set(id, { ...d, CHILD_NAME: '', CHILD_AGE: '' });
  const slozka = path.join(t.dir, 'firmware');
  const predani = t.spravce.firmware;
  const brana = vytvorBranu({
    naSpojeni: (ws, ip, mistni) => t.spravce.prijmout(ws, ip, mistni),
    pluginy: [otaBrana({ slozka, predani, overToken: (x) => t.spravce.overToken(x) })],
  });
  await brana.listen({ port: 0, host: '127.0.0.1' });
  apps.push(brana);
  const port = (brana.server.address() as { port: number }).port;
  const api = Fastify();
  await api.register(firmwareRoutes, {
    predani, slozka, adresaProMedvidka: adresa ?? ((id) => t.spravce.adresaServeru(id)), portBrany: () => port, historie: () => {},
  });
  apps.push(api);
  const headers = t.hlavicky;
  const { m, token } = await t.sparovany();
  m.posli(volny);
  const spojeni = () => t.spravce.spojeni(id)!;
  await az(() => !!spojeni().ota_revize);
  const cil = { soubor, sha256: sha256(data), mac: MAC, ota_revize: spojeni().ota_revize! };
  const vlozeno = await api.inject({ method: 'POST', url: '/api/firmware', payload: data, headers: {
    ...headers, 'content-type': 'application/octet-stream', 'x-nazev-souboru': soubor,
  } });
  expect(vlozeno.statusCode, vlozeno.body).toBe(201);
  const odeslat = async (zmena: object = {}) => api.inject({
    method: 'POST', url: `/api/zarizeni/${id}/ota`, headers, payload: { ...cil, ...zmena },
  });
  const smazat = () => api.inject({ method: 'DELETE', url: '/api/firmware/' + soubor, payload: { sha256: cil.sha256 }, headers });
  const get = (kdo?: string, cesta = soubor) => brana.inject({
    method: 'GET', url: '/ota/' + cesta, headers: kdo === undefined ? {} : { 'x-hugo-token': kdo },
  });
  return { ...t, m, token, kontrola, cil, spojeni, odeslat, smazat, get, portOta: port, slozka };
}

describe('aktualizace medvídka (OTA)', () => {
  it('potvrdí jen vybranou verzi a spojení, stáhne pravé bajty jednou a čeká na opětovné připojení', async () => {
    const s = await technik();
    const druhy = await s.sparovany('hugo-02', MAC2);
    const odpoved = s.odeslat();
    const p = await s.m.cekej('prikaz');
    expect(p).toMatchObject({ prikaz: 'ota', url: `http://127.0.0.1:${s.portOta}/ota/v2.bin`, md5: md5(data) });
    expect(s.spojeni().nepotvrzeno).toBe('ota');
    expect(s.spojeni().ota_revize).toBeUndefined();
    expect((await s.odeslat()).statusCode).toBe(409);
    expect((await s.smazat()).statusCode).toBe(409);
    expect((await s.spravce.prikaz(id, { prikaz: 'najit' })).ok).toBe(false);
    await expect(s.spravce.odparovat(id, MAC)).rejects.toThrow(/příkaz/);
    s.m.posli({ typ: 'ack', id: p.id, ok: true, zprava: 'interní zpráva' });
    const stav = await odpoved;
    expect(stav.json()).toMatchObject({ ok: true });
    expect(stav.json().zprava).toMatch(/přijal příkaz/i);
    expect(stav.body).not.toContain('interní');
    for (const token of [undefined, '', 'chyba']) expect((await s.get(token)).statusCode).toBe(401);
    expect((await s.get(druhy.token)).statusCode).toBe(404);
    for (const cesta of ['neni.bin', '../nastaveni.yaml', '..%2F.env', 'v2.bin?a=1']) {
      expect((await s.get(s.token, cesta)).statusCode).toBe(404);
    }
    const r = await fetch(p.url, { headers: { 'X-Hugo-Token': s.token } });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-length')).toBe(String(data.length));
    expect(Buffer.from(await r.arrayBuffer()).equals(data)).toBe(true);
    expect((await s.get(s.token)).statusCode).toBe(404);
    s.m.posli({ typ: 'ota', ok: true, zprava: 'Staženo' });
    await az(() => s.spojeni().ota?.ok === true);
    expect(s.spojeni().nepotvrzeno).toBe('ota');
    const znovu = await s.pripoj();
    znovu.hello({ token: s.token, fw: 'v2' });
    await znovu.cekej('vitej');
    expect(s.spojeni().ota_revize).toBeUndefined();
    znovu.posli(volny);
    await az(() => !!s.spojeni().ota_revize);
    expect(s.spojeni().ota_revize).not.toBe(s.cil.ota_revize);
    expect(s.spojeni().nepotvrzeno).toBeUndefined();
    expect((await s.odeslat()).statusCode).toBe(409);
    expect((await s.smazat()).statusCode).toBe(200);
  });

  it('bez výběru, po změně verze nebo adresy MAC a bez pověření nic neodešle', async () => {
    const s = await technik();
    expect((await s.get(s.token)).statusCode).toBe(404);
    expect((await s.odeslat({ sha256: undefined })).statusCode).toBe(400);
    expect((await s.odeslat({ ota_revize: undefined })).statusCode).toBe(400);
    expect((await s.odeslat({ mac: MAC2 })).statusCode).toBe(409);
    expect((await s.odeslat({ sha256: sha256(bin(1024)) })).statusCode).toBe(409);
    for (const zmena of ['neni.bin', '..%2Fx.bin', '../y.bin']) expect((await s.odeslat({ soubor: zmena })).statusCode).toBe(404);
    expect((await s.spravce.prikaz(id, { prikaz: 'ota', url: 'http://127.0.0.1/ota/v2.bin' })).ok).toBe(false);
    expect(s.m.vse.filter((z) => z.typ === 'prikaz')).toHaveLength(0);
  });

  it.each(['jiný soubor', 'hovor', 'poškozené nastavení', 'nové spojení'] as const)('po přijetí příkazu odmítne stažení – %s', async (co) => {
    const s = await technik();
    const odpoved = s.odeslat();
    const p = await s.m.cekej('prikaz');
    s.m.posli({ typ: 'ack', id: p.id, ok: true });
    expect((await odpoved).json().ok).toBe(true);
    if (co === 'jiný soubor') fs.writeFileSync(path.join(s.slozka, soubor), bin(200));
    if (co === 'hovor') {
      s.m.posli({ typ: 'stav', stav: 'mluví', v_rozhovoru: true });
      await az(() => s.spojeni().v_rozhovoru);
    }
    if (co === 'poškozené nastavení') s.kontrola.chyba = true;
    if (co === 'nové spojení') {
      const novy = await s.pripoj();
      novy.hello({ token: s.token });
      await novy.cekej('vitej');
      novy.posli(volny);
      await az(() => !!s.spojeni().ota_revize);
    }
    expect((await s.get(s.token)).statusCode).toBe(404);
    expect((await s.get(s.token)).statusCode).toBe(404);
  });

  it.each(['zamčení', 'odemčení', 'odhlášení', 'stav', 'návštěva', 'jméno', 'vypršení'] as const)(
    'předání po zjištění adresy zastaví – %s', async (co) => {
      let pokracovat!: (ip: string) => void;
      const s = await technik(() => new Promise((ok) => { pokracovat = ok; }));
      const odpoved = s.odeslat();
      await az(() => !!pokracovat);
      const token = s.hlavicky.cookie.split('=')[1];
      const sprava = s.ucty.sluzba.relace;
      const relace = sprava.najit(token)!;
      const d = s.zarizeni.get(id)!;
      if (co === 'zamčení' || co === 'odemčení') sprava.zamknout(relace);
      if (co === 'odemčení') sprava.odemknout(relace);
      if (co === 'odhlášení') sprava.ukoncit(token);
      if (co === 'stav') {
        s.m.posli({ typ: 'stav', stav: 'mluví', v_rozhovoru: true });
        await az(() => s.spojeni().v_rozhovoru);
      }
      if (co === 'návštěva') s.f2.navstevy.vydat({
        zarizeni: id, nazev_zarizeni: d.nazev, oddeleni: d.oddeleni, umisteni: d.umisteni, vysetreni: d.PROCEDURE,
        dite_jmeno: 'Ema', dite_vek: '6', jazyk: 'cs',
      });
      if (co === 'jméno') s.zarizeni.set(id, { ...d, CHILD_NAME: 'Ema' });
      if (co === 'vypršení') s.hodiny.ted += 25_000;
      pokracovat('127.0.0.1');
      expect((await odpoved).statusCode).toBe(co === 'zamčení' ? 423 : ['odemčení', 'odhlášení'].includes(co) ? 401 : 409);
      expect(s.m.vse.some((z) => z.typ === 'prikaz')).toBe(false);
      expect((await s.get(s.token)).statusCode).toBe(404);
    });
});
