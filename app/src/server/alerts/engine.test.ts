import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';

const S = 1000;
const dite = (text: string, ted = START) => udalost({ typ: 'replika', kdo: 'dite', text }, ted);
const znacka = (uroven: 'info' | 'dulezite' | 'nalehave', citace: string, ted = START) =>
  udalost({ typ: 'upozorneni', uroven, popis: `popis medvídka ${uroven}`, citace }, ted);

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
      popis: 'popis medvídka dulezite', duvod: 'Dítě se dusí.', replika_id: `${replika.boot}-${replika.seq}`,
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
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'dulezite', zdroj: 'oba', popis: 'popis medvídka dulezite' }]);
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
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'nalehave', citace: 'Strejda mi doma ubližuje', popis: 'popis medvídka nalehave', stav: 'nove' }]);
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
    t.f2.prijmout('hugo-01', davka(start(START - 30 * S), znacka('nalehave', 'věta prvního dítěte', START - 20 * S)));
    t.hodiny.ted += S;
    await t.f2.hooks.noveDite('hugo-01');
    t.hodiny.ted += 10 * S;
    t.f2.prijmout('hugo-01', davka(start(START + 5 * S), znacka('nalehave', 'věta druhého dítěte', START + 6 * S),
      znacka('nalehave', 'opožděná z prvního', START - 5 * S)));
    expect(t.f2.upozorneni.vse().map((u) => u.citace).sort()).toEqual(['opožděná z prvního', 'věta druhého dítěte', 'věta prvního dítěte']);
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
    t2.f2.prijmout('hugo-01', davka(znacka('nalehave', 'po pádu')));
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

  it('s PINem snapshot a SSE skryjí slova dítěte kromě nevyřízených naléhavých', () => {
    const t = testovaciFaze2({ tajne: { STAFF_PIN: '2468' } });
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'věta naléhavá'), znacka('dulezite', 'věta důležitá')));
    const snimek = () => Object.fromEntries(t.f2.hooks.snapshot().upozorneni.map((u) => [u.uroven, u]));
    expect(t.f2.hooks.snapshot().pinNastaven).toBe(true);
    expect(snimek().nalehave).toMatchObject({ citace: 'věta naléhavá', popis: 'popis medvídka nalehave' });
    expect(snimek().dulezite).toMatchObject({ citace: '', popis: '', umisteni: 'pokoj 12', uroven: 'dulezite' });
    expect(JSON.stringify(t.sse)).not.toContain('věta důležitá');
    expect(JSON.stringify(t.sse)).toContain('věta naléhavá');
    t.f2.upozorneni.prevzit(snimek().nalehave.id, 'Jana');
    expect(snimek().nalehave).toMatchObject({ citace: '', popis: '', prevzal: 'Jana' });
    expect(t.sse.at(-1)!.data.upozorneni.citace).toBe('');
    expect(t.f2.getUpozorneni().map((u) => u.citace)).toContain('věta naléhavá'); // server a relace vidí vše
  });

  it('bez PINu se nic neskrývá', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('info', 'chci maminku')));
    expect(t.f2.hooks.snapshot()).toMatchObject({ pinNastaven: false, upozorneni: [{ citace: 'chci maminku' }] });
  });
});
