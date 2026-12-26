import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';
import { testovaciUcty } from '../ucty/testovaci.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((a) => a.close())); });

async function server(dir?: string) {
  const t = testovaciFaze2({ dir });
  t.zarizeni.set('hugo-02', { ...t.zarizeni.get('hugo-02')!, oddeleni: 'EKG' });
  const app = Fastify();
  await app.register(t.f2.routes);
  apps.push(app);
  const ucty = testovaciUcty({ now: () => t.hodiny.ted });
  const jana = ucty.uzivatel('sestra', ['Odběry'], { jmeno: 'Sestra Jana' });
  const hlavicky = () => ucty.relaceZa(jana);
  return { ...t, app, ucty, hlavicky };
}

describe('upozornění přes API', () => {
  const naplnit = (t: Awaited<ReturnType<typeof server>>) => {
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'au', volat: true }, START)));
    t.f2.prijmout('hugo-02', davka(udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'cizi', volat: true }, START)));
    const vse = t.f2.upozorneni.vse();
    return { svoje: vse.find((u) => u.citace === 'au')!.id, cizi: vse.find((u) => u.citace === 'cizi')!.id };
  };
  const AKCE = ['prevzit', 'jdu', 'vyreseno', 'ponechat'] as const;

  it('staré naléhavé upozornění bez volat eskaluje a lze je převzít, výslovné false platí dál', async () => {
    const t = testovaciFaze2();
    const stary = {
      id: 'puvodni', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 1',
      cas: new Date(START).toISOString(), uroven: 'nalehave', popis: 'Volá', citace: '', zdroj: 'medvidek',
      stav: 'nove', eskalovano: false, ponechat: false,
    };
    const zaznamy = [stary, { ...stary, id: 'tiche', volat: false }];
    fs.writeFileSync(path.join(t.dir, 'upozorneni.jsonl'),
      zaznamy.map((upozorneni) => JSON.stringify({ typ: 'nove', upozorneni })).join('\n') + '\n');
    const po = await server(t.dir);
    po.hodiny.ted += 20_000;
    expect(po.f2.upozorneni.eskalovatVolani()).toMatchObject([{ id: 'puvodni', volat: true }]);
    const headers = po.hlavicky();
    const jdu = (id: string) => po.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/jdu`, headers });
    expect((await jdu('puvodni')).json()).toMatchObject({ stav: 'jde', jde_kdo: 'Sestra Jana' });
    expect((await jdu('tiche')).statusCode).toBe(409);
  });

  it('nepřiřazené volání nepřevezme nové oddělení, po eskalaci jde převzít bez slov dítěte', async () => {
    const t = await server();
    await t.f2.hooks.noveDite('hugo-01');
    const u = udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: 'Soukromý popis', citace: 'Citace' }, START);
    t.f2.prijmout('hugo-01', davka(u));
    const [vyzva] = t.f2.upozorneni.vse();
    expect(vyzva).toMatchObject({ volat: true, oddeleni: '', neurcene: true, predchozi: true });
    const headers = t.hlavicky();
    const jdu = () => t.app.inject({ method: 'POST', url: `/api/upozorneni/${vyzva.id}/jdu`, headers });
    expect((await jdu()).statusCode).toBe(403);
    t.hodiny.ted += 20_000;
    await t.f2.eskalovat();
    const prijato = await jdu();
    expect(prijato.json()).toMatchObject({ stav: 'jde', eskalovano: true, predchozi: true });
    expect(prijato.body).not.toMatch(/Soukromý|Citace|Bruno|Odběry|prijate/);
  });

  it('všechny cesty chrání přihlášení', async () => {
    const t = await server();
    const { svoje } = naplnit(t);
    for (const [method, url] of [['GET', '/api/upozorneni'], ...AKCE.map((a) => ['POST', `/api/upozorneni/${svoje}/${a}`]),
      ['GET', '/api/zarizeni/hugo-01/rozhovory']] as ['GET' | 'POST', string][]) {
      const r = await t.app.inject({ method, url, payload: method === 'POST' ? { ponechat: true } : undefined });
      expect([url, r.statusCode, r.body.includes('au"')]).toEqual([url, 401, false]);
    }
    expect(t.f2.upozorneni.vse().every((u) => u.stav === 'nove' && !u.ponechat)).toBe(true);
  });

  it('sestra vidí a vyřizuje jen svá oddělení', async () => {
    const t = await server();
    const { cizi } = naplnit(t);
    const headers = t.hlavicky();
    const seznam = await t.app.inject({ method: 'GET', url: '/api/upozorneni', headers });
    expect(seznam.json().map((u: any) => u.citace)).toEqual(['au']);
    for (const akce of AKCE) {
      const r = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${cizi}/${akce}`, headers, payload: { ponechat: true } });
      expect([akce, r.statusCode, r.body.includes('cizi')]).toEqual([akce, 403, false]);
    }
    expect((await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-02/rozhovory', headers })).statusCode).toBe(403);
    expect(t.f2.upozorneni.ziskej(cizi)).toMatchObject({ stav: 'nove', ponechat: false });
    expect(t.ucty.zaznamy).toEqual([]);
  });

  it('eskalované přivolání vidí a převezme i sestra jiného oddělení', async () => {
    const t = await server();
    const { cizi } = naplnit(t);
    t.hodiny.ted += 61_000;
    await t.f2.eskalovat();
    const headers = t.hlavicky();
    const seznam = (await t.app.inject({ method: 'GET', url: '/api/upozorneni', headers })).json();
    expect(seznam.map((u: any) => u.citace).sort()).toEqual(['au', 'cizi']);
    const r = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${cizi}/jdu`, headers });
    expect(r.json()).toMatchObject({ stav: 'jde', jde_kdo: 'Sestra Jana' });
  });

  it('„Jdu tam“, „Vyřešeno“ a „Ponechat“: jméno z přihlášení, ne z těla požadavku; vše v záznamu činností', async () => {
    const t = await server();
    const { svoje } = naplnit(t);
    const headers = t.hlavicky();
    t.hodiny.ted += 18_000;
    const jdu = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/jdu`, headers, payload: { jmeno: 'Někdo jiný' } });
    expect(jdu.json()).toMatchObject({ stav: 'jde', jde_kdo: 'Sestra Jana' });
    const hotovo = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/vyreseno`, headers, payload: { poznamka: 'v pořádku' } });
    expect(hotovo.json()).toMatchObject({ stav: 'vyreseno', vyreseno_kdo: 'Sestra Jana' });
    const k = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/ponechat`, headers, payload: { ponechat: true } });
    expect(k.json().ponechat).toBe(true);
    expect(t.ucty.zaznamy.map((z) => [z.akce, z.uzivatel?.jmeno, z.reakce_s])).toEqual([
      ['jdu_tam', 'Sestra Jana', 18], ['vyreseno', 'Sestra Jana', 18],
    ]);
    expect((await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/ponechat`, headers, payload: { ponechat: 'ano' } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'POST', url: '/api/upozorneni/nic/jdu', headers })).statusCode).toBe(404);
  });

  it('tichou poznámku (volat:false) jde rovnou vyřešit, „Jdu tam“ u ní ne', async () => {
    const t = await server();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'strach z jehly', volat: false }, START)));
    const [{ id }] = t.f2.upozorneni.vse();
    const headers = t.hlavicky();
    expect((await t.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/jdu`, headers })).statusCode).toBe(409);
    const r = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/vyreseno`, headers });
    expect(r.json()).toMatchObject({ stav: 'vyreseno', vyreseno_kdo: 'Sestra Jana', volat: false });
  });

  it('starší „Převzít“ použije jméno přihlášeného', async () => {
    const t = await server();
    const { svoje } = naplnit(t);
    const p = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/prevzit`, headers: t.hlavicky(), payload: { jmeno: 'Petr' } });
    expect(p.json()).toMatchObject({ stav: 'prevzato', prevzal: 'Sestra Jana' });
  });
});

