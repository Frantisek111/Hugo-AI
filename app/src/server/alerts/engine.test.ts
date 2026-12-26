import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';
import { upozorneniProPohled } from '../ucty/pohled.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { verejny } from '../ucty/uloziste.js';

describe('naléhavé upozornění z domova', () => {
  const hlaseni = {
    zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Doma',
    cas: new Date(START).toISOString(), uroven: 'nalehave', popis: 'Naléhavé upozornění z domova',
    citace: '', zdroj: 'medvidek', volat: true,
  } as const;

  it('neukládá soukromé podrobnosti a po restartu jde převzít i vyřešit', async () => {
    const kratceNaPozadi = vi.fn(async () => null);
    const t = testovaciFaze2({ kratceNaPozadi });
    const u = t.f2.upozorneni.nahlasit({
      ...hlaseni, domov: true, citace: 'soukromá citace', replika_id: 'text', duvod: 'soukromý důvod',
      umisteni: 'pokoj 3', popis: 'soukromý popis', prosba: true, vzkaz: 'soukromý vzkaz',
    });
    await t.f2.dokoncit();
    expect(kratceNaPozadi).not.toHaveBeenCalled();
    expect(u).toMatchObject({ domov: true, volat: true, citace: '', umisteni: 'Doma', popis: hlaseni.popis });
    expect(fs.readFileSync(path.join(t.dir, 'upozorneni.jsonl'), 'utf8')).not.toMatch(/soukrom|pokoj 3|replika_id/);
    const poRestartu = testovaciFaze2({ dir: t.dir });
    poRestartu.hodiny.ted += 21_000;
    const kniha = poRestartu.f2.upozorneni;
    expect(kniha.eskalovatVolani()).toMatchObject([{ id: u.id, domov: true, eskalovano: true }]);
    const uzivatel = verejny(testovaciUcty().uzivatel('sestra', ['EKG']));
    const zamcene = upozorneniProPohled(kniha.ziskej(u.id)!, { uzivatel, zamceno: true }, 'EKG');
    expect(zamcene).toMatchObject({ domov: true, popis: '', citace: '' });
    expect(kniha.jdu(u.id, 'Jana')?.u).toMatchObject({ domov: true, stav: 'jde', jde_kdo: 'Jana' });
    expect(kniha.jdu(u.id, 'Eva')?.uz).toBe(true);
    expect(kniha.smazat(() => true)).toBe(0);
    kniha.vyreseno(u.id, 'Jana');
    expect(testovaciFaze2({ dir: t.dir }).f2.upozorneni.ziskej(u.id)).toMatchObject({ domov: true, stav: 'vyreseno', jde_kdo: 'Jana' });
  });

  it.each([
    { citace: '', popis: hlaseni.popis },
    { citace: 'Jiná věta', popis: hlaseni.popis + '!' },
    { citace: 'Jiná věta', popis: 'Něco jiného', konverzaceOd: START - 1000 },
  ])('stejná věta, podobnost ani začátek rozhovoru nepřipojí hlášení z oddělení %o', (zmena) => {
    const t = testovaciFaze2();
    const doma = t.f2.upozorneni.nahlasit({ ...hlaseni, domov: true });
    const kniha = testovaciFaze2({ dir: t.dir }).f2.upozorneni;
    const naOddeleni = kniha.nahlasit({ ...hlaseni, ...zmena });
    expect(naOddeleni.domov).toBeUndefined();
    expect(naOddeleni.id).not.toBe(doma.id);
    const dalsi = kniha.nahlasit({ ...hlaseni, domov: true, cas: new Date(START + 1000).toISOString() });
    expect(dalsi.id).not.toBe(naOddeleni.id);
    expect(kniha.vse()).toHaveLength(3);
  });

  it('starší zápůjčku rozpozná jen podle celé šablony, nikoli podle názvu místnosti', () => {
    const t = testovaciFaze2();
    const stare = t.f2.upozorneni.nahlasit({ ...hlaseni, popis: 'Naléhavé upozornění ze zápůjčky domů' });
    const jine = t.f2.upozorneni.nahlasit({ ...hlaseni, popis: 'Přivolání na oddělení' });
    const kniha = testovaciFaze2({ dir: t.dir }).f2.upozorneni;
    expect(kniha.ziskej(stare.id)?.domov).toBe(true);
    expect(kniha.ziskej(jine.id)?.domov).toBeUndefined();
  });
});

