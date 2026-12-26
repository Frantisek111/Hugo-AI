import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { disk, klic, uloziste } from './nativni';
import { dokoncitKrok, nacist, smazatVse, ulozitLekci, ulozitPlan, ulozitZnovu, ziskat, zmenit } from '../src/store/store';

beforeEach(async () => { await smazatVse(); });

test('uložená verze 1 zachová nálepky, plán a nastavení, obnoví i chybějící vyšetření', async () => {
  const plan = { divat: 'jinam', pomoc: ['dychat'], ruka: 'tatinek' };
  disk.set(klic, JSON.stringify({
    domov: 'dite', vysetreni: 'odber', hotovo: { odber: ['priprava', 'priprava', 'gel'] },
    plan, nalepky: ['odber:priprava', 'plan'], hvezdy: 2, ztlumeno: true, odskrtnuto: [0, 3],
  }));
  await nacist();
  assert.deepEqual(ziskat().hotovo, { odber: ['priprava'], ekg: [], uzv: [] });
  assert.equal(ziskat().ztlumeno, true);
  assert.deepEqual(ziskat().odskrtnuto, [0, 3]);
  assert.deepEqual(ziskat().plan, plan);
  assert.equal(dokoncitKrok('odber', 'priprava'), false);
  assert.equal(ulozitPlan({ ...plan, divat: 'divat' }), false);
  assert.equal(ziskat().hvezdy, 2);
  assert.deepEqual(ziskat().nalepky, ['odber:priprava', 'plan']);
});

test('přerušení hry, otázky a úpravy plánu přežije opětovné načtení bez neoprávněné odměny', async () => {
  zmenit(() => ({ domov: 'dite', vysetreni: 'ekg' }));
  dokoncitKrok('ekg', 'priprava');
  ulozitLekci('ekg', { krok: 'nalepky', karta: 'hra' });
  ulozitLekci('uzv', { krok: 'priprava', karta: 'otazka' });
  await nacist();
  assert.deepEqual(ziskat().rozdelano.ekg, { krok: 'nalepky', karta: 'hra' });
  assert.equal(ziskat().rozdelano.uzv?.karta, 'otazka');
  assert.equal(ziskat().hvezdy, 1);
  assert.equal(dokoncitKrok('ekg', 'nalepky'), true);
  ulozitPlan({ divat: 'divat', pomoc: ['dychat'], ruka: 'maminka' });
  const navrh = { divat: 'jinam', pomoc: ['medvidek'], krok: 'ruka' } as const;
  zmenit(() => ({ rozdelanyPlan: { ...navrh, pomoc: [...navrh.pomoc] } }));
  await nacist();
  assert.equal(ziskat().rozdelano.ekg, undefined);
  assert.equal(ziskat().rozdelanyPlan?.krok, 'ruka');
  assert.deepEqual(ziskat().rozdelanyPlan?.pomoc, ['medvidek']);
  assert.equal(ziskat().plan?.divat, 'divat');
  assert.equal(ulozitPlan({ divat: 'jinam', pomoc: ['medvidek'], ruka: 'babicka' }), false);
  assert.equal(ziskat().rozdelanyPlan, null);
  assert.equal(ziskat().hvezdy, 3);
});

test('poškozený plán ani uložený skok na zamčenou lekci neznemožní spuštění', async () => {
  disk.set(klic, JSON.stringify({
    vysetreni: '???', plan: { pomoc: 'špatně' }, rozdelanyPlan: { krok: 'shrnuti', divat: 'divat', pomoc: ['nic'] },
    rozdelano: { odber: { krok: 'vpich', karta: 'otazka' } }, hotovo: { ekg: 7 }, nalepky: null,
  }));
  await nacist();
  assert.equal(ziskat().vysetreni, null);
  assert.equal(ziskat().plan, null);
  assert.equal(ziskat().rozdelanyPlan?.krok, 'pomoc');
  assert.deepEqual(ziskat().rozdelano, {});
  assert.deepEqual(ziskat().hotovo.ekg, []);
});

test('selhání čtení nepřepíše data a chybný zápis lze zopakovat', async (t) => {
  disk.set(klic, '{');
  await nacist();
  assert.equal(ziskat().chybaUlozeni, 'cteni');
  await ulozitZnovu();
  assert.equal(disk.get(klic), '{');
  disk.set(klic, '{}');
  await nacist();
  t.mock.method(uloziste, 'setItem', async () => { throw new Error('disk'); }, { times: 1 });
  zmenit(() => ({ vysetreni: 'odber' }));
  await nacistPoZapisu();
  assert.equal(ziskat().chybaUlozeni, 'zapis');
  await ulozitZnovu();
  assert.equal(ziskat().chybaUlozeni, null);
  assert.equal(JSON.parse(disk.get(klic)!).vysetreni, 'odber');
});

const nacistPoZapisu = () => new Promise<void>((resolve) => setImmediate(resolve));

test('opožděný zápis po smazání znovu nevytvoří stav', async (t) => {
  let dokoncit!: () => void;
  const cekani = new Promise<void>((resolve) => { dokoncit = resolve; });
  t.mock.method(uloziste, 'setItem', async (k: string, v: string) => {
    await cekani;
    disk.set(k, v);
  });
  dokoncitKrok('odber', 'priprava');
  await nacistPoZapisu();
  const smazani = smazatVse();
  dokoncit();
  await smazani;
  assert.equal(disk.has(klic), false);
  assert.deepEqual(ziskat().nalepky, []);
});
