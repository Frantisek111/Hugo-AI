import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Klasifikator } from '../ai/klasifikator.js';
import { Prijem } from './ingest.js';
import { denZ, jakoRadky, nactiRadky } from './soubory.js';
import { davka, obsahDisku, START, testovaciFaze2, udalost } from './testovaci-jadro.js';

const MIN = 60_000;

describe('chyby zařízení v přepisu', () => {
  const zarizeni = 'hugo-01';
  const tajne = 'NEVEREJNY-DETAIL-42';
  const cas = new Date(START).toISOString();
  const zaklad = { typ: 'chyba', boot: 71, seq: 1, uptime_ms: 500, ts: START } as const;
  const zaznam = { ...zaklad, id: '71-1', zarizeni, cas, prijato: cas };
  const soubor = (dir: string) => path.join(dir, 'udalosti', denZ(START), zarizeni + '.jsonl');

  it('přímou dávku zbaví technických údajů před uložením i statistikami, prosba a řeč zůstanou', async () => {
    const t = testovaciFaze2();
    const statistiky: unknown[] = [];
    t.f2.registrujDalsi({ zaznamenej: (u) => statistiky.push(u), onRozhovorKonec: () => {} });
    const chyba = { ...zaklad, faze: 'CLAUDE', zprava: tajne.repeat(30), detail: tajne, predani: 84 };
    const replika = { typ: 'replika', kdo: 'hugo', text: 'WiFi?', preklad: 'Wi-Fi?', tts_first_ms: 19 } as const;
    const prosba = { typ: 'upozorneni', uroven: 'info', popis: 'Prosba', citace: 'Chci deku.', prosba: true, vzkaz: 'Je mi zima.' } as const;
    const davkaDat = davka(chyba, { ...chyba, seq: 2, faze: { nazev: tajne } },
      udalost(replika, START + 10), udalost(prosba, START + 20));
    expect(t.f2.prijmout(zarizeni, davkaDat)).toEqual({ ok: true, prijato: 4 });
    expect(t.f2.prijmout(zarizeni, davkaDat)).toEqual({ ok: true, prijato: 0 });
    await t.f2.dokoncit();
    const prvni = { ...zaznam, faze: 'llm', zprava: 'Nepodařilo se připravit odpověď.' };
    const druha = { ...zaznam, seq: 2, id: '71-2', faze: 'jine', zprava: 'Medvídek ohlásil chybu.' };
    expect(statistiky.slice(0, 2)).toEqual([prvni, druha]);
    expect(nactiRadky(soubor(t.dir)).slice(0, 2)).toEqual([{ ...prvni, predani: 0 }, { ...druha, predani: 0 }]);
    expect(obsahDisku(t.dir)).not.toContain(tajne);
    expect(t.f2.prepisy.nacti(zarizeni)).toMatchObject([prvni, druha, replika, prosba]);
    expect(t.f2.upozorneni.vse()[0]).toMatchObject({ prosba: true, vzkaz: prosba.vzkaz });
  });

  it('ani přímý zápis do přepisu nepřenese zprávu, úroveň nebo další diagnostická pole', () => {
    const t = testovaciFaze2();
    t.f2.zive.noveDite(zarizeni);
    const chyba = { ...zaznam, faze: 'audio', zprava: tajne, uroven: 'info', detail: { text: tajne } } as const;
    t.f2.prepisy.pridat(chyba);
    expect(nactiRadky(soubor(t.dir))).toEqual([
      { ...zaznam, faze: 'audio', zprava: 'Medvídek ohlásil chybu zvuku.', predani: 1 },
    ]);
  });

  it('staré řádky čte podle předání bez přepisu souboru, cizích metadat a označení chyby', () => {
    const t = testovaciFaze2();
    const pozdeji = new Date(START + 2000).toISOString();
    const stara = { ...zaznam, faze: 'SoNiOx', zprava: tajne, uroven: tajne, navic: { citace: tajne } };
    const nova = { ...stara, seq: 2, id: '71-2', ts: START + 2000, cas: pozdeji, prijato: pozdeji, faze: '__proto__' };
    const cesta = soubor(t.dir);
    fs.mkdirSync(path.dirname(cesta), { recursive: true });
    t.f2.zive.noveDite(zarizeni);
    const obsah = jakoRadky([
      { ...stara, predani: 1 }, { ...stara, predani: 0, faze: 'wifi' },
      { typ: 'oznaceni', replika_id: stara.id, uroven: 'nalehave', predani: 1 },
      nova, { ...nova, seq: 3, id: '71-3', prijato: cas },
      { ...nova, seq: 4, id: '71-4', cas },
      { ...nova, seq: 5, id: '71-5', uptime_ms: { detail: tajne } },
      { ...nova, seq: 6, id: '71-6', zarizeni: 'hugo-02' },
    ]);
    fs.writeFileSync(cesta, obsah);
    const poRestartu = testovaciFaze2({ dir: t.dir });
    expect(poRestartu.f2.prepisy.nacti(zarizeni)).toEqual([
      { ...zaznam, faze: 'stt', zprava: 'Nepodařilo se rozpoznat řeč.' },
      { ...zaznam, seq: 2, id: '71-2', ts: START + 2000, cas: pozdeji, prijato: pozdeji, faze: 'jine', zprava: 'Medvídek ohlásil chybu.' },
    ]);
    expect(fs.readFileSync(cesta, 'utf8')).toBe(obsah);
  });
});