describe('rozhovory přes API', () => {
  it('vrátí repliky a start/konec podle času, umí „jen důležité" a každé zobrazení zapíše do historie', async () => {
    const t = await server();
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'replika', kdo: 'dite', text: 'bojím se' }, START + 2000),
      udalost({ typ: 'rozhovor_start' }, START),
      udalost({ typ: 'chyba', faze: 'tts', zprava: 'x' }, START),
      udalost({ typ: 'replika', kdo: 'hugo', text: 'jsem tu' }, START + 3000),
      udalost({ typ: 'rozhovor_konec', delka_s: 3, repliky: 2, duvod: 'ticho' }, START + 4000),
    ));
    await t.f2.dokoncit();
    const headers = t.hlavicky();
    const vse = (await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/rozhovory', headers })).json();
    expect(vse.map((u: any) => u.typ)).toEqual(['rozhovor_start', 'replika', 'replika', 'rozhovor_konec']);
    expect(vse[1].uroven).toBe('dulezite');
    expect(t.historie).toEqual([{ zarizeni: 'hugo-01', pole: 'ZOBRAZENI_PREPISU', stara: '', nova: 'Sestra Jana' }]);
    expect(t.ucty.zaznamy).toMatchObject([{ akce: 'zobrazeni_prepisu', uzivatel: { jmeno: 'Sestra Jana' }, zarizeni: 'hugo-01' }]);

    t.hodiny.ted += 61_000;
    const dulezite = (await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/rozhovory?jen_dulezite=1', headers })).json();
    expect(dulezite.map((u: any) => u.text)).toEqual(['bojím se']);
    expect(t.historie).toHaveLength(2);
  });

  it('živé obnovování stejného přepisu nezaplaví historii, jiné přihlášení nebo zařízení se zapíše', async () => {
    const t = await server();
    t.zarizeni.set('hugo-02', { ...t.zarizeni.get('hugo-02')!, oddeleni: 'Odběry' });
    const a = t.hlavicky();
    const b = t.hlavicky();
    for (const [id, headers] of [['hugo-01', a], ['hugo-01', a], ['hugo-01', a], ['hugo-01', b], ['hugo-02', a]] as const) {
      await t.app.inject({ method: 'GET', url: `/api/zarizeni/${id}/rozhovory`, headers });
    }
    expect(t.historie).toHaveLength(3);
  });

  it('když nejde zapsat audit, přepis nevydá', async () => {
    const t = await server();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'replika', kdo: 'hugo', text: 'tajny text' }, START)));
    t.jadro.appendHistory = () => { throw new Error('disk plný'); };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/rozhovory', headers: t.hlavicky() });
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain('tajny');
    log.mockRestore();
  });

  it('neznámé zařízení 404 a do historie nic', async () => {
    const t = await server();
    const r = await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-77/rozhovory', headers: t.hlavicky() });
    expect(r.statusCode).toBe(404);
    expect(t.historie).toEqual([]);
  });
});
