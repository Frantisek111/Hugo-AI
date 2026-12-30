import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { jakoRadky } from '../events/soubory.js';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';

const S = 1000;
const znacka = (uroven: 'info' | 'dulezite' | 'nalehave', citace: string, volat?: boolean, ted = START) =>
  udalost({ typ: 'upozorneni', uroven, popis: citace, citace, ...(volat === undefined ? {} : { volat }) }, ted);

describe('FÁZE 4: přivolání sestry (volat)', () => {
  it('volat chybí: naléhavé volá, důležité je jen poznámka; oddělení se uloží', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'pomoc'), znacka('dulezite', 'bojím se', undefined, START + 5 * 60_000 * 3)));
    const vse = t.f2.upozorneni.vse();
    expect(vse.find((u) => u.uroven === 'nalehave')?.volat).toBe(true);
    expect(vse.find((u) => u.uroven === 'dulezite')?.volat).toBe(false);
    expect(vse.every((u) => typeof u.oddeleni === 'string')).toBe(true);
  });

  it('volat:true u důležitého → volání; Jdu tam → jde, druhé kliknutí nepřepíše; pak Vyřešeno s poznámkou', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'chci za maminkou', true)));
    const { id, volat } = t.f2.upozorneni.vse()[0];
    expect(volat).toBe(true);
    t.hodiny.ted += 18 * S;
    const r = t.f2.upozorneni.jdu(id, 'Novotná')!;
    expect(r.reakce_s).toBe(18);
    expect(r.u).toMatchObject({ stav: 'jde', jde_kdo: 'Novotná', jde_cas: new Date(START + 18 * S).toISOString() });
    t.hodiny.ted += 120 * S;
    expect(t.f2.upozorneni.jdu(id, 'Jiná')).toEqual({ ...r, uz: true });
    const v = t.f2.upozorneni.vyreseno(id, 'Novotná', '  maminka přišla ')!;
    expect(v.u).toMatchObject({ stav: 'vyreseno', vyreseno_kdo: 'Novotná', poznamka: 'maminka přišla' });
    expect(v.reakce_s).toBe(138);
    t.hodiny.ted += 30 * S;
    const pocet = t.sse.length;
    expect(t.f2.upozorneni.vyreseno(id, 'Jiná', 'jiná poznámka')).toEqual({ ...v, uz: true });
    expect(t.f2.upozorneni.jdu(id, 'Jiná')).toEqual({ u: v.u, uz: true, reakce_s: 18 });
    expect(t.sse).toHaveLength(pocet);
  });

  it('staré převzetí přežije restart a umožní vyřešení bez přepisu prvního podpisu', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'pomoc')));
    const [{ id }] = t.f2.upozorneni.vse();
    t.hodiny.ted += 9 * S;
    const prijato = t.f2.upozorneni.prevzit(id, 'Jana')!;
    const po = testovaciFaze2({ dir: t.dir });
    po.hodiny.ted += 30 * S;
    expect(po.f2.upozorneni.jdu(id, 'Eva')).toEqual({ u: prijato, uz: true, reakce_s: 9 });
    expect(po.sse).toHaveLength(0);
    const vysledek = po.f2.upozorneni.vyreseno(id, 'Eva', 'hotovo')!;
    expect(vysledek).toMatchObject({ uz: false, reakce_s: 30, u: {
      stav: 'vyreseno', prevzal: 'Jana', prevzato_cas: prijato.prevzato_cas, vyreseno_kdo: 'Eva', poznamka: 'hotovo',
    } });
    expect(vysledek.u.jde_kdo).toBeUndefined();
    expect(testovaciFaze2({ dir: t.dir }).f2.upozorneni.ziskej(id)).toEqual(vysledek.u);
  });

  it.each(['a'.repeat(64), 'vadná revize'])('revize na řádku nove i zmena se při přehrání a přepisu zahodí (%#)', (revize_vyreseni) => {
    const { dir } = testovaciFaze2();
    const soubor = path.join(dir, 'upozorneni.jsonl');
    const cas = new Date(START).toISOString();
    const volani = {
      id: 'a', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'Pokoj 8', cas,
      uroven: 'nalehave', popis: 'Přivolání', citace: 'Pomoc', zdroj: 'medvidek',
      stav: 'nove', volat: true, eskalovano: false, ponechat: false,
    };
    const prevzeti = { stav: 'prevzato', prevzal: 'Jana', prevzato_cas: cas };
    const prijate = { ...volani, id: 'b', ...prevzeti };
    fs.writeFileSync(soubor, jakoRadky([
      { typ: 'nove', upozorneni: { ...volani, revize_vyreseni } },
      { typ: 'nove', upozorneni: { ...volani, id: 'b' } },
      { typ: 'zmena', id: 'b', cas, zmena: { ...prevzeti, revize_vyreseni } },
      // Po vypršení poznámky retence přepíše soubor včetně obou volání.
      { typ: 'nove', upozorneni: { ...volani, id: 'c', uroven: 'info', volat: false } },
    ]));

    const t = testovaciFaze2({ dir });
    t.hodiny.ted += 25 * 3600 * S;
    expect(t.f2.upozorneni.ziskej('a')).toStrictEqual(volani);
    expect(t.f2.upozorneni.ziskej('b')).toStrictEqual(prijate);
    t.f2.smazatStare();
    expect(t.f2.hooks.snapshot().upozorneni).toStrictEqual([volani, prijate]);
    const obsah = fs.readFileSync(soubor, 'utf8');
    expect(obsah).not.toContain('revize_vyreseni');
    expect(obsah).not.toContain(revize_vyreseni);
    expect(testovaciFaze2({ dir }).f2.upozorneni.vse()).toStrictEqual([volani, prijate]);
  });

  it('převzaté naléhavé volání bez volat zůstane po úklidu a předání viditelné až do vyřešení', async () => {
    const t = testovaciFaze2();
    const { id } = t.f2.upozorneni.nahlasit({
      zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 8',
      cas: new Date(START).toISOString(), uroven: 'nalehave', popis: 'Přivolání', citace: 'Pomoc',
      replika_id: 'p-1', zdroj: 'medvidek',
    });
    t.hodiny.ted += 9 * S;
    const prijato = t.f2.upozorneni.prevzit(id, 'Jana')!;
    await t.f2.dokoncit();
    // Starý formát po úklidu obsahuje jediný řádek bez příznaku volat.
    const soubor = path.join(t.dir, 'upozorneni.jsonl');
    fs.writeFileSync(soubor, JSON.stringify({ typ: 'nove', upozorneni: { ...prijato, volat: undefined } }) + '\n');

    const dalsi = testovaciFaze2({ dir: t.dir });
    dalsi.hodiny.ted += 25 * 3600 * S;
    dalsi.f2.smazatStare();
    expect(dalsi.f2.hooks.snapshot().upozorneni).toEqual([prijato]);
    await dalsi.f2.hooks.noveDite('hugo-01');
    const po = testovaciFaze2({ dir: t.dir });
    po.hodiny.ted = dalsi.hodiny.ted;
    const [stare] = po.f2.hooks.snapshot().upozorneni;
    expect(stare).toMatchObject({
      id, stav: 'prevzato', prevzal: 'Jana', prevzato_cas: prijato.prevzato_cas,
      predchozi: true, volat: true, umisteni: 'Pokoj 8', oddeleni: 'Odběry',
    });
    expect(stare.replika_id).toBeUndefined();
    expect(po.f2.upozorneni.jdu(id, 'Eva')).toEqual({ u: stare, uz: true, reakce_s: 9 });
    await po.f2.eskalovat();
    expect(po.sse).toHaveLength(0);
    expect(po.push).toHaveLength(0);

    const vyreseno = po.f2.upozorneni.vyreseno(id, 'Eva')!;
    expect(vyreseno.u).toMatchObject({ stav: 'vyreseno', prevzal: 'Jana', vyreseno_kdo: 'Eva' });
    expect(po.f2.hooks.snapshot().upozorneni).toEqual([vyreseno.u]);
    po.hodiny.ted += 25 * 3600 * S;
    expect(po.f2.hooks.snapshot().upozorneni).toEqual([]);
    po.f2.smazatStare();
    expect(testovaciFaze2({ dir: t.dir }).f2.upozorneni.vse()).toEqual([]);
  });

  it('eskalace: naléhavé po 20 s, důležité po 60 s, jen bez Jdu tam; tichá poznámka nikdy', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'ubližuje mi', true)));
    t.f2.prijmout('hugo-02', davka(znacka('dulezite', 'bolí mě to', true)));
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'mám strach z jehly', false)));
    t.hodiny.ted += 21 * S;
    await t.f2.eskalovat();
    const po21 = Object.fromEntries(t.f2.upozorneni.vse().map((u) => [u.citace, Boolean(u.eskalovano_cas)]));
    expect(po21).toEqual({ 'ubližuje mi': true, 'bolí mě to': false, 'mám strach z jehly': false });
    t.hodiny.ted += 40 * S;
    await t.f2.eskalovat();
    const po61 = Object.fromEntries(t.f2.upozorneni.vse().map((u) => [u.citace, Boolean(u.eskalovano_cas)]));
    expect(po61).toEqual({ 'ubližuje mi': true, 'bolí mě to': true, 'mám strach z jehly': false });
  });

  it('Jdu tam včas eskalaci zastaví', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'nemůžu dýchat', true)));
    const { id } = t.f2.upozorneni.vse()[0];
    t.hodiny.ted += 10 * S;
    t.f2.upozorneni.jdu(id, 'Novotná');
    t.hodiny.ted += 60 * S;
    await t.f2.eskalovat();
    expect(t.f2.upozorneni.vse()[0].eskalovano_cas).toBeUndefined();
  });

  it('z tiché poznámky se stane volání, když medvídek později zavolá (ohlásí se jako nové)', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'bojím se jehly', false)));
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'bojím se jehly', true, START + 5 * S)));
    const vse = t.f2.upozorneni.vse();
    expect(vse).toHaveLength(1);
    expect(vse[0]).toMatchObject({ volat: true, stav: 'nove' });
    expect(t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce)).toEqual(['nove', 'nove']);
  });

  it('retence: nevyřízené naléhavé (nove i jde) se nesmaže, vyřešené ano', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'a', true), znacka('nalehave', 'b', true, START + 11 * 60_000)));
    const [u1, u2] = t.f2.upozorneni.vse();
    t.f2.upozorneni.jdu(u1.id, 'X');
    t.f2.upozorneni.vyreseno(u2.id, 'X');
    const smazano = t.f2.upozorneni.smazat(() => true);
    expect(smazano).toBe(1);
    expect(t.f2.upozorneni.vse().map((u) => u.id)).toEqual([u1.id]);
  });
});

