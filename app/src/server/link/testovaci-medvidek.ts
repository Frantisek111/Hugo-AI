/** Pomůcky pro testy spojení: falešný medvídek (skutečný WebSocket klient) a server nad falešným jádrem. */
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
// balíček ws: globální WebSocket má Node až od verze 22, aplikace podporuje i 20
import { WebSocket } from 'ws';
import { WS_PATH } from '../../shared/protokol.js';
import { vytvorBranu } from '../brana.js';
import { testovaciFaze2 } from '../events/testovaci-jadro.js';
import { parovaniRoutes } from '../routes/parovani.js';
import { requireSpravce } from '../ucty/pristup.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { SpravceSpojeni, type CasyLinky } from './spravce.js';

export const MAC = '24:58:7C:AB:12:34';
export const MAC2 = '24:58:7C:AB:99:99';

type Zprava = Record<string, any>;

export class FalesnyMedvidek {
  readonly vse: Zprava[] = [];
  private neprectene: Zprava[] = [];
  private cekajici: (() => void)[] = [];
  zavreno: Promise<number>;

  private constructor(readonly ws: WebSocket) {
    ws.addEventListener('message', (e) => {
      const z = JSON.parse(String(e.data)) as Zprava;
      this.vse.push(z);
      this.neprectene.push(z);
      this.cekajici.splice(0).forEach((f) => f());
    });
    this.zavreno = new Promise((r) => ws.addEventListener('close', (e) => r(e.code)));
  }

  static pripoj(port: number, cesta = WS_PATH): Promise<FalesnyMedvidek> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${cesta}`);
    const m = new FalesnyMedvidek(ws);
    return new Promise((ok, chyba) => {
      ws.addEventListener('open', () => ok(m));
      ws.addEventListener('error', () => chyba(new Error('spojení odmítnuto')));
    });
  }

  posli(z: unknown): void {
    this.ws.send(typeof z === 'string' ? z : JSON.stringify(z));
  }

  hello(navic: Zprava = {}): void {
    this.posli({ typ: 'hello', mac: MAC, token: '', id: '', fw: '28.11. 00:30 (test)', ip: '192.168.1.77', rssi: -54, ...navic });
  }

  /** další dosud nepřečtená zpráva daného typu */
  async cekej(typ: string, limit = 2000): Promise<Zprava> {
    const konec = Date.now() + limit;
    for (;;) {
      const i = this.neprectene.findIndex((z) => z.typ === typ);
      if (i >= 0) return this.neprectene.splice(i, 1)[0];
      if (Date.now() > konec) throw new Error(`medvídek nedostal „${typ}", má: ${this.vse.map((z) => z.typ).join(',')}`);
      await Promise.race([new Promise<void>((r) => this.cekajici.push(r)), new Promise((r) => setTimeout(r, 20))]);
    }
  }

  /** krátce počká a řekne, jestli nic nového daného typu nepřišlo */
  async nic(typ: string, ms = 120): Promise<boolean> {
    await new Promise((r) => setTimeout(r, ms));
    return !this.neprectene.some((z) => z.typ === typ);
  }

  async odpoj(): Promise<void> {
    this.ws.close();
    await this.zavreno;
  }
}

export async function az(podminka: () => boolean, popis = 'podmínka', limit = 2000): Promise<void> {
  const konec = Date.now() + limit;
  while (!podminka()) {
    if (Date.now() > konec) throw new Error(`nenastalo: ${popis}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const uklid: (() => Promise<unknown>)[] = [];
export const zavritVse = async () => { for (const z of uklid.splice(0).reverse()) await z(); };

export async function testovaciSpojeni(volby: Parameters<typeof testovaciFaze2>[0] & {
  casy?: Partial<CasyLinky>; predAktualizaci?: () => void; rezervovano?: (id: string) => boolean;
} = {}) {
  const t = testovaciFaze2(volby);
  t.nastaveni.oddeleni = ['Odběry', 'EKG'];
  const spravce = new SpravceSpojeni({
    jadro: t.jadro, f2: t.f2, soubor: path.join(t.dir, 'parovani.json'), now: () => t.hodiny.ted,
    predAktualizaci: volby.predAktualizaci,
    domov: volby.rezervovano ? { rezervovano: volby.rezervovano, konfigurace: (d) => d, zprava: () => false } : undefined,
    casy: { helloMs: 400, necinnostMs: 5000, ackMs: 300, ...volby.casy },
  });
  const brana: FastifyInstance = vytvorBranu({ naSpojeni: (ws, ip, mistni) => spravce.prijmout(ws, ip, mistni) });
  await brana.listen({ port: 0, host: '127.0.0.1' });
  const port = (brana.server.address() as { port: number }).port;
  const hacky = spravce.hacky(t.f2.hooks);

  const api = Fastify();
  await api.register(t.f2.routes);
  await api.register(parovaniRoutes, { spravce, pristup: requireSpravce });
  uklid.push(async () => { spravce.zastavit(); await brana.close(); await api.close(); });

  const ucty = testovaciUcty();
  const hlavicky = ucty.hlavicky('spravce');
  const sparovat = (telo: Zprava) => {
    const ceka = hacky.snapshot().cekajiciNaParovani.find((c) => c.mac === telo.mac);
    const d = spravce.overlay([...t.zarizeni.values()]).find((d) => d.id === telo.id);
    return api.inject({ method: 'POST', url: '/api/parovani', headers: hlavicky, payload: {
      ceka_od: ceka?.od ?? new Date(t.hodiny.ted).toISOString(), puvodni_mac: d?.mac ?? '',
      puvodni: d && { nazev: d.nazev, oddeleni: d.oddeleni, umisteni: d.umisteni },
      ...telo,
    } });
  };

  const pripoj = async () => {
    const m = await FalesnyMedvidek.pripoj(port);
    uklid.push(() => m.odpoj());
    return m;
  };

  /** nový medvídek projde párováním na existující zařízení a vrátí token */
  async function sparovany(id = 'hugo-01', mac = MAC) {
    const m = await pripoj();
    m.hello({ mac });
    await m.cekej('sparovani_ceka');
    const r = await sparovat({ mac, id, nazev: t.zarizeni.get(id)!.nazev, oddeleni: 'Odběry', umisteni: 'pokoj 12' });
    if (r.statusCode !== 200) throw new Error(`párování selhalo ${r.statusCode} ${r.body}`);
    const { token } = await m.cekej('sparovano');
    await m.cekej('config');
    return { m, token: token as string };
  }

  return { ...t, spravce, hacky, brana, api, port, ucty, hlavicky, sparovat, pripoj, sparovany };
}

export type TestovaciSpojeni = Awaited<ReturnType<typeof testovaciSpojeni>>;
