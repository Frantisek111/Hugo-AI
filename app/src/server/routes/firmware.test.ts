import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { vytvorBranu } from '../brana.js';
import { az, testovaciSpojeni, zavritVse } from '../link/testovaci-medvidek.js';
import { firmwareRoutes, otaBrana } from './firmware.js';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const apps: FastifyInstance[] = [];
const servery: TestovaciServer[] = [];
afterEach(async () => {
  await Promise.all([...apps.splice(0), ...servery.splice(0).map((s) => s.app)].map((a) => a.close()));
  await zavritVse();
});

async function server() {
  const s = await testovaciServer();
  servery.push(s);
  return { ...s, technik: await s.hlavicky('technik') };
}

const bin = (delka = 2048, magic = 0xe9) => {
  const b = Buffer.alloc(delka, 7);
  b[0] = magic;
  return b;
};
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');

type S = Awaited<ReturnType<typeof server>>;
const nahrat = (s: S, nazev: string | undefined, data: Buffer, navic: Record<string, string> = {}) => s.app.inject({
  method: 'POST', url: '/api/firmware', payload: data,
  headers: { ...s.technik, 'content-type': 'application/octet-stream', ...(nazev === undefined ? {} : { 'x-nazev-souboru': encodeURIComponent(nazev) }), ...navic },
});
const seznam = async (s: S) => (await s.app.inject({ method: 'GET', url: '/api/firmware', headers: s.technik })).json();

