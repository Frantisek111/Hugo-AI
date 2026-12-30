import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { davka, obsahDisku, START, testovaciFaze2, udalost, type TestovaciFaze2 } from './events/testovaci-jadro.js';

const H = 3600_000;

function napln(t: TestovaciFaze2, id: string, kdy: number, znak: string) {
  t.hodiny.ted = kdy;
  t.f2.prijmout(id, davka(
    udalost({ typ: 'replika', kdo: 'dite', text: `replika ${znak}` }, kdy),
    udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: `naléhavé nevyřízené ${znak}`, citace: `naléhavé nevyřízené ${znak}` }, kdy),
    udalost({ typ: 'upozorneni', uroven: 'nalehave', popis: `naléhavé převzaté ${znak}`, citace: `naléhavé převzaté ${znak}` }, kdy),
    udalost({ typ: 'upozorneni', uroven: 'nalehave', volat: false, popis: `tichý zápis ${znak}`, citace: `tichý zápis ${znak}` }, kdy),
    udalost({ typ: 'upozorneni', uroven: 'dulezite', volat: true, popis: `prosím o deku ${znak}`, citace: `prosím o deku ${znak}` }, kdy),
    udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: `ponechané ${znak}`, citace: `ponechané ${znak}` }, kdy),
    udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: `obyčejné ${znak}`, citace: `obyčejné ${znak}` }, kdy),
  ));
  const najdi = (c: string) => t.f2.upozorneni.vse().find((u) => u.citace === `${c} ${znak}`)!.id;
  t.f2.upozorneni.prevzit(najdi('naléhavé převzaté'), 'J');
  t.f2.upozorneni.prevzit(najdi('tichý zápis'), 'J');
  t.f2.upozorneni.prevzit(najdi('prosím o deku'), 'J');
  t.f2.upozorneni.ponechat(najdi('ponechané'), true);
}

function souhrn(dir: string, den: string, id: string, vygenerovano: number) {
  const soubor = path.join(dir, 'souhrny', den, `${id}.json`);
  fs.mkdirSync(path.dirname(soubor), { recursive: true });
  fs.writeFileSync(soubor, JSON.stringify({ zarizeni: id, den, vygenerovano: new Date(vygenerovano).toISOString(), souhrn: 'x' }));
  return soubor;
}

const citace = (t: TestovaciFaze2) => t.f2.upozorneni.vse().map((u) => u.citace).sort();
const chranene = (znak: string) => [`naléhavé nevyřízené ${znak}`, `naléhavé převzaté ${znak}`, `ponechané ${znak}`];

