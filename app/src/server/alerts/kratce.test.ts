import { describe, expect, it } from 'vitest';
import { KRATCE_MAX, type Upozorneni } from '../../shared/udalosti.js';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';
import { upozorneniProPohled } from '../ucty/pohled.js';
import { doplnitKratce, kratceClaudem, kratceRychle, kratceZPravidel, zkratit, type KlientKratce } from './kratce.js';

const PRIKLAD = 'Dítě si stěžuje, že mu je zima na nohy, což je běžná drobná potřeba, nejde o bolest ani o známky ohrožení.';

const u = (z: Partial<Upozorneni> = {}): Upozorneni => ({
  id: 'u1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'pokoj 12', cas: '2026-11-28T10:00:00.000Z',
  uroven: 'info', popis: '', citace: '', zdroj: 'medvidek', stav: 'nove', volat: false, eskalovano: false, ponechat: false, ...z,
});

/** falešný klient Anthropic: vrátí zadaný vstup nástroje, nebo vyhodí chybu */
function stub(vstup: unknown, chyba = false): KlientKratce & { volani: unknown[] } {
  const volani: unknown[] = [];
  return {
    volani,
    messages: {
      async create(p: unknown) {
        volani.push(p);
        if (chyba) throw new Error('HTTP 529');
        return { content: [{ type: 'tool_use', name: 'ulozit_kratce', input: vstup }] };
      },
    },
  };
}

describe('kratceZPravidel', () => {
  it('příklad ze zadání: zima na nohy → „Chce deku, je mu zima“ (deka), negace „nejde o bolest“ se nepočítá', () => {
    expect(kratceZPravidel(PRIKLAD)).toEqual({ kratce: 'Chce deku, je mu zima', ikona: 'deka' });
  });

  it.each([
    ['Je mi zima', 'Chce deku, je mu zima', 'deka'],
    ['Můžu dostat deku?', 'Chce deku, je mu zima', 'deka'],
    ['Mám studené ruce', 'Chce deku, je mu zima', 'deka'],
    ['Mám žízeň', 'Chce pít', 'piti'],
    ['Chci se napít', 'Chce pít', 'piti'],
    ['Můžu dostat vodu?', 'Chce pít', 'piti'],
    ['Mám hlad', 'Má hlad', 'jidlo'],
    ['Chci jíst', 'Má hlad', 'jidlo'],
    ['Kdy bude svačina?', 'Má hlad', 'jidlo'],
    ['Potřebuju na záchod', 'Potřebuje na záchod', 'zachod'],
    ['Chce se mi čůrat', 'Potřebuje na záchod', 'zachod'],
    ['Musím na malou', 'Potřebuje na záchod', 'zachod'],
    ['Chci kakat', 'Potřebuje na záchod', 'zachod'],
    ['Kde je maminka?', 'Chce maminku', 'rodic'],
    ['Chci za mámou', 'Chce maminku', 'rodic'],
    ['Chci tátu', 'Chce tatínka', 'rodic'],
    ['Kdy přijde tatínek?', 'Chce tatínka', 'rodic'],
    ['Bolí mě bříško', 'Říká, že ho bolí bříško', 'bolest'],
    ['Strašně mě bolí hlava', 'Říká, že ho bolí hlava', 'bolest'],
    ['To bolí', 'Říká, že ho něco bolí', 'bolest'],
    ['Bolí mě ruka a noha', 'Říká, že ho něco bolí', 'bolest'],
    ['Bojím se', 'Bojí se', 'strach'],
    ['Dítě pláče a má strach', 'Bojí se', 'strach'],
    ['Je mi špatně', 'Je mu špatně', 'nevolnost'],
    ['Budu zvracet', 'Je mu špatně', 'nevolnost'],
    ['Točí se mi hlava', 'Je mu špatně', 'nevolnost'],
    ['Chci svoji hračku', 'Chce hračku', 'hracka'],
    ['Kde je můj plyšák?', 'Chce hračku', 'hracka'],
  ])('%s → %s (%s)', (text, kratce, ikona) => {
    expect(kratceZPravidel(text)).toEqual({ kratce, ikona });
  });

  it('bez diakritiky a velkými písmeny taky', () => {
    expect(kratceZPravidel('JE MI ZIMA')).toEqual({ kratce: 'Chce deku, je mu zima', ikona: 'deka' });
    expect(kratceZPravidel('chci se napit')).toMatchObject({ ikona: 'piti' });
    expect(kratceZPravidel('potrebuju curat')).toMatchObject({ ikona: 'zachod' });
  });

  it('nejkonkrétnější vyhrává: bolest před zimou, maminka před strachem', () => {
    expect(kratceZPravidel('Je mi zima a bolí mě ruka')).toMatchObject({ ikona: 'bolest' });
    expect(kratceZPravidel('Bojím se, chci maminku')).toEqual({ kratce: 'Chce maminku', ikona: 'rodic' });
  });

  it('zápor se nepočítá: „nebolí to“ není bolest; nic nesedí → null', () => {
    expect(kratceZPravidel('Nebolí to')).toBeNull();
    expect(kratceZPravidel('Dnes jsem byl v ZOO')).toBeNull();
    expect(kratceZPravidel('')).toBeNull();
  });

  it('ohrožení nikdy podle šablony („táta mě bije“ není „Chce tatínka“)', () => {
    expect(kratceZPravidel('Táta mě bije')).toBeNull();
    expect(kratceZPravidel('Nemůžu dýchat, bolí mě to')).toBeNull();
    expect(kratceZPravidel('Chci bílou deku')).toMatchObject({ ikona: 'deka' });
  });
});