const S = 1000;
const dite = (text: string, ted = START) => udalost({ typ: 'replika', kdo: 'dite', text }, ted);
const znacka = (uroven: 'info' | 'dulezite' | 'nalehave', citace: string, ted = START) =>
  udalost({ typ: 'upozorneni', uroven, popis: citace, citace }, ted);

describe('spojení značky medvídka a klasifikátoru', () => {
  it('jedno upozornění s vyšší úrovní, zdroj "oba", replika v přepisu označená', async () => {
    const t = testovaciFaze2({ klasifikator: async () => ({ uroven: 'nalehave', duvod: 'Dítě se dusí.' }) });
    const replika = dite('Nemůžu… dýchat!');
    t.f2.prijmout('hugo-01', davka(replika, znacka('dulezite', 'nemuzu dychat')));
    await t.f2.dokoncit();
    const vse = t.f2.upozorneni.vse();
    expect(vse).toHaveLength(1);
    expect(vse[0]).toMatchObject({
      zarizeni: 'hugo-01', nazev_zarizeni: 'Medvídek Bruno', umisteni: 'pokoj 12', uroven: 'nalehave', zdroj: 'oba',
      popis: 'nemuzu dychat', duvod: 'Dítě se dusí.', replika_id: `${replika.boot}-${replika.seq}`,
      stav: 'nove', eskalovano: false, ponechat: false,
    });
    expect(t.f2.prepisy.nacti('hugo-01').find((u) => u.typ === 'replika')?.uroven).toBe('nalehave');
    // vyšší úroveň se ohlásí jako 'nove', jinak UI nepípne ani nepošle oznámení
    expect(t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce)).toEqual(['nove', 'nove']);
  });

  it('značka dorazí v pozdější dávce než replika: pořád jedno upozornění, platí vyšší úroveň', async () => {
    const t = testovaciFaze2({ klasifikator: async () => ({ uroven: 'info', duvod: 'chce mámu' }) });
    t.f2.prijmout('hugo-01', davka(dite('Chci maminku')));
    await t.f2.dokoncit();
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'Chci maminku', START + 20 * S)));
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'dulezite', zdroj: 'oba', popis: 'Chci maminku' }]);
    expect(t.f2.prepisy.nacti('hugo-01').find((u) => u.typ === 'replika')?.uroven).toBe('dulezite');
  });

  it('po 2 minutách, u jiné věty nebo jiného medvídka vznikne nové', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('info', 'chci maminku', START - 300 * S)));
    t.f2.prijmout('hugo-01', davka(znacka('info', 'chci maminku', START - 200 * S))); // +100 s: spojí
    t.f2.prijmout('hugo-01', davka(znacka('info', 'chci maminku', START))); // +300 s: nové
    t.f2.prijmout('hugo-01', davka(znacka('info', 'chci čůrat', START)));
    t.f2.prijmout('hugo-02', davka(znacka('info', 'chci maminku', START)));
    expect(t.f2.upozorneni.vse()).toHaveLength(4);
  });

  it('dvě upozornění bez citace s různým popisem se neslijí', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'upozorneni', uroven: 'info', popis: 'a', citace: '' }, START),
      udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: 'b', citace: '' }, START),
    ));
    expect(t.f2.upozorneni.vse()).toHaveLength(2);
  });
});

