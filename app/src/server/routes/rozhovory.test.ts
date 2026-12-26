import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { denZ, jakoRadky } from '../events/soubory.js';
import { davka, START, testovaciFaze2, udalost, type TestovaciFaze2 } from '../events/testovaci-jadro.js';
import { testovaciUcty } from '../ucty/testovaci.js';

const id = 'hugo-01';
const url = `/api/zarizeni/${id}/rozhovory`;
const udaje = {
  zarizeni: id, nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj',
  vysetreni: 'odber', jazyk: 'cs', dite_jmeno: 'Ema', dite_vek: '6',
} as const;
const uklid: (() => unknown)[] = [];
afterEach(async () => { for (const krok of uklid.splice(0).reverse()) await krok(); });

function data() {
  const t = testovaciFaze2();
  uklid.push(() => fs.rmSync(t.dir, { recursive: true, force: true }));
  return t;
}

async function server(t: TestovaciFaze2) {
  const app = Fastify();
  const ucty = testovaciUcty({ now: () => t.hodiny.ted });
  uklid.push(() => fs.rmSync(path.dirname(ucty.soubor), { recursive: true, force: true }), () => app.close());
  await app.register(t.f2.routes);
  const sestra = ucty.hlavicky('sestra', ['Odběry']);
  const cist = (dotaz: string, headers = sestra) => app.inject({ method: 'GET', url: url + dotaz, headers });
  return { cist, ucty };
}

async function vydat(t: TestovaciFaze2) {
  const v = t.f2.navstevy.vydat(udaje);
  await t.f2.hooks.noveDite(id);
  return v.id;
}

function veta(t: TestovaciFaze2, text: string, seq = 1) {
  const u = udalost({ typ: 'replika', kdo: 'hugo', text }, t.hodiny.ted, { seq });
  expect(t.f2.prijmout(id, davka(u))).toEqual({ ok: true, prijato: 1 });
  return `${u.boot}-${seq}`;
}

it('ověří oddělení a očekávanou návštěvu před auditem, dvě předání za minutu zapíše zvlášť', async () => {
  const t = data();
  const { cist, ucty } = await server(t);
  const a = await vydat(t);
  veta(t, 'První věta.');
  expect((await cist('?navsteva=', ucty.hlavicky('sestra', ['EKG']))).statusCode).toBe(403);
  expect((await cist('?navsteva=')).statusCode).toBe(409);
  expect((await cist(`?navsteva=${a}&navsteva=${a}`)).statusCode).toBe(409);
  expect(ucty.zaznamy).toHaveLength(0);
  const prvni = await cist(`?navsteva=${a}`);
  expect(prvni.json()).toMatchObject([{ text: 'První věta.' }]);
  expect(prvni.headers['cache-control']).toBe('no-store');
  expect(prvni.body).not.toContain('predani');
  expect((await cist('')).json()).toEqual(prvni.json()); // starší přihlášený klient
  expect((await cist(`?navsteva=${a}&jen_dulezite=1`)).json()).toEqual([]);
  expect(t.historie).toHaveLength(1);

  const b = await vydat(t);
  expect(b).not.toBe(a);
  veta(t, 'Druhá věta.', 2);
  const pozde = await cist(`?navsteva=${a}`);
  expect(pozde.statusCode).toBe(409);
  expect(pozde.body).not.toMatch(/věta|Ema/);
  expect(ucty.zaznamy).toHaveLength(1);
  expect((await cist(`?navsteva=${b}`)).json()).toMatchObject([{ text: 'Druhá věta.' }]);
  expect(t.historie).toHaveLength(2);
  expect(ucty.zaznamy).toHaveLength(2);
  expect(ucty.zaznamy[0].popis).not.toBe(ucty.zaznamy[1].popis);
  expect(JSON.stringify(ucty.zaznamy)).not.toMatch(/věta|Ema/);

  t.f2.navstevy.ukoncit(id);
  await t.f2.hooks.noveDite(id);
  expect((await cist(`?navsteva=${b}`)).statusCode).toBe(409);
  expect((await cist('?navsteva=')).json()).toEqual([]);
});