describe('příjem událostí', () => {
  it('uloží repliky do denního souboru zařízení, ohlásí SSE "rozhovor" a spočítá je', async () => {
    const t = testovaciFaze2();
    const v = t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'rozhovor_start' }, START),
      udalost({ typ: 'replika', kdo: 'dite', text: 'Ahoj Hugo' }, START + 1000),
      udalost({ typ: 'replika', kdo: 'hugo', text: 'Ahoj!' }, START + 2000),
    ));
    expect(v).toEqual({ ok: true, prijato: 3 });
    expect(fs.existsSync(path.join(t.dir, 'udalosti', '2026-11-27', 'hugo-01.jsonl'))).toBe(true);
    const prepis = t.f2.prepisy.nacti('hugo-01');
    expect(prepis.map((u) => u.typ)).toEqual(['rozhovor_start', 'replika', 'replika']);
    expect(prepis[1]).toMatchObject({ zarizeni: 'hugo-01', cas: new Date(START + 1000).toISOString(), prijato: new Date(START).toISOString() });
    expect(prepis[1].id).toBe(`${prepis[1].boot}-${prepis[1].seq}`);
    expect(t.sse.filter((s) => s.event === 'rozhovor')).toEqual([{ event: 'rozhovor', data: { zarizeni: 'hugo-01' } }]);
    await t.f2.dokoncit();
  });

  it('bez NTP dopočítá čas z uptime', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'rozhovor_start' }, START, { ts: 0, uptime_ms: 2000 })));
    expect(t.f2.prepisy.nacti('hugo-01')[0].cas).toBe(new Date(START - 3000).toISOString());
  });

  it.each([
    ['nesmyslně velké ts', { ts: 9_000_000_000_000_000 }],
    ['ts v budoucnosti', { ts: START + 3 * 86_400_000 }],
    ['uptime po přetečení millis()', { ts: 0, uptime_ms: 4_000_000_000 }],
  ])('%s neshodí příjem a čas zůstane rozumný', (_n, navic) => {
    const t = testovaciFaze2();
    expect(t.f2.prijmout('hugo-01', davka(udalost({ typ: 'rozhovor_start' }, START, navic)))).toMatchObject({ ok: true });
    expect(Math.abs(Date.parse(t.f2.prepisy.nacti('hugo-01')[0].cas) - START)).toBeLessThan(MIN);
  });

  it('duplicity podle (boot, seq) tiše přeskočí – i po restartu serveru', async () => {
    const t = testovaciFaze2();
    const r = udalost({ typ: 'replika', kdo: 'hugo', text: 'jen jednou' }, START);
    const u = udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'bolí', citace: 'au' }, START);
    expect(t.f2.prijmout('hugo-01', davka(r, u, r))).toEqual({ ok: true, prijato: 2 });
    expect(t.f2.prijmout('hugo-01', davka(r, u))).toEqual({ ok: true, prijato: 0 });
    const t2 = testovaciFaze2({ dir: t.dir });
    expect(t2.f2.prijmout('hugo-01', davka(r, u))).toEqual({ ok: true, prijato: 0 });
    expect(t2.f2.prepisy.nacti('hugo-01')).toHaveLength(2);
    expect(t2.f2.upozorneni.vse()).toHaveLength(1);
    // stejné (boot, seq) od jiného medvídka duplicita není
    expect(t2.f2.prijmout('hugo-02', davka(r))).toEqual({ ok: true, prijato: 1 });
    await t.f2.dokoncit();
  });

  it('vadná událost nezablokuje naléhavé upozornění ve stejné dávce', async () => {
    const t = testovaciFaze2();
    const v = t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'replika', kdo: 'dite', text: 'x'.repeat(2001) }, START),
      { typ: 'neznamy' },
      udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: 'nemůže dýchat', citace: 'nemůžu dýchat' }, START),
    ));
    expect(v).toEqual({ ok: true, prijato: 1 });
    expect(t.f2.upozorneni.vse()[0]).toMatchObject({ uroven: 'nalehave', stav: 'nove' });
    await t.f2.dokoncit();
  });

  it('odmítne nesmyslné tělo a dávku bez jediné platné události', () => {
    const t = testovaciFaze2();
    for (const telo of [undefined, 'x', {}, { odeslano_uptime_ms: 1, udalosti: [] }, davka({ typ: 'blbost' }),
      davka(...Array.from({ length: 51 }, () => udalost({ typ: 'rozhovor_start' }, START)))]) {
      expect(t.f2.prijmout('hugo-01', telo)).toMatchObject({ ok: false });
    }
  });

  it('heartbeat se do přepisu neukládá (živý stav řeší spojení s medvídky)', () => {
    const t = testovaciFaze2();
    const stav = { typ: 'stav', stav: 'speak', rssi: -60, free_ram: 80000, fw: '0.5.0', hlasitost: 70, uptime_s: 100 } as const;
    expect(t.f2.prijmout('hugo-01', davka(udalost(stav, START)))).toEqual({ ok: true, prijato: 1 });
    expect(obsahDisku(path.join(t.dir, 'udalosti'))).toBe('');
  });

  it('"pamet" přidá fakt k zařízení; chyba úložiště nezablokuje zbytek dávky', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'pamet', fakt: 'má psa Bertíka' }, START)));
    expect(t.fakta).toEqual([['hugo-01', 'má psa Bertíka']]);
    t.jadro.pridatFakt = () => { throw new Error('rozbitý YAML'); };
    const varovani = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const v = t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'pamet', fakt: 'tajný fakt' }, START),
      udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: 'p', citace: 'c' }, START),
    ));
    expect(v).toEqual({ ok: true, prijato: 2 });
    expect(t.f2.upozorneni.vse()).toHaveLength(1);
    expect(varovani.mock.calls.flat().join(' ')).not.toContain('tajný fakt');
    varovani.mockRestore();
    await t.f2.dokoncit();
  });

  it('předá události a konec rozhovoru modulům úkolu #7 (a bez nich nespadne)', async () => {
    const t = testovaciFaze2();
    const zaznamy: string[] = [];
    const konce: string[] = [];
    t.f2.registrujDalsi({ zaznamenej: (u) => { zaznamy.push(u.typ); }, onRozhovorKonec: async (id) => { konce.push(id); throw new Error('souhrn selhal'); } });
    const varovani = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'rozhovor_konec', delka_s: 10, repliky: 2, duvod: 'ticho' }, START),
      udalost({ typ: 'chyba', faze: 'llm', zprava: 'HTTP 529' }, START),
    ))).toMatchObject({ ok: true });
    await t.f2.dokoncit();
    expect(zaznamy).toEqual(['rozhovor_konec', 'chyba']);
    expect(konce).toEqual(['hugo-01']);
    varovani.mockRestore();
  });

  it('úkolu #7 hlásí pořadí dítěte, upozornění a zrušení souhrnu ještě před smazáním dat', async () => {
    const t = testovaciFaze2();
    const volani: unknown[] = [];
    t.f2.registrujDalsi({
      zaznamenej: (u, seq) => { volani.push(['udalost', u.typ, seq]); },
      zaznamenejUpozorneni: (u) => { volani.push(['upozorneni', u.uroven]); },
      onRozhovorKonec: (_id, cas) => { volani.push(['konec', cas]); },
      zrusSouhrn: (id) => { volani.push(['zrusit', id, t.f2.prepisy.nacti(id).length]); },
    });
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'upozorneni', uroven: 'info', popis: 'p', citace: 'c' }, START),
      udalost({ typ: 'rozhovor_konec', delka_s: 1, repliky: 0, duvod: 'ticho' }, START),
    ));
    await t.f2.dokoncit();
    await t.f2.hooks.noveDite('hugo-01');
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'rozhovor_start' }, START)));
    await t.f2.hooks.smazano('hugo-01');
    expect(volani).toEqual([
      ['upozorneni', 'info'], ['udalost', 'upozorneni', 0], ['udalost', 'rozhovor_konec', 0], ['konec', new Date(START).toISOString()],
      ['zrusit', 'hugo-01', 2], ['udalost', 'rozhovor_start', 1], ['zrusit', 'hugo-01', 1],
    ]);
  });

  it('odpověď medvídkovi nečeká na klasifikátor', () => {
    const nikdy: Klasifikator = () => new Promise(() => {});
    const t = testovaciFaze2({ klasifikator: nikdy });
    expect(t.f2.prijmout('hugo-01', davka(udalost({ typ: 'replika', kdo: 'dite', text: 'au' }, START)))).toEqual({ ok: true, prijato: 1 });
  });

  it('klasifikuje jen repliky dítěte', async () => {
    const klasifikator = vi.fn<Klasifikator>(async () => ({ uroven: 'zadne', duvod: '' }));
    const t = testovaciFaze2({ klasifikator });
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'replika', kdo: 'hugo', text: 'bolí to?' }, START),
      udalost({ typ: 'replika', kdo: 'system', text: 'ticho' }, START),
      udalost({ typ: 'replika', kdo: 'dite', text: 'ne' }, START),
    ));
    await t.f2.dokoncit();
    expect(klasifikator.mock.calls).toEqual([['ne']]);
    expect(t.f2.upozorneni.vse()).toEqual([]);
  });

  it('spadlý klasifikátor nahradí místní pravidla', async () => {
    const t = testovaciFaze2({ klasifikator: async () => { throw new Error('bum'); } });
    const varovani = vi.spyOn(console, 'warn').mockImplementation(() => {});
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'replika', kdo: 'dite', text: 'nemůžu dýchat' }, START)));
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()[0]).toMatchObject({ uroven: 'nalehave', zdroj: 'klasifikator' });
    varovani.mockRestore();
  });
});