describe('jeden rozhovor = jedno nevyřízené upozornění', () => {
  const start = (ted: number) => udalost({ typ: 'rozhovor_start' }, ted);
  const konec = (ted: number) => udalost({ typ: 'rozhovor_konec', delka_s: 1, repliky: 1, duvod: 'ticho' }, ted);
  const pravidla = () => testovaciFaze2();
  const akce = (t: ReturnType<typeof pravidla>) => t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce);
  const oznacene = (t: ReturnType<typeof pravidla>) => t.f2.prepisy.nacti('hugo-01').flatMap((u) => (u.typ === 'replika' ? [[u.text, u.uroven]] : []));

  it('další naléhavá věta se přidá k nevyřízenému: první citace zůstane, v přepisu se zvýrazní obě', async () => {
    const t = pravidla();
    t.f2.prijmout('hugo-01', davka(start(START - 30 * S), dite('Strejda mi doma ubližuje', START - 20 * S), znacka('nalehave', 'Strejda mi doma ubližuje', START - 19 * S)));
    await t.f2.dokoncit();
    t.f2.prijmout('hugo-01', davka(dite('On na mě sahá', START)));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'nalehave', citace: 'Strejda mi doma ubližuje', popis: 'Strejda mi doma ubližuje', stav: 'nove' }]);
    expect(oznacene(t)).toEqual([['Strejda mi doma ubližuje', 'nalehave'], ['On na mě sahá', 'nalehave']]);
    expect(akce(t).filter((a) => a === 'nove')).toHaveLength(1);
  });

  it('mírnější věta se přidá bez zvýšení; v přepisu má svou úroveň a nic znovu neupozorní', async () => {
    const t = pravidla();
    t.f2.prijmout('hugo-01', davka(start(START - 30 * S), dite('nemůžu dýchat', START - 20 * S)));
    await t.f2.dokoncit();
    t.f2.prijmout('hugo-01', davka(dite('chci maminku', START)));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'nalehave', citace: 'nemůžu dýchat' }]);
    expect(oznacene(t)).toEqual([['nemůžu dýchat', 'nalehave'], ['chci maminku', 'info']]);
    expect(akce(t)).toEqual(['nove']);
  });

  it('vážnější věta zvýší úroveň, ukáže se v citaci (ne ta první, mírná) a znovu upozorní', async () => {
    const t = pravidla();
    t.f2.prijmout('hugo-01', davka(start(START - 30 * S), dite('chci maminku', START - 20 * S)));
    await t.f2.dokoncit();
    const vazna = dite('táta mě bije', START);
    t.f2.prijmout('hugo-01', davka(vazna));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'nalehave', citace: 'táta mě bije', replika_id: `${vazna.boot}-${vazna.seq}` }]);
    expect(oznacene(t)).toEqual([['chci maminku', 'info'], ['táta mě bije', 'nalehave']]);
    expect(akce(t)).toEqual(['nove', 'nove']);
    expect(t.sse.filter((s) => s.event === 'upozorneni').at(-1)!.data.upozorneni.citace).toBe('táta mě bije');
    expect(pravidla().f2.upozorneni.vse()).toEqual([]);
    expect(testovaciFaze2({ dir: t.dir }).f2.upozorneni.vse()).toMatchObject([{ uroven: 'nalehave', citace: 'táta mě bije' }]);
  });

  it.each([
    ['nový rozhovor', [konec(START - 10 * S), start(START - 5 * S)]],
    ['mezi tím rozhovor skončil', [konec(START - 10 * S)]],
  ])('%s → nové upozornění', async (_n, mezi) => {
    const t = pravidla();
    t.f2.prijmout('hugo-01', davka(start(START - 60 * S), znacka('dulezite', 'au', START - 50 * S), ...mezi, znacka('dulezite', 'bolí to', START)));
    expect(t.f2.upozorneni.vse()).toHaveLength(2);
  });

  it('bez známého začátku rozhovoru, po 10 minutách ticha nebo u jiného medvídka se neslučuje', () => {
    const t = pravidla();
    t.f2.prijmout('hugo-02', davka(znacka('dulezite', 'a', START - 5 * S), znacka('dulezite', 'b', START)));
    t.f2.prijmout('hugo-01', davka(start(START - 700 * S), znacka('dulezite', 'c', START - 660 * S), znacka('dulezite', 'd', START)));
    expect(t.f2.upozorneni.vse()).toHaveLength(4);
  });

  it('převzaté upozornění už nic nepřibírá; pozdější značka k přidané větě ale nezaloží duplicitu', async () => {
    const t = pravidla();
    t.f2.prijmout('hugo-01', davka(start(START - 30 * S), dite('bojím se', START - 20 * S)));
    await t.f2.dokoncit();
    t.f2.prijmout('hugo-01', davka(dite('au to bolí', START - 10 * S)));
    await t.f2.dokoncit();
    t.f2.upozorneni.prevzit(t.f2.upozorneni.vse()[0].id, 'Jana');
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'au to bolí', START - 9 * S)));
    expect(t.f2.upozorneni.vse()).toMatchObject([{ stav: 'prevzato' }]);
    t.f2.prijmout('hugo-01', davka(dite('točí se mi hlava', START)));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse().map((u) => [u.stav, u.citace])).toEqual([['nove', 'točí se mi hlava'], ['prevzato', 'bojím se']]);
  });

  it('po „Nové dítě" se nic nepřidá k chráněnému upozornění předchozího dítěte', async () => {
    const t = pravidla();
    t.hodiny.ted = START - 40 * S;
    t.f2.navstevy.vydat({
      zarizeni: 'hugo-01', nazev_zarizeni: 'Původní Hugo', oddeleni: 'Odběry', umisteni: 'Pokoj 3',
      dite_jmeno: 'Ema', dite_vek: '6', jazyk: 'cs', vysetreni: 'odber',
    });
    t.hodiny.ted = START;
    t.f2.prijmout('hugo-01', davka(start(START - 30 * S), znacka('nalehave', 'věta prvního dítěte', START - 20 * S)));
    t.hodiny.ted += S;
    t.f2.navstevy.ukoncit('hugo-01');
    await t.f2.hooks.noveDite('hugo-01');
    t.jadro.upravZarizeni('hugo-01', { oddeleni: 'EKG', umisteni: 'Pokoj 27', nazev: 'Jiný Hugo' });
    t.hodiny.ted += 10 * S;
    t.f2.prijmout('hugo-01', davka(start(START + 5 * S), znacka('nalehave', 'věta druhého dítěte', START + 6 * S),
      znacka('nalehave', 'opožděná z prvního', START - 5 * S)));
    expect(t.f2.upozorneni.vse().map((u) => u.citace).sort()).toEqual(['opožděná z prvního', 'věta druhého dítěte', 'věta prvního dítěte']);
    expect(t.f2.upozorneni.vse().find((u) => u.citace === 'opožděná z prvního')).toMatchObject({
      predchozi: true, nazev_zarizeni: 'Původní Hugo', oddeleni: 'Odběry', umisteni: 'Pokoj 3',
    });
    expect(t.f2.upozorneni.vse().find((u) => u.citace === 'věta druhého dítěte')).toMatchObject({
      nazev_zarizeni: 'Jiný Hugo', oddeleni: 'EKG', umisteni: 'Pokoj 27',
    });
  });
});