describe('zkratit', () => {
  it('odstraní vysvětlující ocas a úvod „Dítě si stěžuje, že“', () => {
    expect(zkratit(PRIKLAD)).toBe('Je mu zima na nohy');
    expect(zkratit('Dítě říká, že ho bolí bříško, protože asi snědlo moc sladkého.')).toBe('Bolí ho bříško');
    expect(zkratit('Dítě prosí o pastelky')).toBe('Prosí o pastelky');
  });

  it('řeže na hranici slova, bez interpunkce na konci', () => {
    const t = zkratit('Chce si povídat o dinosaurech a o tom, jak velký byl tyrannosaurus rex a jestli by snědl auto');
    expect(t.length).toBeLessThanOrEqual(KRATCE_MAX);
    expect(t).not.toMatch(/[\s,.;:–-]$/);
    expect('Chce si povídat o dinosaurech a o tom, jak velký byl tyrannosaurus rex a jestli by snědl auto'.startsWith(t)).toBe(true);
  });

  it('odstraní uvozovky', () => {
    expect(zkratit('Říká „chci domů“')).toBe('Říká chci domů');
  });

  it('vlastnost: náhodný dlouhý vstup je vždy nejvýš 60 znaků', () => {
    let seed = 7;
    const nahoda = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
    const slova = ['zima', 'Dítě', 'říká,', 'že', 'bolí', 'Ema', '„ahoj“', 'což', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'mu', 'je', '.', ',', 'nejde', 'o', 'pít', 'mámu'];
    for (let i = 0; i < 300; i++) {
      const text = Array.from({ length: 1 + Math.floor(nahoda() * 60) }, () => slova[Math.floor(nahoda() * slova.length)]).join(' ');
      expect(zkratit(text).length).toBeLessThanOrEqual(KRATCE_MAX);
      expect(kratceRychle(u({ popis: text, citace: text }), 'Ema').kratce.length).toBeLessThanOrEqual(KRATCE_MAX);
    }
  });
});