describe('FÁZE 6: prosba dítěte', () => {
  const prosba = (citace: string, vzkaz: string, ted = START, volat?: boolean) =>
    udalost({ typ: 'upozorneni', uroven: 'info', popis: vzkaz, citace, prosba: true, vzkaz, ...(volat === undefined ? {} : { volat }) }, ted);

  it('uloží prosbu se vzkazem, bez volat se volá; nespojí se s jiným upozorněním z rozhovoru', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'rozhovor_start' }, START),
      znacka('dulezite', 'bojím se', true, START + S),
      prosba('je mi zima', '  Je mu zima, chce deku ', START + 5 * S),
    ));
    const vse = t.f2.upozorneni.vse();
    expect(vse).toHaveLength(2);
    const p = vse.find((u) => u.prosba)!;
    expect(p).toMatchObject({ prosba: true, vzkaz: 'Je mu zima, chce deku', citace: 'je mi zima', volat: true, stav: 'nove' });
  });

  it('Vyřizuji = jdu; bez něj eskaluje po 60 s; v přepisu zůstane prosba i vzkaz', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(prosba('chci pít', 'Chce pít', START, true), prosba('chci maminku', 'Chce maminku', START + 2 * S, true)));
    const [a, b] = t.f2.upozorneni.vse();
    t.f2.upozorneni.jdu(a.id, 'Novotná');
    t.hodiny.ted += 61 * S;
    await t.f2.eskalovat();
    expect(t.f2.upozorneni.ziskej(a.id)).toMatchObject({ stav: 'jde', jde_kdo: 'Novotná' });
    expect(t.f2.upozorneni.ziskej(a.id)!.eskalovano_cas).toBeUndefined();
    expect(t.f2.upozorneni.ziskej(b.id)!.eskalovano_cas).toBeTruthy();
    const prepis = t.f2.prepisy.nacti('hugo-01').filter((u) => u.typ === 'upozorneni');
    expect(prepis.some((u) => u.typ === 'upozorneni' && u.prosba && u.vzkaz === 'Chce pít')).toBe(true);
  });
});

