import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CHYBA_REZERVACE, rezervovatData, umisteni } from './rezervaceDat.mjs';

let koren: string;
const uvolneni: Array<() => Promise<void>> = [];

beforeEach(() => {
  koren = fs.mkdtempSync(path.join(fs.realpathSync.native(tmpdir()), 'NEVYPISOVAT-'));
});

afterEach(async () => {
  for (const uvolnit of uvolneni.splice(0)) await uvolnit();
  fs.rmSync(koren, { recursive: true, force: true, maxRetries: 3 });
});

async function rezervuj(cesta: string) {
  const uvolnit = await rezervovatData(cesta);
  uvolneni.push(uvolnit);
  return uvolnit;
}

async function odmitne(cesta: string) {
  await expect(rezervuj(cesta)).rejects.toMatchObject({ message: CHYBA_REZERVACE });
}

it('drží stejnou rezervaci před založením složek i po něm a nezapisuje do nich', async () => {
  const data = path.join(koren, 'záloha', 'data');
  await rezervuj(data);
  await odmitne(data);
  expect(fs.readdirSync(koren)).toEqual([]);
  fs.mkdirSync(data, { recursive: true });
  await odmitne(data + path.sep);
  expect(fs.readdirSync(data)).toEqual([]);
});

it('uvolní jen svou složku a opakované uvolnění nezasáhne nového vlastníka', async () => {
  const a = path.join(koren, 'a');
  const b = path.join(koren, 'b');
  const uvolnit = await rezervuj(a);
  await rezervuj(b);
  await Promise.all([uvolnit(), uvolnit()]);
  await rezervuj(a);
  await uvolnit();
  await odmitne(a);
  await odmitne(b);
});

it('samotná rezervace nebrání konci procesu a po jeho ukončení lze složku znovu použít', async () => {
  const modul = new URL('./rezervaceDat.mjs', import.meta.url).href;
  const kod = `
    const { rezervovatData } = await import(process.argv[1]);
    await rezervovatData(process.argv[2]);
    console.log('rezervováno');
  `;
  const { stdout, stderr } = await promisify(execFile)(process.execPath,
    ['--input-type=module', '--eval', kod, modul, koren], { encoding: 'utf8', timeout: 10_000, windowsHide: true });
  expect(stdout.trim()).toBe('rezervováno');
  expect(stderr).toBe('');
  await rezervuj(koren);
}, 15_000);

it('rozpozná stejná data přes odkaz na nadřazenou složku', async () => {
  const skutecna = path.join(koren, 'oddělení');
  const odkaz = path.join(koren, 'odkaz');
  fs.mkdirSync(skutecna);
  fs.symlinkSync(skutecna, odkaz, 'junction');
  const data = path.join(skutecna, 'nová', 'data');
  const jinaCesta = path.join(odkaz, 'nová', 'data');
  expect(umisteni(jinaCesta)).toBe(data);
  await rezervuj(jinaCesta);
  await odmitne(data);
  fs.mkdirSync(data, { recursive: true });
  await odmitne(jinaCesta);
});

it.runIf(process.platform === 'win32')('na Windows sjednotí velikost písmen i u budoucí složky', async () => {
  await rezervuj(path.join(koren, 'Data'));
  await odmitne(path.join(koren, 'DATA'));
});

it('odmítne síťové cesty a přerušený odkaz bez prozrazení cesty', async () => {
  const cil = path.join(koren, 'cil');
  const odkaz = path.join(koren, 'odkaz');
  fs.mkdirSync(cil);
  fs.symlinkSync(cil, odkaz, 'junction');
  fs.rmdirSync(cil);
  for (const cesta of ['//NEVYPISOVAT/data', '\\\\NEVYPISOVAT\\data', path.join(odkaz, 'data')]) {
    expect(() => umisteni(cesta)).toThrow(CHYBA_REZERVACE);
    await odmitne(cesta);
  }
});

it('na místní adrese s otiskem cesty zavře příchozí spojení bez odpovědi a drží rezervaci dál', async () => {
  await rezervuj(koren);
  const klic = process.platform === 'win32' ? koren.toLowerCase() : koren;
  const jmeno = 'hugo-centrum-data-' + createHash('sha256').update(klic).digest('hex');
  const ipc = process.platform === 'win32' ? '\\\\.\\pipe\\' + jmeno
    : process.platform === 'linux' ? '\0' + jmeno : '/tmp/' + jmeno + '.sock';
  const spojeni = createConnection({ path: ipc });
  try {
    await new Promise<void>((resolve, reject) => {
      spojeni.on('error', reject);
      spojeni.once('close', () => resolve());
      spojeni.resume();
    });
    expect(spojeni.bytesRead).toBe(0);
    await odmitne(koren);
  } finally {
    spojeni.destroy();
  }
});