describe('retence', () => {
  it('smaže staré přepisy a souhrny, ale nikdy nevyřízené naléhavé ani „ponechat"', async () => {
    const t = testovaciFaze2();
    napln(t, 'hugo-01', START - 30 * H, 'staré');
    napln(t, 'hugo-01', START - 1 * H, 'čerstvé');
    const staryS = souhrn(t.dir, '2026-11-26', 'hugo-01', START - 30 * H);
    const novyS = souhrn(t.dir, '2026-11-27', 'hugo-01', START - 1 * H);
    t.hodiny.ted = START;
    await t.f2.dokoncit();

    const prevzata = t.f2.hooks.snapshot().upozorneni.filter((u) => u.stav === 'prevzato');
    expect(prevzata.map((u) => u.citace).sort()).toEqual([
      'naléhavé převzaté staré', 'naléhavé převzaté čerstvé', 'tichý zápis čerstvé', 'prosím o deku čerstvé',
    ].sort());
    t.f2.smazatStare();

    expect(t.f2.prepisy.nacti('hugo-01').filter((u) => u.typ === 'replika').map((u) => u.typ === 'replika' && u.text)).toEqual(['replika čerstvé']);
    expect(citace(t)).toEqual([
      ...chranene('staré'), ...chranene('čerstvé'), 'tichý zápis čerstvé', 'prosím o deku čerstvé', 'obyčejné čerstvé',
    ].sort());
    expect(fs.existsSync(staryS)).toBe(false);
    expect(fs.existsSync(novyS)).toBe(true);
    // smazaná slova dítěte nesmí zůstat na disku (ani v jsonl upozornění)
    const disk = obsahDisku(t.dir);
    for (const pryc of ['replika staré', 'tichý zápis staré', 'prosím o deku staré', 'obyčejné staré']) expect(disk).not.toContain(pryc);
    expect(citace(testovaciFaze2({ dir: t.dir }))).toEqual(citace(t));
  });

  it('řídí se nastavením retence_hodin a opakované spuštění i po měsíci chrání nevyřízené', async () => {
    const t = testovaciFaze2();
    t.nastaveni.upozorneni.retence_hodin = 1;
    napln(t, 'hugo-01', START - 2 * H, 'a');
    t.hodiny.ted = START;
    await t.f2.dokoncit();
    t.f2.smazatStare();
    t.hodiny.ted += 30 * 24 * H;
    t.f2.smazatStare();
    expect(citace(t)).toEqual(chranene('a'));
    expect(fs.existsSync(path.join(t.dir, 'udalosti', '2026-11-27'))).toBe(false);
  });

  it('prázdná datová složka nevadí', () => {
    expect(() => testovaciFaze2().f2.smazatStare()).not.toThrow();
  });

  it('„Nové dítě" smaže přepisy, souhrny a nechráněná upozornění jen tohoto medvídka a zvýší nove_dite_seq', async () => {
    const t = testovaciFaze2();
    napln(t, 'hugo-01', START - H, 'jedna');
    napln(t, 'hugo-02', START - H, 'dvě');
    const s1 = souhrn(t.dir, '2026-11-27', 'hugo-01', START);
    const s2 = souhrn(t.dir, '2026-11-27', 'hugo-02', START);
    await t.f2.dokoncit();
    expect(t.f2.zive.seq('hugo-01')).toBe(0);

    await t.f2.hooks.noveDite('hugo-01');

    expect(t.f2.zive.seq('hugo-01')).toBe(1);
    expect(t.f2.zive.seq('hugo-02')).toBe(0);
    expect(t.f2.prepisy.nacti('hugo-01')).toEqual([]);
    expect(t.f2.prepisy.nacti('hugo-02').length).toBeGreaterThan(0);
    expect(fs.existsSync(s1)).toBe(false);
    expect(fs.existsSync(s2)).toBe(true);
    expect(t.f2.upozorneni.vse().filter((u) => u.zarizeni === 'hugo-01').map((u) => u.citace).sort())
      .toEqual(chranene('jedna'));
    expect(t.f2.upozorneni.vse().filter((u) => u.zarizeni === 'hugo-02')).toHaveLength(6);
    for (const u of t.f2.upozorneni.vse()) expect(Boolean(u.predchozi)).toBe(u.zarizeni === 'hugo-01');
    expect(obsahDisku(t.dir)).not.toContain('replika jedna');
    expect(testovaciFaze2({ dir: t.dir }).f2.zive.seq('hugo-01')).toBe(1); // přežije restart
  });

  it('„Nové dítě" smaže data, i když nejde zapsat zive.json – a chybu ohlásí', async () => {
    const t = testovaciFaze2();
    napln(t, 'hugo-01', START, 'y');
    await t.f2.dokoncit();
    fs.mkdirSync(path.join(t.dir, 'zive.json', 'prekazka'), { recursive: true });
    await expect(t.f2.hooks.noveDite('hugo-01')).rejects.toThrow();
    expect(t.f2.prepisy.nacti('hugo-01')).toEqual([]);
    expect(citace(t)).toEqual(chranene('y'));
  });

  it('smazání zařízení uklidí jeho data kromě chráněných upozornění', async () => {
    const t = testovaciFaze2();
    napln(t, 'hugo-01', START, 'x');
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'stav', stav: 'idle', rssi: -1, free_ram: 1, fw: '1', hlasitost: 1, uptime_s: 1 }, START)));
    await t.f2.dokoncit();
    await t.f2.hooks.smazano('hugo-01');
    expect(t.f2.hooks.snapshot().zive).toEqual({});
    expect(t.f2.prepisy.nacti('hugo-01')).toEqual([]);
    expect(citace(t)).toEqual(chranene('x'));
  });
});
