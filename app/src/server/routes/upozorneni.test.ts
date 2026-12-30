import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NEPREVZATE_PRIVOLANI, ZMENA_UPOZORNENI, type Upozorneni } from '../../shared/udalosti.js';
import { revizeVyreseni } from '../alerts/revize.js';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';
import { COOKIE } from '../ucty/pristup.js';
import { testovaciUcty } from '../ucty/testovaci.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((a) => a.close())); });

async function server(dir?: string, poNacteni?: () => void) {
  const t = testovaciFaze2({ dir });
  t.zarizeni.set('hugo-02', { ...t.zarizeni.get('hugo-02')!, oddeleni: 'EKG' });
  const app = Fastify();
  if (poNacteni) app.addHook('preValidation', async () => poNacteni());
  await app.register(t.f2.routes);
  apps.push(app);
  const ucty = testovaciUcty({ now: () => t.hodiny.ted });
  const jana = ucty.uzivatel('sestra', ['Odběry'], { jmeno: 'Sestra Jana' });
  const hlavicky = () => ucty.relaceZa(jana);
  return { ...t, app, ucty, hlavicky };
}

describe('upozornění přes API', () => {
  type Server = Awaited<ReturnType<typeof server>>;
  const revize = (t: Server, id: string) => revizeVyreseni(t.f2.upozorneni.ziskej(id)!);
  const zapisy = (t: Server) => ({
    kniha: fs.readFileSync(path.join(t.dir, 'upozorneni.jsonl'), 'utf8'),
    udalosti: t.sse.length, cinnosti: t.ucty.zaznamy.length, zmeny: t.zmeny.pocet,
  });
  const naplnit = (t: Awaited<ReturnType<typeof server>>) => {
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'au', volat: true }, START)));
    t.f2.prijmout('hugo-02', davka(udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'cizi', volat: true }, START)));
    const vse = t.f2.upozorneni.vse();
    return { svoje: vse.find((u) => u.citace === 'au')!.id, cizi: vse.find((u) => u.citace === 'cizi')!.id };
  };
  const AKCE = ['prevzit', 'jdu', 'vyreseno', 'ponechat'] as const;

  it('při čtení těla se ze stejné poznámky stane naléhavé přivolání, které nelze jen přečíst', async () => {
    const zmena = vi.fn<() => void>();
    const t = await server(undefined, zmena);
    const headers = t.hlavicky();
    const kniha = t.f2.upozorneni;
    const hlaseni = {
      zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 8',
      cas: new Date(START).toISOString(), popis: 'Přijďte prosím', citace: 'Soukromá věta', zdroj: 'medvidek' as const,
    };
    const { id } = kniha.nahlasit({ ...hlaseni, uroven: 'info', volat: false });
    const nacist = async () => (await t.app.inject({ method: 'GET', url: '/api/upozorneni', headers })).json<Upozorneni[]>()[0];
    const vyresit = (u: Upozorneni) => t.app.inject({
      method: 'POST', url: `/api/upozorneni/${id}/vyreseno`, headers, payload: { revize: u.revize_vyreseni, poznamka: 'Soukromá poznámka' },
    });
    const puvodni = await nacist();
    expect(puvodni.revize_vyreseni).toBe(revize(t, id));
    let poZmene: ReturnType<typeof zapisy> | undefined;
    zmena.mockImplementationOnce(() => {
      const nova = kniha.nahlasit({ ...hlaseni, uroven: 'nalehave', volat: true });
      expect(nova.id).toBe(id);
      poZmene = zapisy(t);
    });
    const stare = await vyresit(puvodni);
    expect(stare.statusCode).toBe(409);
    expect(stare.json()).toEqual({ chyba: ZMENA_UPOZORNENI });
    expect(zapisy(t)).toEqual(poZmene);
    const aktualni = await nacist();
    expect(aktualni).toMatchObject({ id, stav: 'nove', uroven: 'nalehave', volat: true });
    expect(aktualni.revize_vyreseni).not.toBe(puvodni.revize_vyreseni);
    const bezPrevzeti = await vyresit(aktualni);
    expect(bezPrevzeti.statusCode).toBe(409);
    expect(bezPrevzeti.json()).toEqual({ chyba: NEPREVZATE_PRIVOLANI });
    expect(zapisy(t)).toEqual(poZmene);
    expect((await t.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/jdu`, headers })).statusCode).toBe(200);
    const prevzate = await nacist();
    expect(prevzate.revize_vyreseni).not.toBe(aktualni.revize_vyreseni);
    expect((await vyresit(aktualni)).json()).toEqual({ chyba: ZMENA_UPOZORNENI });
    expect((await vyresit(prevzate)).json()).toMatchObject({ id, stav: 'vyreseno', poznamka: 'Soukromá poznámka' });
    const po = zapisy(t);
    expect((await vyresit(prevzate)).json()).toEqual({ chyba: 'Upozornění už bylo vyřešeno.' });
    expect(zapisy(t)).toEqual(po);
    expect(po.kniha).not.toContain('revize_vyreseni');
    expect(kniha.ziskej(id)).not.toHaveProperty('revize_vyreseni');
    expect(JSON.stringify(t.sse)).not.toContain('revize_vyreseni');
    expect(t.ucty.zaznamy.map((z) => z.akce)).toEqual(['jdu_tam', 'vyreseno']);
    expect(JSON.stringify(t.ucty.zaznamy)).not.toContain('Soukromá');
  });

  it('bez přesného těla nevyřídí ani tichou prosbu, přijme poznámku dlouhou 300 znaků', async () => {
    const t = await server();
    const headers = t.hlavicky();
    const { id } = t.f2.upozorneni.nahlasit({
      zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 8',
      cas: new Date(START).toISOString(), uroven: 'info', popis: 'Deka', citace: '', zdroj: 'medvidek', volat: false, prosba: true,
    });
    const r = revize(t, id);
    const poslat = (payload?: object) => t.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/vyreseno`, headers, payload });
    const pred = zapisy(t);
    for (const data of [undefined, {}, [], { poznamka: 'Tajná' }, { revize: null }, { revize: 'A'.repeat(64) },
      { revize: r, jmeno: 'Tajná' }, { revize: r, poznamka: 1 }, { revize: r, poznamka: 'ř'.repeat(301) }]) {
      const chyba = await poslat(data);
      expect(chyba.statusCode).toBe(400);
      expect(chyba.body).not.toContain(r);
      expect(chyba.body).not.toContain('Tajná');
    }
    expect(zapisy(t)).toEqual(pred);
    expect((await poslat({ revize: r, poznamka: 'ř'.repeat(300) })).json()).toMatchObject({
      id, stav: 'vyreseno', poznamka: 'ř'.repeat(300), volat: false,
    });
  });

  it('ani platná revize nedovolí zápis při zamčení během načítání těla', async () => {
    const zamek = vi.fn<() => void>();
    const t = await server(undefined, zamek);
    const { svoje } = naplnit(t);
    t.f2.upozorneni.jdu(svoje, 'Jana');
    const sestra = t.ucty.uzivatel('sestra', ['Odběry']);
    const { token, relace } = t.ucty.sluzba.relace.vytvorit(sestra.id);
    const pred = zapisy(t);
    zamek.mockImplementationOnce(() => t.ucty.sluzba.relace.zamknout(relace));
    const r = await t.app.inject({
      method: 'POST', url: `/api/upozorneni/${svoje}/vyreseno`, headers: { cookie: `${COOKIE}=${token}` },
      payload: { revize: revize(t, svoje), poznamka: 'Soukromá poznámka' },
    });
    expect(zamek).toHaveBeenCalledOnce();
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ chyba: 'Na tuto akci nemáte oprávnění.' });
    expect(zapisy(t)).toEqual(pred);
  });

  it('po předání nepřipojí rozepsanou poznámku k oddělené výzvě ani ke zprávě z domova', async () => {
    const t = await server();
    const headers = t.hlavicky();
    const kniha = t.f2.upozorneni;
    const zprava = {
      zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 8',
      cas: new Date(START).toISOString(), uroven: 'nalehave' as const, popis: 'Důvěrný popis', citace: 'Soukromá věta', zdroj: 'medvidek' as const,
    };
    const { id } = kniha.nahlasit(zprava);
    kniha.jdu(id, 'Eva');
    const pred = revize(t, id);
    kniha.poPredani(zprava.zarizeni);
    const doma = kniha.nahlasit({ ...zprava, domov: true });
    kniha.jdu(doma.id, 'Jana');
    const predOdeslanim = zapisy(t);
    for (const cil of [id, doma.id]) {
      const r = await t.app.inject({
        method: 'POST', url: `/api/upozorneni/${cil}/vyreseno`, headers, payload: { revize: pred, poznamka: 'Původní poznámka' },
      });
      expect(r.statusCode).toBe(409);
      expect(r.json()).toEqual({ chyba: ZMENA_UPOZORNENI });
    }
    expect(zapisy(t)).toEqual(predOdeslanim);
    const fresh = (cil: string) => t.app.inject({
      method: 'POST', url: `/api/upozorneni/${cil}/vyreseno`, headers, payload: { revize: revize(t, cil) },
    });
    expect((await fresh(id)).json()).toMatchObject({ predchozi: true, stav: 'vyreseno' });
    const vyreseno = await fresh(doma.id);
    expect(vyreseno.json()).toMatchObject({ domov: true, stav: 'vyreseno', citace: '' });
    expect(vyreseno.body).not.toMatch(/Soukromá|Důvěrný|Pokoj 8|Původní/);
  });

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
    const hotovo = await t.app.inject({
      method: 'POST', url: `/api/upozorneni/${svoje}/vyreseno`, headers, payload: { revize: revize(t, svoje), poznamka: 'v pořádku' },
    });
    expect(hotovo.json()).toMatchObject({ stav: 'vyreseno', vyreseno_kdo: 'Sestra Jana' });
    const k = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/ponechat`, headers, payload: { ponechat: true } });
    expect(k.json().ponechat).toBe(true);
    expect(t.ucty.zaznamy.map((z) => [z.akce, z.uzivatel?.jmeno, z.reakce_s])).toEqual([
      ['jdu_tam', 'Sestra Jana', 18], ['vyreseno', 'Sestra Jana', 18],
    ]);
    expect((await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/ponechat`, headers, payload: { ponechat: 'ano' } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'POST', url: '/api/upozorneni/nic/jdu', headers })).statusCode).toBe(404);
  });

  it('dvě sestry stejného jména získají pro každý krok jediné potvrzení a jediný zápis', async () => {
    const t = await server();
    const { svoje } = naplnit(t);
    const sestry = ['První poznámka', 'Druhá poznámka'].map((poznamka) => {
      const ucet = t.ucty.uzivatel('sestra', ['Odběry'], { jmeno: 'Sestra Eva' });
      return { id: ucet.id, headers: t.ucty.relaceZa(ucet), poznamka };
    });
    const soubor = path.join(t.dir, 'upozorneni.jsonl');
    const radky = () => fs.readFileSync(soubor, 'utf8').trim().split('\n').length;
    const pred = radky();
    const udalosti = t.sse.length;
    let kontrola: string;
    const odpoved = (akce: 'jdu' | 'vyreseno', sestra: (typeof sestry)[number]) => t.app.inject({
      method: 'POST', url: `/api/upozorneni/${svoje}/${akce}`, headers: sestra.headers,
      payload: akce === 'vyreseno' ? { revize: kontrola, poznamka: sestra.poznamka } : {},
    });
    const soutez = async (akce: 'jdu' | 'vyreseno', chyba: string) => {
      const vysledky = await Promise.all(sestry.map((s) => odpoved(akce, s)));
      expect(vysledky.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      const prvni = vysledky.findIndex((r) => r.statusCode === 200);
      expect(vysledky[prvni].json()).toEqual(t.f2.upozorneni.ziskej(svoje));
      expect(vysledky[1 - prvni].json()).toEqual({ chyba });
      return sestry[prvni];
    };

    const prevzala = await soutez('jdu', 'Upozornění už bylo převzato.');
    expect(t.f2.upozorneni.ziskej(svoje)).toMatchObject({ id: svoje, stav: 'jde', jde_kdo: 'Sestra Eva' });
    t.hodiny.ted += 5_000;
    kontrola = revize(t, svoje);
    const vyresila = await soutez('vyreseno', 'Upozornění už bylo vyřešeno.');
    const hotovo = t.f2.upozorneni.ziskej(svoje);
    expect(hotovo).toMatchObject({ stav: 'vyreseno', vyreseno_kdo: 'Sestra Eva', poznamka: vyresila.poznamka });
    for (const akce of ['vyreseno', 'jdu'] as const) {
      const znovu = await odpoved(akce, vyresila);
      expect(znovu.statusCode).toBe(409);
      expect(znovu.json()).toEqual({ chyba: 'Upozornění už bylo vyřešeno.' });
    }
    expect(t.f2.upozorneni.ziskej(svoje)).toEqual(hotovo);
    expect(radky()).toBe(pred + 2);
    expect(t.sse).toHaveLength(udalosti + 2);
    expect(t.ucty.zaznamy.map((z) => [z.akce, z.uzivatel?.id])).toEqual([
      ['jdu_tam', prevzala.id], ['vyreseno', vyresila.id],
    ]);
  });

  it.each([...AKCE])('po načtení těla znovu ověří oprávnění k oddělení pro %s', async (akce) => {
    const presun = vi.fn<() => void>();
    const t = await server(undefined, presun);
    const { svoje } = naplnit(t);
    const sestra = t.ucty.uzivatel('sestra', ['Odběry']);
    presun.mockImplementationOnce(() => { t.ucty.sluzba.uloziste.upravit(sestra.id, { oddeleni: ['EKG'] }); });
    const r = await t.app.inject({
      method: 'POST', url: `/api/upozorneni/${svoje}/${akce}`, headers: t.ucty.relaceZa(sestra),
      payload: { ponechat: true, poznamka: 'Zkušební poznámka' },
    });
    expect(presun).toHaveBeenCalledOnce();
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ chyba: 'Na tuto akci nemáte oprávnění.' });
    expect(t.f2.upozorneni.ziskej(svoje)).toMatchObject({ stav: 'nove', ponechat: false });
    expect(t.ucty.zaznamy).toEqual([]);
  });

  it('přivolání z domova po eskalaci převezme jiné oddělení jen jednou', async () => {
    const t = await server();
    const { id } = t.f2.upozorneni.nahlasit({
      domov: true, zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'EKG', umisteni: 'Doma',
      cas: new Date(START).toISOString(), uroven: 'nalehave', popis: '', citace: '', zdroj: 'medvidek',
    });
    const headers = t.hlavicky();
    const jdu = (kdo: typeof headers) => t.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/jdu`, headers: kdo });
    expect((await jdu(headers)).statusCode).toBe(403);
    t.hodiny.ted += 21_000;
    await t.f2.eskalovat();
    expect((await jdu(headers)).json()).toMatchObject({ id, domov: true, stav: 'jde', jde_kdo: 'Sestra Jana' });
    const dalsi = await jdu(t.ucty.hlavicky('sestra', ['EKG']));
    expect(dalsi.statusCode).toBe(409);
    expect(dalsi.json()).toEqual({ chyba: 'Upozornění už bylo převzato.' });
    expect(t.ucty.zaznamy).toMatchObject([{ akce: 'jdu_tam', uzivatel: { jmeno: 'Sestra Jana' } }]);
  });

  it('tichou poznámku (volat:false) jde rovnou vyřešit, „Jdu tam“ u ní ne', async () => {
    const t = await server();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'strach z jehly', volat: false }, START)));
    const [{ id }] = t.f2.upozorneni.vse();
    const headers = t.hlavicky();
    expect((await t.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/jdu`, headers })).statusCode).toBe(409);
    const r = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${id}/vyreseno`, headers, payload: { revize: revize(t, id) } });
    expect(r.json()).toMatchObject({ stav: 'vyreseno', vyreseno_kdo: 'Sestra Jana', volat: false });
    const dalsi = await t.app.inject({
      method: 'POST', url: `/api/upozorneni/${id}/vyreseno`, headers: t.ucty.hlavicky('spravce'), payload: { poznamka: 'Pozdě' },
    });
    expect(dalsi.statusCode).toBe(409);
    expect(dalsi.json()).toEqual({ chyba: 'Upozornění už bylo vyřešeno.' });
    expect(t.f2.upozorneni.ziskej(id)).toEqual(r.json());
    expect(t.ucty.zaznamy).toHaveLength(1);
  });

  it.each([
    { prvni: 'jdu', stav: 'jde', chyba: 'Upozornění už bylo převzato.' },
    { prvni: 'prevzit', stav: 'prevzato', chyba: 'Upozornění už bylo převzato.' },
    { prvni: 'vyreseno', stav: 'vyreseno', chyba: 'Upozornění už bylo vyřešeno.' },
  ])('starší „Převzít“ ve stavu $stav nevrátí cizí údaje ani nezopakuje zápis', async ({ prvni, stav, chyba }) => {
    const t = await server();
    const { svoje } = naplnit(t);
    const url = `/api/upozorneni/${svoje}`;
    if (prvni === 'vyreseno') {
      expect((await t.app.inject({ method: 'POST', url: url + '/jdu', headers: t.hlavicky() })).statusCode).toBe(200);
    }
    const prijato = await t.app.inject({
      method: 'POST', url: `${url}/${prvni}`, headers: t.hlavicky(),
      payload: prvni === 'vyreseno' ? { revize: revize(t, svoje), poznamka: 'Soukromá poznámka' } : {},
    });
    expect(prijato.statusCode).toBe(200);
    expect(prijato.json()).toMatchObject({ id: svoje, stav });
    if (stav === 'vyreseno') expect(prijato.json().poznamka).toBe('Soukromá poznámka');
    const soubor = path.join(t.dir, 'upozorneni.jsonl');
    const pred = fs.readFileSync(soubor, 'utf8');
    const udalosti = t.sse.length;
    const cinnosti = t.ucty.zaznamy.length;

    const dalsi = await t.app.inject({
      method: 'POST', url: `${url}/prevzit`, headers: t.ucty.hlavicky('sestra', ['Odběry'], { jmeno: 'Sestra Eva' }),
    });
    expect(dalsi.statusCode).toBe(409);
    expect(dalsi.json()).toEqual({ chyba });
    expect(t.f2.upozorneni.ziskej(svoje)).toEqual(prijato.json());
    expect(fs.readFileSync(soubor, 'utf8')).toBe(pred);
    expect(t.sse).toHaveLength(udalosti);
    expect(t.ucty.zaznamy).toHaveLength(cinnosti);
  });

  it('starší „Převzít“ použije jméno přihlášeného', async () => {
    const t = await server();
    const { svoje } = naplnit(t);
    const p = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/prevzit`, headers: t.hlavicky(), payload: { jmeno: 'Petr' } });
    expect(p.json()).toMatchObject({ stav: 'prevzato', prevzal: 'Sestra Jana' });
    const headers = t.ucty.hlavicky('sestra', ['Odběry'], { jmeno: 'Sestra Eva' });
    const znovu = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/jdu`, headers });
    expect(znovu.statusCode).toBe(409);
    expect(znovu.json()).toEqual({ chyba: 'Upozornění už bylo převzato.' });
    expect(t.f2.upozorneni.ziskej(svoje)).toEqual(p.json());
    const hotovo = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${svoje}/vyreseno`, headers, payload: { revize: revize(t, svoje) } });
    expect(hotovo.json()).toMatchObject({ id: svoje, stav: 'vyreseno', prevzal: 'Sestra Jana', vyreseno_kdo: 'Sestra Eva' });
    expect(t.ucty.zaznamy).toMatchObject([{ akce: 'vyreseno', uzivatel: { jmeno: 'Sestra Eva' } }]);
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