describe('kratceRychle (synchronně při vzniku)', () => {
  it('pravidla mají přednost, jinak zkrácený vzkaz / popis s ikonou „jine“', () => {
    expect(kratceRychle(u({ popis: PRIKLAD }))).toEqual({ kratce: 'Chce deku, je mu zima', ikona: 'deka', zPravidel: true });
    expect(kratceRychle(u({ popis: 'Dítě říká, že doma nemá kočku.', citace: 'Nemám kočku' }))).toEqual({ kratce: 'Doma nemá kočku', ikona: 'jine', zPravidel: false });
  });

  it('jméno dítěte i uvozovky pryč', () => {
    const r = kratceRychle(u({ popis: 'Ema říká „chci domů“, Emě se stýská' }), 'Ema');
    expect(r.kratce).not.toMatch(/em[aěy]/i);
    expect(r.kratce).not.toMatch(/[„“"]/);
  });

  it('naléhavé nikdy podle šablony: zkrácený popis', () => {
    expect(kratceRychle(u({ uroven: 'nalehave', popis: 'Dítě říká, že ho bolí, když ho táta bije.' })))
      .toEqual({ kratce: 'Bolí ho, když ho táta bije', ikona: 'jine', zPravidel: false });
  });

  it('prázdný popis i vzkaz: obecný text', () => {
    expect(kratceRychle(u()).kratce).toBe('Upozornění od medvídka');
  });
});

describe('kratceClaudem', () => {
  it('pošle Haiku s přísným nástrojem, jméno nahradí „dítě“, vrátí ověřený výsledek', async () => {
    const k = stub({ kratce: 'Chce si kreslit', ikona: 'jine' });
    const r = await kratceClaudem(u({ popis: 'Ema by si ráda kreslila pastelkami', citace: 'Chci kreslit' }), 'klic', k, 'Ema');
    expect(r).toEqual({ kratce: 'Chce si kreslit', ikona: 'jine' });
    const p = k.volani[0] as { model: string; max_tokens: number; tools: { strict: boolean }[]; messages: { content: string }[] };
    expect(p.model).toBe('claude-haiku-5-5');
    expect(p.max_tokens).toBeLessThanOrEqual(300);
    expect(p.tools[0].strict).toBe(true);
    expect(p.messages[0].content).not.toContain('Ema');
  });

  it('chyba API → null', async () => {
    expect(await kratceClaudem(u({ popis: 'x' }), 'klic', stub(null, true))).toBeNull();
  });

  it('delší než 60 znaků, neplatná ikona nebo prázdné → null', async () => {
    expect(await kratceClaudem(u({ popis: 'x' }), 'klic', stub({ kratce: 'a '.repeat(40), ikona: 'jine' }))).toBeNull();
    expect(await kratceClaudem(u({ popis: 'x' }), 'klic', stub({ kratce: 'Chce pít', ikona: 'kafe' }))).toBeNull();
    expect(await kratceClaudem(u({ popis: 'x' }), 'klic', stub({ kratce: '  ', ikona: 'jine' }))).toBeNull();
  });

  it('jméno a uvozovky z odpovědi pryč', async () => {
    const r = await kratceClaudem(u({ popis: 'x' }), 'klic', stub({ kratce: 'Ema chce „pastelky“', ikona: 'hracka' }), 'Ema');
    expect(r).toEqual({ kratce: 'Chce pastelky', ikona: 'hracka' });
  });

  it('bez klíče a klienta → null bez volání', async () => {
    expect(await kratceClaudem(u({ popis: 'x' }), '')).toBeNull();
  });
});

describe('doplnitKratce', () => {
  it('pravidla → Claude se nevolá', async () => {
    const k = stub({ kratce: 'Něco jiného', ikona: 'jine' });
    expect(await doplnitKratce(u({ popis: PRIKLAD }), 'klic', { klient: k })).toEqual({ kratce: 'Chce deku, je mu zima', ikona: 'deka' });
    expect(k.volani).toHaveLength(0);
  });

  it('pravidla nesedí → Claude; Claude selže → zkrácený popis s ikonou „jine“; nikdy nevyhodí', async () => {
    const p = u({ popis: 'Dítě říká, že doma nemá kočku.' });
    expect(await doplnitKratce(p, 'klic', { klient: stub({ kratce: 'Mluví o kočce', ikona: 'jine' }) })).toEqual({ kratce: 'Mluví o kočce', ikona: 'jine' });
    expect(await doplnitKratce(p, 'klic', { klient: stub(null, true) })).toEqual({ kratce: 'Doma nemá kočku', ikona: 'jine' });
    expect(await doplnitKratce(p, '')).toEqual({ kratce: 'Doma nemá kočku', ikona: 'jine' });
  });
});

describe('napojení: upozornění je krátké hned a Claude ho jen vylepší na pozadí', () => {
  const S = 1000;
  const znacka = (popis: string, citace: string, ted = START) => udalost({ typ: 'upozorneni', uroven: 'dulezite', popis, citace }, ted);

  it('pravidla: kratce a ikona už v prvním „nove“, Claude se nevolá', async () => {
    let volano = 0;
    const t = testovaciFaze2({ kratceNaPozadi: async () => { volano++; return null; } });
    t.f2.prijmout('hugo-01', davka(znacka(PRIKLAD, 'Je mi zima na nožičky')));
    await t.f2.dokoncit();
    const prvni = t.sse.find((s) => s.event === 'upozorneni');
    expect(prvni?.data).toMatchObject({ akce: 'nove', upozorneni: { kratce: 'Chce deku, je mu zima', ikona: 'deka', popis: PRIKLAD } });
    expect(volano).toBe(0);
  });

  it('bez pravidla: hned zkrácený popis, pak lepší text od Clauda jako běžná „zmena“ (uloží se i na disk)', async () => {
    let pust!: () => void;
    const brana = new Promise<void>((r) => { pust = r; });
    const t = testovaciFaze2({ kratceNaPozadi: async () => { await brana; return { kratce: 'Mluví o kočce', ikona: 'jine' }; } });
    t.f2.prijmout('hugo-01', davka(znacka('Dítě říká, že Ema doma nemá kočku, což ji mrzí.', 'Nemám kočku')));
    // upozornění existuje a je krátké dřív, než Claude odpoví
    expect(t.f2.upozorneni.vse()[0]).toMatchObject({ kratce: 'Doma nemá kočku', ikona: 'jine' });
    pust();
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()[0]).toMatchObject({ kratce: 'Mluví o kočce', ikona: 'jine' });
    expect(t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce)).toEqual(['nove', 'zmena']);
    const znovu = testovaciFaze2({ dir: t.dir });
    expect(znovu.f2.upozorneni.vse()[0].kratce).toBe('Mluví o kočce');
  });

  it('Claude selže (vyhodí): upozornění zůstane, jak bylo, nic se nerozbije', async () => {
    const t = testovaciFaze2({ kratceNaPozadi: async () => { throw new Error('síť'); } });
    t.f2.prijmout('hugo-01', davka(znacka('Dítě vypráví o dinosaurech.', 'Dinosauři')));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()).toMatchObject([{ kratce: 'Vypráví o dinosaurech', ikona: 'jine', popis: 'Dítě vypráví o dinosaurech.' }]);
    expect(t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce)).toEqual(['nove']);
  });

  it('bez klíče se Claude nevolá vůbec (výchozí napojení)', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('Dítě vypráví o dinosaurech.', 'Dinosauři')));
    await t.f2.dokoncit();
    expect(t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce)).toEqual(['nove']);
  });

  it('jméno dítěte (CHILD_NAME) se do kratce nedostane', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('Ema říká, že se Emě stýská po kočce.', 'Stýská se mi')));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()[0].kratce).not.toMatch(/em[aěy]/i);
  });

  it('sloučený duplikát (opakovani) si nechá svoje kratce', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('Je mu zima', 'Je mi zima')));
    t.f2.prijmout('hugo-01', davka(znacka('Je mu zima', 'Pořád je mi zima', START + 30 * S)));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()).toMatchObject([{ opakovani: 2, kratce: 'Chce deku, je mu zima', ikona: 'deka' }]);
  });
});

describe('zamčená obrazovka', () => {
  it('kratce a ikona se na zamčenou obrazovku neposílají (může v nich být, co dítě říká)', () => {
    const pohled = { zamceno: true, uzivatel: { id: 'x', jmeno: 'Jana', role: 'spravce', oddeleni: [], ma_pin: false } } as never;
    const z = upozorneniProPohled(u({ volat: true, kratce: 'Říká, že ho bolí bříško', ikona: 'bolest' }), pohled, undefined);
    expect(z).toMatchObject({ popis: '', citace: '' });
    expect(z?.kratce).toBeUndefined();
    expect(z?.ikona).toBeUndefined();
  });
});
