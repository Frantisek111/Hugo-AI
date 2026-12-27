import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../storage/index.js';
import { MAX_VELIKOST, SkladFirmwaru } from './sklad.js';

let dir: string;
let slozka: string;
let sklad: SkladFirmwaru;
const cesta = (nazev: string) => path.join(slozka, nazev);

function obraz(delka = 70_000, obsah = 7) {
  const b = Buffer.alloc(delka, obsah);
  b[0] = 0xe9;
  return b;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'hugo-sklad-'));
  slozka = path.join(dir, 'firmware');
  sklad = new SkladFirmwaru(slozka);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

function chyba(akce: () => unknown, status: number) {
  let chyba: unknown;
  try { akce(); } catch (e) { chyba = e; }
  expect(chyba).toBeInstanceOf(StorageError);
  expect(chyba).toMatchObject({ statusCode: status });
  expect((chyba as Error).message).toMatch(/^(Soubor|Vyberte|Tohle|Sklad|Zápis|Nelze|Na disku|Firmware) /);
  expect((chyba as Error).message).not.toContain(dir);
}

describe('Uložení a ověření firmwaru', () => {
  it('čtení, kontrola a mazání bez existujícího skladu nic nezaloží', () => {
    expect(sklad.seznam()).toEqual([]);
    chyba(() => sklad.overit('hugo.bin', '0'.repeat(64)), 404);
    chyba(() => sklad.smazat('hugo.bin', '0'.repeat(64)), 404);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('načte přesně 3 MiB i v nové instanci a vrací kopii ověřených bajtů', () => {
    expect(MAX_VELIKOST).toBe(3 * 1024 * 1024);
    const data = obraz(MAX_VELIKOST);
    const verze = sklad.nahrat(encodeURIComponent('Hugo verze 28.11.bin'), data);
    expect(verze).toEqual({
      soubor: 'Hugo-verze-28.11.bin', velikost: MAX_VELIKOST,
      nahrano: fs.statSync(cesta(verze.soubor), { bigint: true }).mtime.toISOString(),
      sha256: createHash('sha256').update(data).digest('hex'),
      md5: createHash('md5').update(data).digest('hex'),
    });
    if (process.platform !== 'win32') {
      expect(fs.statSync(slozka).mode & 0o777).toBe(0o700);
      expect(fs.statSync(cesta(verze.soubor)).mode & 0o777).toBe(0o600);
    }
    const dalsi = new SkladFirmwaru(slozka);
    const kopie = dalsi.overit(verze.soubor, verze.sha256);
    expect(kopie.soubor).toEqual(verze);
    expect(kopie.data.equals(data)).toBe(true);
    data[1] = 90;
    kopie.data[1] = 42;
    expect(dalsi.seznam()).toEqual([verze]);
    dalsi.smazat(verze.soubor, verze.sha256);
    expect(fs.readdirSync(slozka)).toEqual([]);
    chyba(() => sklad.smazat(verze.soubor, verze.sha256), 404);
  });

  it.each([
    ['../../.env.bin', 'env.bin'],
    ['..\\..\\data\\zarizeni.bin', 'zarizeni.bin'],
    ['/etc/passwd.bin', 'passwd.bin'],
    ['čeština – ěšč.BIN', 'cestina-esc.bin'],
  ])('název z hlavičky %s zůstane uvnitř skladu', (nazev, ulozeny) => {
    expect(sklad.nahrat(encodeURIComponent(nazev), obraz()).soubor).toBe(ulozeny);
    expect(fs.readdirSync(slozka)).toEqual([ulozeny]);
  });

  it('odmítne vadná jména, zakázané názvy Windows, nesprávná data a velikost', () => {
    for (const n of [undefined, [], 4, 'pokus.exe', '.bin', 'LPT1.BIN', 'con.a.bin', 'AUX.bin', '%xy.bin', 'x%00.bin', 'x'.repeat(5000) + '.bin']) {
      chyba(() => sklad.nahrat(n, obraz()), 400);
    }
    for (const data of [null, 'text', Buffer.alloc(0), Buffer.alloc(40), new Uint8Array([0xe9])]) {
      chyba(() => sklad.nahrat('obraz.bin', data), 400);
    }
    chyba(() => sklad.nahrat('a.bin', obraz(MAX_VELIKOST + 1)), 413);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('odmítne i kolizi po vyčištění, zkrácení nebo změně velikosti písmen', () => {
    const prvni = sklad.nahrat('Hugo-zelva.bin', obraz());
    for (const n of ['Hugo-zelva.bin', 'hugo-ZELVA.bin', 'Hugo želva.BIN', '../Hugo-zelva.bin']) {
      chyba(() => sklad.nahrat(encodeURIComponent(n), obraz(100)), 409);
    }
    expect(sklad.seznam()).toEqual([prvni]);
    const predpona = 'a'.repeat(60);
    sklad.nahrat(predpona + 'x.bin', obraz());
    chyba(() => sklad.nahrat(predpona + 'y.bin', obraz()), 409);
    fs.writeFileSync(cesta('SOUKROMY.BIN'), obraz());
    chyba(() => sklad.nahrat('soukromy.bin', obraz()), 409);
  });

  it('ponechá pořadí od nejnovějšího a při shodě podle názvu', () => {
    for (const n of ['b.bin', 'a.bin', 'c.bin']) {
      sklad.nahrat(n, obraz(256));
      fs.utimesSync(cesta(n), 1000, n === 'c.bin' ? 2000 : 1000);
    }
    expect(sklad.seznam().map((s) => s.soubor)).toEqual(['c.bin', 'a.bin', 'b.bin']);
  });

  it('přesný název a verze jsou povinné pro stažení i pro smazání', () => {
    const { soubor, sha256, md5 } = sklad.nahrat('hugo.bin', obraz());
    for (const n of ['../hugo.bin', '..%2Fhugo.bin', 'HUGO.bin', 'hugo.bin:jinak', 'a/b.bin', 'con.bin']) {
      chyba(() => sklad.overit(n, sha256), 404);
      chyba(() => sklad.smazat(n, sha256), 404);
    }
    for (const neplatna of ['', md5, 'x'.repeat(64)]) {
      chyba(() => sklad.overit(soubor, neplatna), 400);
      chyba(() => sklad.smazat(soubor, neplatna), 400);
    }
    const vydana = sklad.overit(soubor, sha256).data;
    const nova = obraz(70_000, 8);
    fs.writeFileSync(cesta(soubor), nova);
    chyba(() => sklad.overit(soubor, sha256), 409);
    chyba(() => sklad.smazat(soubor, sha256), 409);
    expect(vydana.equals(obraz())).toBe(true);
    expect(fs.readFileSync(cesta(soubor)).equals(nova)).toBe(true);
  });

  it('seznam vynechá poškozené, prázdné a příliš velké soubory i složky', () => {
    const ok = sklad.nahrat('v1.bin', obraz());
    fs.mkdirSync(cesta('slozka.bin'));
    fs.writeFileSync(cesta('mimo.bin'), Buffer.alloc(128));
    fs.writeFileSync(cesta('prazdny.bin'), '');
    fs.writeFileSync(cesta('velky.bin'), obraz());
    fs.truncateSync(cesta('velky.bin'), MAX_VELIKOST * 100);
    expect(sklad.seznam()).toEqual([ok]);
    for (const n of ['slozka.bin', 'velky.bin', 'prazdny.bin', 'mimo.bin']) {
      chyba(() => sklad.overit(n, ok.sha256), 409);
      chyba(() => sklad.smazat(n, ok.sha256), 409);
      expect(fs.existsSync(cesta(n))).toBe(true);
    }
  });

  it('odmítne pevný odkaz i v případě stejné verze', () => {
    const { soubor, sha256 } = sklad.nahrat('hugo.bin', obraz());
    const mimo = path.join(dir, 'mimo.bin');
    fs.linkSync(cesta(soubor), mimo);
    expect(sklad.seznam()).toEqual([]);
    chyba(() => sklad.overit(soubor, sha256), 409);
    chyba(() => sklad.smazat(soubor, sha256), 409);
    expect(fs.readFileSync(mimo).equals(obraz())).toBe(true);
  });

  it('neprochází symbolický odkaz na obraz firmwaru', ({ skip }) => {
    const { soubor, sha256 } = sklad.nahrat('hugo.bin', obraz());
    const mimo = path.join(dir, 'mimo.bin');
    fs.renameSync(cesta(soubor), mimo);
    try { fs.symlinkSync(mimo, cesta(soubor), 'file'); } catch (e) {
      // Na některých počítačích Windows nemá běžný účet právo vytvářet odkazy na soubor.
      if (process.platform === 'win32' && (e as NodeJS.ErrnoException).code === 'EPERM') return skip();
      throw e;
    }
    expect(sklad.seznam()).toEqual([]);
    chyba(() => sklad.overit(soubor, sha256), 409);
    chyba(() => sklad.smazat(soubor, sha256), 409);
    chyba(() => sklad.nahrat(soubor, obraz()), 409);
    expect(fs.readFileSync(mimo).equals(obraz())).toBe(true);
  });

  it('odmítne přesměrovaný sklad i jeho nadřazenou složku', () => {
    const { soubor, sha256 } = sklad.nahrat('hugo.bin', obraz());
    const odkaz = path.join(dir, 'odkaz');
    fs.symlinkSync(slozka, odkaz, 'junction');
    for (const koren of [odkaz, path.join(odkaz, 'vnorena')]) {
      const jiny = new SkladFirmwaru(koren);
      chyba(() => jiny.seznam(), 409);
      chyba(() => jiny.nahrat('novy.bin', obraz()), 409);
      chyba(() => jiny.overit(soubor, sha256), 409);
      chyba(() => jiny.smazat(soubor, sha256), 409);
    }
    expect(fs.readdirSync(slozka)).toEqual([soubor]);
    expect(fs.readFileSync(cesta(soubor)).equals(obraz())).toBe(true);
  });

  it('omezí počet obrazů i položek bez přípony před prvním čtením obsahu', () => {
    for (let i = 0; i < 16; i++) sklad.nahrat(i + '.bin', obraz(100));
    expect(sklad.seznam()).toHaveLength(16);
    chyba(() => sklad.nahrat('dalsi.bin', obraz(100)), 409);
    fs.writeFileSync(cesta('jiny.bin'), obraz());
    const cteni = vi.spyOn(fs, 'readSync');
    chyba(() => sklad.seznam(), 409);
    fs.unlinkSync(cesta('jiny.bin'));
    for (let i = 0; i < 113; i++) fs.writeFileSync(cesta(i + '.txt'), '');
    chyba(() => sklad.seznam(), 409);
    expect(cteni).not.toHaveBeenCalled();
  });

  it('při přerušení zápisu neukáže rozpracovaný obraz a zachová staré soubory', () => {
    const pred = sklad.nahrat('v1.bin', obraz());
    const ctenar = new SkladFirmwaru(slozka);
    let behemZapisu;
    vi.spyOn(fs, 'fsyncSync').mockImplementationOnce(() => {
      behemZapisu = ctenar.seznam();
      throw new Error('Zápis byl přerušen.');
    });
    chyba(() => sklad.nahrat('v2.bin', obraz()), 500);
    expect(behemZapisu).toEqual([pred]);
    expect(fs.readdirSync(slozka)).toEqual(['v1.bin']);
    expect(ctenar.seznam()).toEqual([pred]);
  });

  it('předčasný konec čtení nevydá neúplný obraz ani nepovolí jeho odstranění', () => {
    const verze = sklad.nahrat('v1.bin', obraz());
    vi.spyOn(fs, 'readSync').mockReturnValueOnce(0).mockReturnValueOnce(0);
    chyba(() => sklad.overit(verze.soubor, verze.sha256), 409);
    chyba(() => sklad.smazat(verze.soubor, verze.sha256), 409);
    expect(sklad.seznam()).toEqual([verze]);
  });

  it('po pádu nechá pracovní složku nedotčenou a čte jen zveřejněné obrazy', () => {
    const pred = sklad.nahrat('v1.bin', obraz());
    fs.mkdirSync(cesta('.zapis'));
    const zbytek = cesta('.zapis/obraz.tmp');
    fs.writeFileSync(zbytek, obraz(64));
    chyba(() => sklad.nahrat('v2.bin', obraz()), 409);
    chyba(() => sklad.smazat(pred.soubor, pred.sha256), 409);
    expect(sklad.seznam()).toEqual([pred]);
    expect(fs.statSync(zbytek).size).toBe(64);
  });

  it('nikdy nepřepíše soubor založený těsně před zveřejněním', () => {
    const puvodni = fs.linkSync;
    const jiny = obraz(100, 8);
    vi.spyOn(fs, 'linkSync').mockImplementationOnce((odkud, kam) => {
      fs.writeFileSync(kam, jiny);
      puvodni(odkud, kam);
    });
    chyba(() => sklad.nahrat('v1.bin', obraz()), 409);
    expect(fs.readdirSync(slozka)).toEqual(['v1.bin']);
    expect(fs.readFileSync(cesta('v1.bin')).equals(jiny)).toBe(true);
  });

  it('na disku bez podpory pevných odkazů nic nezveřejní a nenechá rozpracovaný zápis', () => {
    vi.spyOn(fs, 'linkSync').mockImplementationOnce(() => {
      throw Object.assign(new Error(slozka), { code: 'ENOTSUP' });
    });
    chyba(() => sklad.nahrat('v1.bin', obraz()), 500);
    expect(fs.readdirSync(slozka)).toEqual([]);
  });

  it('při výměně těsně před přesunem vrátí novější obraz na původní místo', () => {
    const pred = sklad.nahrat('v1.bin', obraz());
    const presunout = fs.renameSync;
    const jina = obraz(4000, 8);
    vi.spyOn(fs, 'renameSync').mockImplementationOnce((odkud, kam) => {
      fs.writeFileSync(odkud, jina);
      presunout(odkud, kam);
    });
    chyba(() => sklad.smazat(pred.soubor, pred.sha256), 409);
    expect(fs.readFileSync(cesta(pred.soubor)).equals(jina)).toBe(true);
    expect(fs.readdirSync(slozka)).toEqual(['v1.bin']);
  });

  it('při obsazení původní cesty ponechá oba obrazy ke kontrole', () => {
    const pred = sklad.nahrat('v1.bin', obraz());
    const presunout = fs.renameSync;
    const druhy = obraz(4000, 8);
    const treti = obraz(100, 9);
    vi.spyOn(fs, 'renameSync').mockImplementationOnce((odkud, kam) => {
      fs.writeFileSync(odkud, druhy);
      presunout(odkud, kam);
      fs.writeFileSync(odkud, treti);
    });
    chyba(() => sklad.smazat(pred.soubor, pred.sha256), 409);
    expect(fs.readFileSync(cesta(pred.soubor)).equals(treti)).toBe(true);
    expect(fs.readFileSync(cesta('.zapis/v1.bin')).equals(druhy)).toBe(true);
    expect(sklad.seznam().map((v) => v.velikost)).toEqual([treti.length]);
  });
});