describe('převzetí a eskalace', () => {
  const nalehave = () => znacka('nalehave', 'Strejda mi ubližuje, jmenuju se Ema');

  it('nepřevzaté naléhavé přivolání se po 20 s eskaluje a pošle push bez slov a jména dítěte', async () => {
    const t = testovaciFaze2({ tajne: { NTFY_TOPIC: 'tajne-tema-xyz' } });
    t.nastaveni.upozorneni.ntfy_zapnuto = true;
    t.f2.prijmout('hugo-01', davka(nalehave()));
    t.hodiny.ted += 19 * S;
    await t.f2.eskalovat();
    expect(t.push).toEqual([]);
    t.hodiny.ted += 2 * S;
    await t.f2.eskalovat();
    await t.f2.eskalovat();
    expect(t.f2.upozorneni.vse()[0].eskalovano).toBe(true);
    expect(t.push).toHaveLength(1);
    expect(t.push[0].url).toBe('https://ntfy.sh/tajne-tema-xyz');
    expect(t.push[0].telo).toBe('Medvídek Bruno, pokoj 12: naléhavé upozornění');
    expect(t.push[0].hlavicky.Priority).toBe('5');
    // v textu ani hlavičkách není jméno dítěte (Ema) ani nic z jeho věty
    expect(JSON.stringify([t.push[0].telo, t.push[0].hlavicky])).not.toMatch(/\bEma\b|Strejda|ubli|jmenuju/i);
  });

  it('převzetí eskalaci zastaví', async () => {
    const t = testovaciFaze2({ tajne: { NTFY_TOPIC: 'tema' } });
    t.nastaveni.upozorneni.ntfy_zapnuto = true;
    t.f2.prijmout('hugo-01', davka(nalehave()));
    const { id } = t.f2.upozorneni.vse()[0];
    t.hodiny.ted += 60 * S;
    expect(t.f2.upozorneni.prevzit(id, 'Sestra Jana')).toMatchObject({ stav: 'prevzato', prevzal: 'Sestra Jana', prevzato_cas: new Date(START + 60 * S).toISOString() });
    // druhé kliknutí původního převzetí nepřepíše
    expect(t.f2.upozorneni.prevzit(id, 'Někdo jiný')?.prevzal).toBe('Sestra Jana');
    t.hodiny.ted += 600 * S;
    await t.f2.eskalovat();
    expect(t.f2.upozorneni.vse()[0].eskalovano).toBe(false);
    expect(t.push).toEqual([]);
    expect(t.f2.upozorneni.prevzit('neexistuje', 'x')).toBeUndefined();
  });

  it('nižší úrovně se neeskalují; bez zapnutého ntfy nebo tématu se nic neposílá', async () => {
    const t = testovaciFaze2({ tajne: { NTFY_TOPIC: 'tema' } });
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'au'), znacka('nalehave', 'pomoc')));
    t.hodiny.ted += 200 * S;
    await t.f2.eskalovat(); // ntfy_zapnuto = false
    expect(t.f2.upozorneni.vse().map((u) => u.eskalovano)).toEqual([true, false]);
    expect(t.push).toEqual([]);
  });

  it('neúspěšný push zkouší znovu, dokud neprojde nebo někdo upozornění nepřevezme', async () => {
    const t = testovaciFaze2({ tajne: { NTFY_TOPIC: 'tajne-tema-xyz' } });
    t.nastaveni.upozorneni.ntfy_zapnuto = true;
    const varovani = vi.spyOn(console, 'warn').mockImplementation(() => {});
    t.sit.odpoved = 500;
    t.f2.prijmout('hugo-01', davka(nalehave()));
    t.hodiny.ted += 130 * S;
    await t.f2.eskalovat();
    await t.f2.eskalovat();
    expect(t.push).toHaveLength(2);
    t.sit.odpoved = 200;
    await t.f2.eskalovat();
    await t.f2.eskalovat();
    expect(t.push).toHaveLength(3);
    expect(varovani.mock.calls.flat().join(' ')).not.toContain('tajne-tema-xyz');
    varovani.mockRestore();
  });

  it('když se po převzetí zvýší úroveň na naléhavé, upozornění se znovu otevře', async () => {
    let uroven: 'dulezite' | 'nalehave' = 'dulezite';
    let pust!: () => void;
    const brzda = new Promise<void>((r) => { pust = r; });
    const t = testovaciFaze2({ klasifikator: async () => { await brzda; return { uroven, duvod: 'x' }; } });
    t.f2.prijmout('hugo-01', davka(dite('nemůžu dýchat'), znacka('dulezite', 'nemůžu dýchat')));
    const { id } = t.f2.upozorneni.vse()[0];
    t.f2.upozorneni.prevzit(id, 'Jana');
    uroven = 'nalehave';
    pust();
    await t.f2.dokoncit();
    const u = t.f2.upozorneni.vse()[0];
    expect(u).toMatchObject({ id, uroven: 'nalehave', stav: 'nove', eskalovano: false });
    expect(u.prevzal).toBeUndefined();
    // i po restartu
    const po = testovaciFaze2({ dir: t.dir }).f2.upozorneni.vse()[0];
    expect(po).toMatchObject({ stav: 'nove', uroven: 'nalehave' });
    expect(po.prevzal).toBeUndefined();
  });
});