describe('sklad firmwaru', () => {
  it('nahraje, vypíše s velikostí a MD5 a smaže', async () => {
    const s = await server();
    const data = bin();
    const r = await nahrat(s, 'Hugo verze 28.11.bin', data);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ soubor: 'Hugo-verze-28.11.bin', velikost: 2048, md5: md5(data), nahrano: expect.any(String) });
    expect(await seznam(s)).toEqual([r.json()]);
    expect(fs.readFileSync(path.join(s.slozkaFirmware, 'Hugo-verze-28.11.bin')).equals(data)).toBe(true);
    expect((await s.app.inject({ method: 'DELETE', url: '/api/firmware/Hugo-verze-28.11.bin', headers: s.technik })).json()).toEqual({ ok: true });
    expect(await seznam(s)).toEqual([]);
    expect((await s.app.inject({ method: 'DELETE', url: '/api/firmware/Hugo-verze-28.11.bin', headers: s.technik })).statusCode).toBe(404);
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

describe('aktualizace medvídka (OTA)', () => {
  const ota = (s: S, id = 'hugo-01', soubor = 'hugo.bin') => s.app.inject({ method: 'POST', url: `/api/zarizeni/${id}/ota`, headers: s.technik, payload: { soubor } });

  it('pošle příkaz ota s adresou, kterou medvídek vidí, a MD5', async () => {
    const s = await server();
    const data = bin();
    await nahrat(s, 'hugo.bin', data);
    s.link.pripojene.add('hugo-01');
    s.link.odpoved = { ok: true, zprava: 'stahuji' };
    expect((await ota(s)).json()).toEqual({ ok: true, zprava: 'stahuji' });
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'ota', url: 'http://192.168.1.50:3001/ota/hugo.bin', md5: md5(data) }]]);
  });

  it('offline nebo během rozhovoru 409 a nic neposílá; neznámé zařízení nebo soubor 404', async () => {
    const s = await server();
    await nahrat(s, 'hugo.bin', bin());
    expect([(await ota(s)).statusCode, (await ota(s)).json().chyba]).toEqual([409, 'Medvídek je offline.']);
    s.link.pripojene.add('hugo-01');
    s.link.zive.set('hugo-01', { v_rozhovoru: true });
    const r = await ota(s);
    expect(r.statusCode).toBe(409);
    expect(r.json().chyba).toMatch(/mluví/);
    expect(s.link.prikazy).toEqual([]);
    expect((await ota(s, 'hugo-09')).statusCode).toBe(404);
    s.link.zive.clear();
    for (const soubor of ['neni.bin', '../nastaveni.yaml', '..%2Fx.bin']) expect((await ota(s, 'hugo-01', soubor)).statusCode).toBe(404);
  });

  it('brána vydá firmware jen s platným tokenem medvídka, s délkou', async () => {
    const s = await server();
    const data = bin(5000);
    await nahrat(s, 'hugo.bin', data);
    const brana = vytvorBranu({ naSpojeni: (ws) => ws.close(), pluginy: [otaBrana({ slozka: s.slozkaFirmware, overToken: s.link.overToken })] });
    apps.push(brana);
    const get = (url: string, token?: string) => brana.inject({ method: 'GET', url, headers: token === undefined ? {} : { 'x-hugo-token': token } });
    for (const token of [undefined, '', 'spatny', 'token-hugo-02']) expect((await get('/ota/hugo.bin', token)).statusCode).toBe(401);
    expect((await get('/ota/neni.bin')).statusCode).toBe(401); // neověřený se nedozví, co tu je
    const r = await get('/ota/hugo.bin', 'token-hugo-01');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-length']).toBe('5000');
    expect(r.rawPayload.equals(data)).toBe(true);
    for (const url of ['/ota/neni.bin', '/ota/..%2Fzarizeni.yaml', '/ota/..%2F..%2F.env']) expect((await get(url, 'token-hugo-01')).statusCode).toBe(404);
  });

  it('celá cesta s falešným medvídkem: dostane ota, stáhne soubor svým tokenem a MD5 sedí', async () => {
    const t = await testovaciSpojeni();
    const sklad = path.join(t.dir, 'firmware');
    const brana = vytvorBranu({ naSpojeni: (ws, ip, mistni) => t.spravce.prijmout(ws, ip, mistni), pluginy: [otaBrana({ slozka: sklad, overToken: (x) => t.spravce.overToken(x) })] });
    await brana.listen({ port: 0, host: '127.0.0.1' });
    apps.push(brana);
    const port = (brana.server.address() as { port: number }).port;
    const api = Fastify();
    await api.register(t.f2.routes);
    await api.register(firmwareRoutes, {
      store: { requireDevice: (id: string) => t.zarizeni.get(id)! }, link: t.spravce, slozka: sklad,
      adresaProMedvidka: (id: string) => t.spravce.adresaServeru(id), portBrany: () => port, historie: () => {},
    });
    apps.push(api);
    const headers = { 'x-hugo-relace': (await api.inject({ method: 'POST', url: '/api/relace', payload: { jmeno: 'T', pin: '', role: 'technik' } })).json().token };

    // medvídek mluví s touto branou
    const { FalesnyMedvidek } = await import('../link/testovaci-medvidek.js');
    const m = await FalesnyMedvidek.pripoj(port);
    m.hello();
    await m.cekej('sparovani_ceka');
    await t.sparovat({ mac: '24:58:7C:AB:12:34', id: 'hugo-01', nazev: 'B', oddeleni: '', umisteni: '' });
    const { token } = await m.cekej('sparovano');

    const data = bin(70_000);
    await api.inject({ method: 'POST', url: '/api/firmware', payload: data, headers: { ...headers, 'content-type': 'application/octet-stream', 'x-nazev-souboru': 'v2.bin' } });
    const odpoved = api.inject({ method: 'POST', url: '/api/zarizeni/hugo-01/ota', headers, payload: { soubor: 'v2.bin' } });
    const p = await m.cekej('prikaz');
    expect(p).toMatchObject({ prikaz: 'ota', url: `http://127.0.0.1:${port}/ota/v2.bin`, md5: md5(data) });
    m.posli({ typ: 'ack', id: p.id, ok: true, zprava: 'stahuji' });
    expect((await odpoved).json()).toEqual({ ok: true, zprava: 'stahuji' });
    const stazeno = Buffer.from(await (await fetch(p.url, { headers: { 'X-Hugo-Token': token } })).arrayBuffer());
    expect(md5(stazeno)).toBe(p.md5);
    m.posli({ typ: 'ota', ok: true, zprava: '' });
    await az(() => t.spravce.spojeni('hugo-01')?.ota?.ok === true);
    await m.odpoj();
  });
});
