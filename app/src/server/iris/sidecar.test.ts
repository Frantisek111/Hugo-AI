import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IrisSql, SqlChyba } from './sidecar.js';

const spustit = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawn: spustit }));

const nastaveni = {
  zapnuto: true, sqlHost: 'test.invalid', sqlPort: 1972, namespace: 'TEST',
  user: 'test', pass: 'testovaci-heslo', fhirUrl: 'https://test.invalid/fhir',
};

class Proces extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  exitCode: number | null = null;
  signalCode = null;
  kill = vi.fn();
  zapisy: Buffer[] = [];

  constructor() {
    super();
    this.stdin.on('data', (data) => this.zapisy.push(data));
  }

  dotaz(index = 0) {
    return JSON.parse(this.zapisy[index].toString());
  }

  odpoved(data: unknown) {
    this.stdout.write(JSON.stringify(data) + '\n');
  }
}

const prazdne = { sloupce: [], radky: [] };
const uspech = (id: number) => ({ id, ok: true, ...prazdne });
let sql: IrisSql;
let p: Proces;

beforeEach(() => {
  p = new Proces();
  spustit.mockReset().mockReturnValue(p);
  sql = new IrisSql(() => nastaveni, 'test-python');
});

afterEach(() => {
  sql.zastavit();
  p.emit('close');
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('Soukromá služba SQL pro IRIS', () => {
  it('posílá jednotlivé příkazy jen rourou, složí i rozdělený znak UTF-8 a předá výsledek správnému volajícímu', async () => {
    vi.stubEnv('HUGO_DALSI_KLIC', 'nezverejnovat');
    vi.stubEnv('PYTHONPATH', 'cizi-moduly');
    const cteni = sql.sql('SELECT ?', ['Čára\nřádek']);
    const zapis = sql.sql('INSERT INTO T VALUES (?)', [5]);
    expect(spustit).toHaveBeenCalledTimes(1);
    const [python, argumenty, volby] = spustit.mock.calls[0];
    expect(python).toBe('test-python');
    expect(argumenty).toEqual([expect.stringMatching(/iris_sql\.py$/)]);
    expect(volby).toMatchObject({ stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    expect(volby.env.IRIS_SQL_HOST).toBe(nastaveni.sqlHost);
    for (const klic of ['HUGO_DALSI_KLIC', 'PYTHONPATH', 'HUGO_SIDECAR_PORT', 'HUGO_SIDECAR_TOKEN']) {
      expect(volby.env).not.toHaveProperty(klic);
    }
    expect(p.zapisy).toHaveLength(1);
    expect(p.zapisy[0].toString().split('\n')).toHaveLength(2);
    expect(p.dotaz()).toEqual({ id: 1, sql: 'SELECT ?', params: ['Čára\nřádek'] });
    const data = { sloupce: ['text'], radky: [['Řeka 🐻']] };
    const zprava = Buffer.from(JSON.stringify({ id: 1, ok: true, ...data }) + '\n');
    const rez = zprava.indexOf('🐻') + 1;
    p.stdout.write(zprava.subarray(0, rez));
    p.stdout.write(zprava.subarray(rez, -1));
    expect(p.zapisy).toHaveLength(1);
    p.stdout.write('\n');
    await expect(cteni).resolves.toEqual(data);
    expect(p.dotaz(1)).toEqual({ id: 2, sql: 'INSERT INTO T VALUES (?)', params: [5] });
    p.odpoved(uspech(2));
    await expect(zapis).resolves.toEqual(prazdne);
  });

  it('chybu ovladače vrátí bez soukromých údajů a další dotaz pošle jen jednou', async () => {
    const chyba = expect(sql.sql('INSERT', ['citlivé'])).rejects.toMatchObject({
      message: 'Místní služba IRIS nemohla dokončit dotaz SQL.',
    });
    const dalsi = sql.sql('SELECT 1');
    p.odpoved({ id: 1, ok: false, chyba: 'citlivé, testovaci-heslo' });
    await chyba;
    p.odpoved(uspech(2));
    await expect(dalsi).resolves.toEqual(prazdne);
    expect(p.zapisy).toHaveLength(2);
    expect(p.dotaz(1).sql).toBe('SELECT 1');
  });

  it('při opakované přípravě tabulky předá pouze známou chybu bez textu z ovladače', async () => {
    const chyba = expect(sql.sql('CREATE TABLE HUGO.Pamet (ID INT)')).rejects.toThrow('Tabulka již existuje.');
    p.odpoved({ id: 1, ok: false, kod: -201, chyba: 'citlivé' });
    await chyba;
  });

  it('při ztrátě odpovědi neopakuje zápis, odmítne i frontu a ignoruje pozdní data starého procesu', async () => {
    const prvni = p;
    const stav = Promise.allSettled([sql.sql('INSERT'), sql.sql('SELECT 1')]);
    prvni.emit('exit', 1);
    for (const r of await stav) expect(r).toMatchObject({ status: 'rejected', reason: expect.any(SqlChyba) });
    expect(prvni.zapisy).toHaveLength(1);
    expect(spustit).toHaveBeenCalledTimes(1);
    p = new Proces();
    spustit.mockReturnValue(p);
    const novy = sql.sql('SELECT 2');
    prvni.odpoved(uspech(1));
    prvni.stdin.emit('error', new Error('testovaci-heslo'));
    prvni.emit('close');
    expect(p.dotaz()).toEqual({ id: 3, sql: 'SELECT 2', params: [] });
    p.odpoved(uspech(3));
    await expect(novy).resolves.toEqual(prazdne);
    expect(p.zapisy).toHaveLength(1);
  });

  it('počítá lhůtu už od zařazení a ukončí čekání i u neúplného řádku', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const prvni = sql.sql('SELECT 1');
    const druha = expect(sql.sql('INSERT')).rejects.toThrow('Čas pro dotaz SQL vypršel');
    const treti = expect(sql.sql('INSERT')).rejects.toBeInstanceOf(SqlChyba);
    await vi.advanceTimersByTimeAsync(19_900);
    p.odpoved(uspech(1));
    await prvni;
    p.stdout.write('{"id":2');
    await vi.advanceTimersByTimeAsync(101);
    await Promise.all([druha, treti]);
    expect(p.zapisy).toHaveLength(2);
    expect(p.kill).toHaveBeenCalledTimes(1);
  });

  it('zastavení odmítne celou frontu, zavře vstup a vynutí konec jen po uplynutí lhůty', async () => {
    vi.useFakeTimers();
    const stav = Promise.allSettled([sql.sql('SELECT 1'), sql.sql('INSERT')]);
    sql.zastavit();
    sql.zastavit();
    for (const r of await stav) expect(r.status).toBe('rejected');
    expect(p.zapisy).toHaveLength(1);
    expect(p.stdin.writableEnded).toBe(true);
    expect(p.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_001);
    expect(p.kill).toHaveBeenCalledTimes(1);
  });

  it('při běžném ukončení nechá Python zavřít spojení a nový dotaz začne s novým procesem', async () => {
    vi.useFakeTimers();
    const stary = p;
    const prvni = sql.sql('SELECT 1');
    stary.odpoved(uspech(1));
    await prvni;
    sql.zastavit();
    stary.emit('close');
    await vi.advanceTimersByTimeAsync(1_001);
    expect(stary.kill).not.toHaveBeenCalled();
    p = new Proces();
    spustit.mockReturnValue(p);
    const novy = sql.sql('SELECT 2');
    p.odpoved(uspech(2));
    await expect(novy).resolves.toEqual(prazdne);
    expect(spustit).toHaveBeenCalledTimes(2);
  });

  it('omezuje velikost požadavku v bajtech, počet čekajících i velikost rozdělené odpovědi', async () => {
    await expect(sql.sql('SELECT ?', ['ě'.repeat(1_000_000)])).rejects.toBeInstanceOf(SqlChyba);
    await expect(sql.sql('SELECT ?', [1n])).rejects.toBeInstanceOf(SqlChyba);
    await expect(sql.sql('INSERT', [NaN])).rejects.toBeInstanceOf(SqlChyba);
    await expect(sql.sql('INSERT', [undefined])).rejects.toBeInstanceOf(SqlChyba);
    expect(spustit).not.toHaveBeenCalled();
    const stav = Promise.allSettled(Array.from({ length: 32 }, () => sql.sql('SELECT 1')));
    await expect(sql.sql('SELECT 2')).rejects.toThrow('Fronta požadavků SQL je plná');
    p.stdout.write('ě'.repeat(999_999));
    p.stdout.write('abc');
    expect((await stav).every((r) => r.status === 'rejected')).toBe(true);
    expect(p.zapisy).toHaveLength(1);
    expect(p.kill).toHaveBeenCalledTimes(1);
  });

  it.each([
    Buffer.from('citlivé údaje\n'),
    Buffer.from([255, 10]),
    Buffer.from(JSON.stringify(uspech(2)) + '\n'),
    Buffer.from(JSON.stringify({ ...uspech(1), radky: [[1]] }) + '\n'),
    Buffer.from(JSON.stringify(uspech(1)) + '\n' + JSON.stringify(uspech(2)) + '\n'),
  ])('odmítne porušenou nebo cizí odpověď č. %#', async (data) => {
    const chyba = expect(sql.sql('SELECT 1')).rejects.toMatchObject({ message: expect.not.stringMatching(/citlivé/) });
    p.stdout.write(data);
    await chyba;
    expect(p.kill).toHaveBeenCalledTimes(1);
  });

  it('obslouží chybu při spuštění i uzavřenou rouru bez úniku textu výjimky', async () => {
    spustit.mockImplementationOnce(() => { throw new Error('testovaci-heslo'); });
    await expect(sql.sql('SELECT')).rejects.toThrow('Místní službu IRIS se nepodařilo spustit.');
    const chyba = expect(sql.sql('INSERT')).rejects.toMatchObject({ message: expect.not.stringMatching(/testovaci-heslo/) });
    p.stdin.emit('error', new Error('testovaci-heslo'));
    await chyba;
    expect(p.zapisy).toHaveLength(1);
  });
});