describe('úložiště upozornění', () => {
  it('stav přežije restart přehráním jsonl, i s useknutým posledním řádkem', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'a'), znacka('info', 'b')));
    const [a] = t.f2.upozorneni.vse();
    t.f2.upozorneni.ponechat(a.id, true);
    t.f2.upozorneni.prevzit(a.id, 'Jana');
    fs.appendFileSync(path.join(t.dir, 'upozorneni.jsonl'), '{"typ":"zmena","id":"'); // pád uprostřed zápisu
    const t2 = testovaciFaze2({ dir: t.dir });
    expect(t2.f2.upozorneni.vse()).toEqual(t.f2.upozorneni.vse());
    // další zápis se nesmí slepit s useknutým řádkem
    t2.f2.prijmout('hugo-01', davka(znacka('nalehave', 'po pádu', START + 4 * 60 * S)));
    expect(testovaciFaze2({ dir: t.dir }).f2.upozorneni.vse().map((u) => u.citace)).toContain('po pádu');
  });

  it('řadí nevyřízená před převzatá, pak podle naléhavosti a času', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(
      znacka('nalehave', 'vyřízené', START - 5 * S), znacka('info', 'info', START), znacka('dulezite', 'starší', START - 10 * S),
      znacka('dulezite', 'novější', START), znacka('nalehave', 'hoří', START - 100 * S),
    ));
    t.f2.upozorneni.prevzit(t.f2.upozorneni.vse().find((u) => u.citace === 'vyřízené')!.id, 'J');
    expect(t.f2.getUpozorneni().map((u) => u.citace)).toEqual(['hoří', 'novější', 'starší', 'info', 'vyřízené']);
  });

  it('snapshot obsahuje nevyřízená a převzatá za posledních 24 h', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('info', 'nevyřízené'), znacka('info', 'převzaté')));
    t.f2.upozorneni.prevzit(t.f2.upozorneni.vse().find((u) => u.citace === 'převzaté')!.id, 'J');
    expect(t.f2.hooks.snapshot().upozorneni).toHaveLength(2);
    t.hodiny.ted += 25 * 3600 * S;
    expect(t.f2.hooks.snapshot().upozorneni.map((u) => u.citace)).toEqual(['nevyřízené']);
  });

  it('fáze 2 posílá plné znění; co smí kdo vidět, rozhoduje pohled (ucty/pohled.ts)', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('info', 'chci maminku')));
    expect(t.f2.hooks.snapshot()).toMatchObject({ pinNastaven: false, upozorneni: [{ citace: 'chci maminku' }] });
  });

  it('po „Jdu tam“ zůstane přivolání ve snapshotu, aby ostatní viděli, kdo jde', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'pomoc')));
    t.f2.upozorneni.jdu(t.f2.upozorneni.vse()[0].id, 'Novotná');
    t.hodiny.ted += 25 * 3600 * S;
    expect(t.f2.hooks.snapshot().upozorneni).toMatchObject([{ stav: 'jde', jde_kdo: 'Novotná' }]);
  });
});