it.each(['noveDite', 'smazano'] as const)('po selhání mazání (%s) nevrátí větu ani označení po restartu a opakování id', async (akce) => {
  const t = data();
  const a = await vydat(t);
  const replika = veta(t, 'Stará věta.');
  t.f2.prepisy.oznacit(id, replika, 'nalehave');
  veta(t, 'Ještě starší.', 2);
  const b = t.f2.navstevy.vydat(udaje).id;
  expect(b).not.toBe(a);
  vi.spyOn(t.f2.prepisy, 'smazatZarizeni').mockImplementationOnce(() => { throw new Error('Zamčený soubor'); });
  await expect(t.f2.hooks[akce](id)).rejects.toThrow();
  expect(t.f2.prepisy.nacti(id)).toEqual([]);

  const po = testovaciFaze2({ dir: t.dir });
  const { cist } = await server(po);
  expect((await cist(`?navsteva=${b}`)).json()).toEqual([]);
  expect(veta(po, 'Nová věta.')).toBe(replika);
  const nove = await cist(`?navsteva=${b}`);
  expect(nove.json()).toMatchObject([{ text: 'Nová věta.' }]);
  expect(nove.body).not.toMatch(/predani|uroven|Stará|starší/);
  po.f2.prepisy.oznacit(id, replika, 'dulezite');
  po.f2.smazatStare();
  const poRetenci = testovaciFaze2({ dir: t.dir });
  expect(poRetenci.f2.prepisy.nacti(id)).toMatchObject([{ text: 'Nová věta.', uroven: 'dulezite' }]);
  const soubor = path.join(t.dir, 'udalosti', denZ(START), id + '.jsonl');
  expect(fs.readFileSync(soubor, 'utf8')).not.toMatch(/Stará|starší|nalehave/);
});

it('starší formát přečte bez předání a po něm jen prokazatelně nové věty a jejich označení', async () => {
  const t = data();
  const slozka = path.join(t.dir, 'udalosti', denZ(START));
  fs.mkdirSync(slozka, { recursive: true });
  const soubor = path.join(slozka, id + '.jsonl');
  const radek = (seq: number, ms: number) => ({
    ...udalost({ typ: 'replika', kdo: 'dite', text: 'Řádek ' + seq }, START + ms, { seq }),
    id: '4242-' + seq, zarizeni: id, cas: new Date(START + ms).toISOString(), prijato: new Date(START + ms).toISOString(),
  });
  const oznaceni = { typ: 'oznaceni', replika_id: '4242-3', uroven: 'info' };
  const opozdeny = { ...radek(4, 0), prijato: new Date(START + 3000).toISOString() };
  const posunHodin = { ...radek(5, 4000), prijato: new Date(START - 1000).toISOString() };
  fs.writeFileSync(soubor, jakoRadky([radek(1, -5000), radek(2, 0), radek(3, 3000), oznaceni, opozdeny, posunHodin]));
  expect(t.f2.prepisy.nacti(id)).toHaveLength(5);
  t.f2.zive.noveDite(id);
  const po = testovaciFaze2({ dir: t.dir });
  expect(po.f2.prepisy.nacti(id)).toMatchObject([{ text: 'Řádek 3', uroven: 'info' }]);
  expect(po.f2.prepisy.najdiRepliku(id, 'Řádek 1', START, 10_000)).toBeUndefined();
  expect(po.f2.prepisy.najdiRepliku(id, 'Řádek 3', START, 10_000)).toBe('4242-3');
  po.f2.prepisy.oznacit(id, '4242-3', 'dulezite');
  expect(po.f2.prepisy.nacti(id)).toMatchObject([{ text: 'Řádek 3', uroven: 'dulezite' }]);
});