describe('„Nové dítě" a opožděné události', () => {
  const stare = START - MIN; // vzniklo před stisknutím tlačítka, dorazilo až po něm

  it('opožděné události předchozího dítěte neuloží ani si je nezapamatuje; naléhavé přesto nahlásí', async () => {
    const t = testovaciFaze2();
    await t.f2.hooks.noveDite('hugo-01');
    const v = t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'replika', kdo: 'dite', text: 'starý tajný text' }, stare),
      udalost({ typ: 'pamet', fakt: 'starý tajný fakt' }, stare),
      udalost({ typ: 'replika', kdo: 'dite', text: 'au to bolí' }, stare),
      udalost({ typ: 'upozorneni', uroven: 'info', popis: 'chce mámu', citace: 'chci maminku' }, stare),
      udalost({ typ: 'replika', kdo: 'dite', text: 'táta mě bije' }, stare),
    ));
    expect(v).toMatchObject({ ok: true });
    await t.f2.dokoncit();
    expect(t.fakta).toEqual([]);
    expect(t.f2.prepisy.nacti('hugo-01')).toEqual([]);
    expect(t.f2.upozorneni.vse()).toMatchObject([{ uroven: 'nalehave', volat: true, citace: '' }]);
    expect(obsahDisku(t.dir)).not.toMatch(/starý tajný|táta mě bije/);
  });

  it('rozhovor, který běžel při „Nové dítě", dobíhá jako předchozí dítě – až do konce nebo nového začátku', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'rozhovor_start' }, START - MIN)));
    await t.f2.hooks.noveDite('hugo-01');
    const po = START + 3000; // medvídek ještě dopovídá, časy už jsou po stisknutí
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'replika', kdo: 'hugo', text: 'starý tajný dozvuk' }, po),
      udalost({ typ: 'pamet', fakt: 'starý tajný fakt' }, po),
      udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'bojím se' }, po),
      udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: 'p', citace: 'táta mě bije' }, po),
    ));
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'rozhovor_konec', delka_s: 1, repliky: 1, duvod: 'ticho' }, po + 1000)));
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'replika', kdo: 'system', text: 'po konci už patří novému' }, po + 2000)));
    await t.f2.dokoncit();
    expect(t.fakta).toEqual([]);
    expect(t.f2.prepisy.nacti('hugo-01').map((u) => (u.typ === 'replika' ? u.text : u.typ))).toEqual(['po konci už patří novému']);
    const vyzvy = t.f2.upozorneni.vse();
    expect(vyzvy).toMatchObject([{ predchozi: true, neurcene: true, umisteni: '', citace: '', volat: true }]);
    expect(vyzvy[0].replika_id).toBeUndefined();
    expect(obsahDisku(t.dir)).not.toMatch(/starý tajný|táta mě bije/);
  });

  it('nový rozhovor dobíhání ukončí hned (i když konec starého nepřišel), a to i po restartu serveru', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'rozhovor_start' }, START - MIN)));
    await t.f2.hooks.noveDite('hugo-01');
    const t2 = testovaciFaze2({ dir: t.dir });
    t2.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'rozhovor_start' }, START + 1000),
      udalost({ typ: 'pamet', fakt: 'nové dítě má kočku' }, START + 2000),
    ));
    expect(t2.fakta).toEqual([['hugo-01', 'nové dítě má kočku']]);
    expect(t2.f2.prepisy.nacti('hugo-01')).toHaveLength(2);
  });

  it('medvídek posílá čas v celých sekundách: rozhovor spuštěný ve stejné sekundě jako „Vydat" se neztratí', async () => {
    const t = testovaciFaze2();
    t.hodiny.ted = START + 700;
    await t.f2.hooks.noveDite('hugo-01');
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'rozhovor_start' }, START), udalost({ typ: 'pamet', fakt: 'nový fakt' }, START)));
    expect(t.fakta).toHaveLength(1);
    expect(t.f2.prepisy.nacti('hugo-01')).toHaveLength(2);
  });

  it('když klasifikátor doběhne až po „Nové dítě", info a důležité už nevytvoří', async () => {
    let pust!: () => void;
    const brzda = new Promise<void>((r) => { pust = r; });
    const t = testovaciFaze2({ klasifikator: async () => { await brzda; return { uroven: 'dulezite', duvod: 'x' }; } });
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'replika', kdo: 'dite', text: 'bojím se' }, START)));
    t.hodiny.ted += 1000;
    await t.f2.hooks.noveDite('hugo-01');
    pust();
    await t.f2.dokoncit();
    expect(t.f2.upozorneni.vse()).toEqual([]);
    expect(t.f2.prepisy.nacti('hugo-01')).toEqual([]);
  });

  it('po předání zachová naléhavost bez starých slov a nespustí souhrn jinému dítěti', async () => {
    let pust!: () => void;
    const brzda = new Promise<void>((r) => { pust = r; });
    const t = testovaciFaze2({ klasifikator: async () => {
      await brzda;
      return { uroven: 'nalehave', duvod: 'soukromý důvod' };
    } });
    const konec = vi.fn();
    t.f2.registrujDalsi({ zaznamenej: vi.fn(), onRozhovorKonec: konec });
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'replika', kdo: 'dite', text: 'soukromá věta' }, START),
      udalost({ typ: 'rozhovor_konec', delka_s: 2, repliky: 1, duvod: 'ticho' }, START),
    ));
    t.hodiny.ted += 1000;
    await t.f2.hooks.noveDite('hugo-01');
    pust();
    await t.f2.dokoncit();
    expect(konec).not.toHaveBeenCalled();
    const [u] = t.f2.upozorneni.vse();
    expect(u).toMatchObject({ uroven: 'nalehave', volat: true, citace: '', predchozi: true });
    expect(u.replika_id).toBeUndefined();
    expect(obsahDisku(t.dir)).not.toContain('soukrom');
  });

  it('po smazání může stejné zařízení zopakovat čísla událostí bez převzetí starého výsledku', async () => {
    let pust!: () => void;
    const brzda = new Promise<void>((r) => { pust = r; });
    const t = testovaciFaze2();
    const prijem = new Prijem({
      jadro: t.jadro, prepisy: t.f2.prepisy, zive: t.f2.zive, kniha: t.f2.upozorneni, now: () => START,
      klasifikator: async (text) => {
        await brzda;
        return { uroven: text === 'původní' ? 'dulezite' : 'zadne', duvod: 'soukromý důvod' };
      },
    });
    const replika = (text: string) => davka(udalost({ typ: 'replika', kdo: 'dite', text }, START, { boot: 1, seq: 1 }));
    prijem.prijmout('hugo-01', replika('původní'));
    prijem.zrusit('hugo-01');
    await t.f2.hooks.smazano('hugo-01');
    expect(prijem.prijmout('hugo-01', replika('nová'))).toMatchObject({ prijato: 1 });
    pust();
    await prijem.dokoncit();
    expect(t.f2.prepisy.nacti('hugo-01')).toMatchObject([{ text: 'nová' }]);
    expect(t.f2.upozorneni.vse()).toEqual([]);
    expect(obsahDisku(t.dir)).not.toMatch(/soukromý|původní/);
  });
});