describe('přivolání při předání medvídka', () => {
  const h = {
    zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'Ordinace 2',
    cas: new Date(START).toISOString(), uroven: 'nalehave', popis: 'Dítě volá sestru',
    citace: 'Přijďte prosím', replika_id: 'p-1', zdroj: 'medvidek', volat: true,
  } as const;

  it.each([
    { zmena: {}, restart: false },
    { zmena: {}, restart: true },
    { zmena: { citace: 'Haló', popis: 'Dítě volá sestru!' }, restart: true },
    { zmena: { citace: 'Bojím se', popis: 'Chce doprovod', konverzaceOd: START - S }, restart: true },
  ])('stejná věta, popis ani shodná sekunda nového rozhovoru nepřevezmou staré volání (%#)', async ({ zmena, restart }) => {
    const t = testovaciFaze2();
    const puvodni = t.f2.upozorneni.nahlasit(h);
    await t.f2.hooks.noveDite(h.zarizeni);
    const po = restart ? testovaciFaze2({ dir: t.dir }) : t;
    const k = po.f2.upozorneni;
    const nove = k.nahlasit({ ...h, ...zmena });
    expect(nove.id).not.toBe(puvodni.id);
    expect(nove.predchozi).toBeUndefined();
    expect(k.vse()).toHaveLength(2);
    expect(k.ziskej(puvodni.id)).toMatchObject({ predchozi: true, stav: 'nove', volat: true, citace: h.citace });
    expect(k.ziskej(puvodni.id)?.replika_id).toBeUndefined();
    expect(k.jdu(nove.id, 'Jana')?.u.stav).toBe('jde');
    po.hodiny.ted += 19 * S;
    expect(k.eskalovatVolani()).toEqual([]);
    po.hodiny.ted += S;
    expect(k.eskalovatVolani()).toMatchObject([{ id: puvodni.id, predchozi: true }]);
    expect(k.jdu(puvodni.id, 'Eva')?.u.jde_kdo).toBe('Eva');
    expect(k.vyreseno(puvodni.id, 'Eva')?.u.stav).toBe('vyreseno');
    expect(k.ziskej(nove.id)).toMatchObject({ stav: 'jde', jde_kdo: 'Jana', eskalovano: false });
    const znovu = testovaciFaze2({ dir: t.dir }).f2.upozorneni;
    expect(znovu.nahlasit({ ...h, ...zmena }).id).toBe(nove.id);
    expect(znovu.ziskej(puvodni.id)?.predchozi).toBe(true);
  });

  it('rozpracované přivolání nepřepíše starší klient ani po předání medvídka', async () => {
    const t = testovaciFaze2();
    const u = t.f2.upozorneni.nahlasit(h);
    t.f2.upozorneni.jdu(u.id, 'Jana');
    expect(t.f2.upozorneni.prevzit(u.id, 'Jiná sestra')).toMatchObject({ stav: 'jde', jde_kdo: 'Jana' });
    await t.f2.hooks.noveDite(h.zarizeni);
    t.hodiny.ted += 25 * 3600 * S;
    expect(t.f2.hooks.snapshot().upozorneni).toMatchObject([{ id: u.id, stav: 'jde', predchozi: true }]);
    expect(t.f2.upozorneni.vyreseno(u.id, 'Jana')?.u.stav).toBe('vyreseno');
    expect(t.f2.upozorneni.prevzit(u.id, 'Jiná sestra')).toMatchObject({ stav: 'vyreseno' });
  });

  it('ponechaná prosba se nespojí s novou ani při smazání zařízení a opětovném použití stejného ID', async () => {
    const t = testovaciFaze2();
    const vzkaz = { ...h, uroven: 'info', prosba: true, vzkaz: 'Prosí o pití.' } as const;
    const stare = t.f2.upozorneni.nahlasit(vzkaz);
    t.f2.upozorneni.ponechat(stare.id, true);
    await t.f2.hooks.smazano(h.zarizeni);
    const k = testovaciFaze2({ dir: t.dir }).f2.upozorneni;
    expect(k.nahlasit(vzkaz).id).not.toBe(stare.id);
    expect(k.ziskej(stare.id)).toMatchObject({ predchozi: true, ponechat: true });
  });

  it('pozná staré volání po restartu uprostřed předání i bez čísla ve starém souboru', async () => {
    const t = testovaciFaze2();
    await t.f2.hooks.noveDite(h.zarizeni);
    const stare = t.f2.upozorneni.nahlasit(h);
    const soubor = path.join(t.dir, 'upozorneni.jsonl');
    const data = fs.readFileSync(soubor, 'utf8');
    // Simulace výpadku mezi zápisem hranice a přepsáním upozornění.
    await t.f2.hooks.noveDite(h.zarizeni);
    for (const radky of [data, JSON.stringify({ typ: 'nove', upozorneni: stare }) + '\n']) {
      fs.writeFileSync(soubor, radky);
      const k = testovaciFaze2({ dir: t.dir }).f2.upozorneni;
      expect(k.ziskej(stare.id)?.predchozi).toBe(true);
      expect(k.nahlasit(h).id).not.toBe(stare.id);
      expect(k.vse()).toHaveLength(2);
    }
  });

  it('už po předání nesvěří ponechanou větu nové žádosti o lepší popis', async () => {
    const zkratit = vi.fn(async () => null);
    const t = testovaciFaze2({ kratceNaPozadi: zkratit });
    t.f2.upozorneni.nahlasit(h);
    await t.f2.hooks.noveDite(h.zarizeni);
    await t.f2.dokoncit();
    expect(zkratit).not.toHaveBeenCalled();
  });
});