describe('FÁZE 8: pojistka proti opakovaným notifikacím', () => {
  const upo = (popis: string, ted: number, z: { uroven?: 'info' | 'dulezite' | 'nalehave'; volat?: boolean; zarizeni?: string } = {}) =>
    udalost({ typ: 'upozorneni', uroven: z.uroven ?? 'dulezite', popis, citace: `věta ${ted}`, volat: z.volat ?? false }, ted);
  it('velmi podobné upozornění od stejného medvídka do 3 minut zvýší počítadlo původního', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(upo('Dítě se bojí jehly', START)));
    t.f2.prijmout('hugo-01', davka(upo('dítě se moc bojí jehly.', START + 60 * S)));
    const vse = t.f2.upozorneni.vse();
    expect(vse).toHaveLength(1);
    expect(vse[0]).toMatchObject({ id: vse[0].id, opakovani: 2 });
    expect(vse[0].potlaceno).toBeUndefined();
    expect(t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce)).toEqual(['nove', 'zmena']);
  });

  it('po 3 minutách, jiný popis nebo jiný medvídek zůstane samostatné upozornění', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(upo('Dítě se bojí jehly', START)));
    t.f2.prijmout('hugo-01', davka(upo('Dítě se bojí jehly', START + 4 * 60 * S)));
    t.f2.prijmout('hugo-01', davka(upo('Chce za maminkou', START + 4 * 60 * S + 10 * S)));
    t.f2.prijmout('hugo-02', davka(upo('Dítě se bojí jehly', START + 30 * S)));
    expect(t.f2.upozorneni.vse()).toHaveLength(4);
  });

  it('opakované přivolání se připojí k nevyřízenému volání a zvýší počítadlo', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(upo('Dítě se bojí jehly', START)));
    t.f2.prijmout('hugo-01', davka(upo('Dítě se bojí jehly', START + 30 * S, { volat: true })));
    t.f2.prijmout('hugo-01', davka(upo('dítě se moc bojí jehly', START + 50 * S, { volat: true })));
    const vse = t.f2.upozorneni.vse();
    expect(vse).toHaveLength(1);
    expect(vse[0]).toMatchObject({ volat: true, stav: 'nove', opakovani: 3 });
  });

  it('nové přivolání po vyřešení podobného upozornění vytvoří samostatné volání', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(upo('Dítě se bojí jehly', START, { volat: true })));
    const puvodni = t.f2.upozorneni.vse()[0];
    t.f2.upozorneni.vyreseno(puvodni.id, 'Novotná');
    t.f2.prijmout('hugo-01', davka(upo('dítě se moc bojí jehly', START + 30 * S, { volat: true })));
    const vse = t.f2.upozorneni.vse();
    expect(vse).toHaveLength(2);
    const nove = vse.find((u) => u.id !== puvodni.id)!;
    expect(nove).toMatchObject({ volat: true, stav: 'nove' });
    expect(nove.potlaceno).toBeUndefined();
  });

  it('opakovaná prosba se spojí jen s podobnou nevyřízenou prosbou', () => {
    const t = testovaciFaze2();
    const prosba = (citace: string, popis: string, ted: number) => udalost({
      typ: 'upozorneni', uroven: 'info', popis, citace, volat: true, prosba: true, vzkaz: 'Chce deku',
    }, ted);
    t.f2.prijmout('hugo-01', davka(prosba('je mi zima', 'je mu zima chce deku', START)));
    t.f2.prijmout('hugo-01', davka(prosba('je mu chladno', 'je mu zima chce deku', START + 30 * S)));
    const puvodni = t.f2.upozorneni.vse()[0];
    expect(t.f2.upozorneni.vse()).toHaveLength(1);
    expect(puvodni.opakovani).toBe(2);

    t.f2.upozorneni.vyreseno(puvodni.id, 'Novotná');
    t.f2.prijmout('hugo-01', davka(prosba('je mu zase zima', 'je mu zima chce deku', START + 60 * S)));
    expect(t.f2.upozorneni.vse()).toHaveLength(2);
  });
});

describe('FÁZE 9: prosba se nesloučí s jiným upozorněním (#50)', () => {
  it('podobný popis, ale jedno je prosba: zůstanou dvě upozornění', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: 'Dítě chce za maminkou', citace: 'a', volat: true }, START)));
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'upozorneni', uroven: 'info', popis: 'Dítě chce za maminkou', citace: 'b', prosba: true, vzkaz: 'Chce maminku' }, START + 30 * S)));
    expect(t.f2.upozorneni.vse()).toHaveLength(2);
  });
});
