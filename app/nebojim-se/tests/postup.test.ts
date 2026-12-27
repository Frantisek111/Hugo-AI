import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { disk, klic, klicenka, klicMazani, krok, oznameni, pristupKOznameni, secureStore, studenyStart, uloziste, zpozdeni } from './nativni';
import { dokoncitKrok, nacist, smazatVse, ulozitLekci, ulozitPlan, ulozitZnovu, ziskat, zmenit } from '../src/store/store';
import { smazatTelefon } from '../src/net/soukromi';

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
  await krok();
  assert.equal(ziskat().chybaUlozeni, 'zapis');
  await ulozitZnovu();
  assert.equal(ziskat().chybaUlozeni, null);
  assert.equal(JSON.parse(disk.get(klic)!).vysetreni, 'odber');
});

test('opožděný zápis po smazání znovu nevytvoří stav', async (t) => {
  const zapis = zpozdeni<void>();
  t.mock.method(uloziste, 'setItem', async (k: string, v: string) => {
    await zapis.ceka;
    disk.set(k, v);
  });
  dokoncitKrok('odber', 'priprava');
  await krok();
  const smazani = smazatVse();
  zapis.vyresit();
  await smazani;
  assert.equal(disk.has(klic), false);
  assert.deepEqual(ziskat().nalepky, []);
});

test('dvojí spuštění čte jednou, po 12 s počká na pokyn a pozdní návštěvu už neobnoví', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pozde = zpozdeni<string>();
  const ulozeno = JSON.stringify({
    domov: 'dite', vysetreni: 'ekg', hotovo: { ekg: ['priprava'] },
    rozdelano: { ekg: { krok: 'nalepky', karta: 'hra' } }, nalepky: ['ekg:priprava'],
  });
  disk.set(klic, ulozeno);
  let pocet = 0;
  t.mock.method(uloziste, 'getItem', async (k: string) => k === klic && ++pocet === 1 ? pozde.ceka : disk.get(k) ?? null);
  const prvni = nacist();
  assert.equal(nacist(), prvni);
  await krok();
  t.mock.timers.tick(11_999);
  await krok();
  assert.equal(ziskat().chybaUlozeni, null);
  t.mock.timers.tick(1);
  await prvni;
  assert.equal(ziskat().chybaUlozeni, 'cteni');
  await ulozitZnovu();
  assert.equal(pocet, 1);
  const znovu = nacist();
  assert.equal(ziskat().nacteno, false);
  zmenit(() => ({ domov: 'rodic' }));
  await znovu;
  assert.equal(pocet, 2);
  assert.equal(ziskat().chybaUlozeni, null);
  assert.equal(ziskat().rozdelano.ekg?.karta, 'hra');
  assert.deepEqual(ziskat().nalepky, ['ekg:priprava']);
  const aktualni = ziskat();
  pozde.vyresit(JSON.stringify({
    navsteva: { jmeno: 'Ema', vysetreni: 'odber' }, sdileni: true, vazba: 'stara', domovCache: {},
  }));
  await krok();
  assert.equal(ziskat(), aktualni);
  assert.equal(ziskat().navsteva, null);
  assert.equal(disk.get(klic), ulozeno);
});

test('opožděné odmítnutí čtení po úspěšném opakování nezamkne uložený postup', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pozde = zpozdeni<string>();
  disk.set(klic, JSON.stringify({ hvezdy: 2 }));
  t.mock.method(uloziste, 'getItem', () => pozde.ceka, { times: 1 });
  const prvni = nacist();
  await krok();
  t.mock.timers.tick(12_000);
  await prvni;
  await nacist();
  pozde.odmitnout(new Error('úložiště'));
  await krok();
  assert.equal(ziskat().chybaUlozeni, null);
  assert.equal(ziskat().hvezdy, 2);
});

test('odmítnutí čtení neumožní uložit prázdný profil ani sdílet starou návštěvu', async (t) => {
  const ulozeno = JSON.stringify({
    navsteva: { jmeno: '', vysetreni: 'odber' }, sdileni: true, vazba: 'navsteva', hvezdy: 1,
  });
  disk.set(klic, ulozeno);
  t.mock.method(uloziste, 'getItem', async () => { throw new Error('úložiště'); }, { times: 1 });
  await nacist();
  assert.equal(ziskat().chybaUlozeni, 'cteni');
  assert.equal(ziskat().sdileni, false);
  zmenit(() => ({ domov: 'rodic' }));
  await ulozitZnovu();
  assert.equal(disk.get(klic), ulozeno);
  await nacist();
  assert.equal(ziskat().sdileni, true);
  assert.equal(ziskat().hvezdy, 1);
});

test('novější krok a potvrzené smazání mají přednost před probíhajícím čtením', async (t) => {
  for (const smazat of [false, true]) {
    const pozde = zpozdeni<string>();
    t.mock.method(uloziste, 'getItem', async (k: string) => k === klic ? pozde.ceka : disk.get(k) ?? null, { times: 2 });
    const pokus = nacist();
    await krok();
    if (smazat) await smazatVse();
    else dokoncitKrok('odber', 'priprava');
    pozde.vyresit(JSON.stringify({ navsteva: { jmeno: 'Ema', vysetreni: 'ekg' } }));
    await pokus;
    await krok();
    assert.equal(ziskat().navsteva, null);
    assert.deepEqual(ziskat().hotovo.odber, smazat ? [] : ['priprava']);
    assert.equal(disk.has(klic), !smazat);
  }
});

test('zaseknuté čištění starých jmen nezpřístupní profil a nové čtení nepředběhne zápis', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  disk.set(klic, JSON.stringify({ domovCache: { jmeno: 'Ema' }, hotovo: { odber: ['priprava'] } }));
  const zapis = zpozdeni<void>();
  const cteni = t.mock.method(uloziste, 'getItem');
  t.mock.method(uloziste, 'setItem', async (k: string, v: string) => {
    await zapis.ceka;
    disk.set(k, v);
  });
  const prvni = nacist();
  await krok();
  t.mock.timers.tick(12_000);
  await prvni;
  assert.equal(ziskat().chybaUlozeni, 'cteni');
  assert.deepEqual(ziskat().hotovo.odber, []);
  const dalsi = nacist();
  await krok();
  assert.deepEqual(cteni.mock.calls.map((c) => c.arguments[0]), [klicMazani, klic]);
  zapis.vyresit();
  await dalsi;
  assert.deepEqual(cteni.mock.calls.map((c) => c.arguments[0]), [klicMazani, klic, klicMazani, klic]);
  assert.deepEqual(ziskat().hotovo.odber, ['priprava']);
  assert.doesNotMatch(disk.get(klic)!, /domovCache|Ema/);
});

test('čekání na frontu má limit i pro zápis a smazání, ani pozdní dokončení neohlásí úspěch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const zapis = zpozdeni<void>();
  const cteni = t.mock.method(uloziste, 'getItem');
  t.mock.method(uloziste, 'setItem', async (k: string, v: string) => {
    await zapis.ceka;
    disk.set(k, v);
  });
  dokoncitKrok('odber', 'priprava');
  await krok();
  t.mock.timers.tick(12_000);
  await krok();
  assert.equal(ziskat().chybaUlozeni, 'zapis');
  const pokus = nacist();
  t.mock.timers.tick(12_000);
  await pokus;
  assert.equal(ziskat().chybaUlozeni, 'cteni');
  const mazani = smazatTelefon();
  t.mock.timers.tick(12_000);
  assert.equal(await mazani, false);
  assert.equal(ziskat().nacteno, false);
  zapis.vyresit();
  await krok();
  assert.equal(cteni.mock.callCount(), 0);
  assert.equal(ziskat().nacteno, false);
  assert.equal(disk.has(klic), false);
  assert.equal(await smazatTelefon(), true);
  assert.equal(ziskat().nacteno, true);
});

test('při pomalém mazání klíčenky zůstane postup po 12 s zamčený až do výslovného opakování', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pozde = zpozdeni<void>();
  const klicDomova = 'hugo_domov_token';
  klicenka.set(klicDomova, 'puvodni');
  const mazani = t.mock.method(secureStore, 'deleteItemAsync', async (k: string) => {
    if (k === klicDomova) await pozde.ceka;
    klicenka.delete(k);
  });
  let vysledek: boolean | undefined;
  const prvni = smazatTelefon().then((ok) => { vysledek = ok; });
  await krok();
  t.mock.timers.tick(11_999);
  await krok();
  assert.equal(vysledek, undefined);
  assert.equal(ziskat().nacteno, false);
  t.mock.timers.tick(1);
  await prvni;
  assert.equal(vysledek, false);
  assert.equal(klicenka.get(klicDomova), 'puvodni');
  pozde.vyresit();
  await krok();
  assert.equal(mazani.mock.callCount(), 2);
  assert.equal(klicenka.has(klicDomova), false);
  assert.equal(disk.get(klicMazani), '1');
  await nacist();
  zmenit(() => ({ domov: 'dite' }));
  await ulozitZnovu();
  assert.equal(ziskat().nacteno, false);
  assert.equal(ziskat().domov, null);
  assert.equal(disk.has(klic), false);
  assert.equal(await smazatTelefon(), true);
  assert.equal(disk.has(klicMazani), false);
  assert.equal(ziskat().nacteno, true);
});

for (const metoda of ['cancelAllScheduledNotificationsAsync', 'dismissAllNotificationsAsync'] as const) {
  test(`čekání na ${metoda} lze opakovat bez souběžného mazání nové návštěvy`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const pozde = zpozdeni<void>();
    const upozorneni = t.mock.method(pristupKOznameni, metoda, async () => {
      await pozde.ceka;
      oznameni.length = 0;
    });
    const odstraneni = t.mock.method(uloziste, 'removeItem');
    const klice = t.mock.method(secureStore, 'deleteItemAsync');
    const prvni = smazatTelefon();
    await krok();
    t.mock.timers.tick(12_000);
    assert.equal(await prvni, false);
    assert.equal(ziskat().nacteno, false);

    const dalsi = smazatTelefon();
    assert.equal(await smazatTelefon(), false);
    await krok();
    assert.equal(ziskat().nacteno, false);
    assert.equal(upozorneni.mock.callCount(), 1);
    assert.equal(odstraneni.mock.callCount(), 1);
    assert.equal(klice.mock.callCount(), 2);
    pozde.vyresit();
    assert.equal(await dalsi, true);
    assert.equal(ziskat().nacteno, true);

    klicenka.set('hugo_rodic_token', 'novy');
    oznameni.push('nové');
    dokoncitKrok('ekg', 'priprava');
    await krok();
    t.mock.timers.tick(12_000);
    await krok();
    assert.equal(klicenka.get('hugo_rodic_token'), 'novy');
    assert.deepEqual(oznameni, ['nové']);
    assert.deepEqual(JSON.parse(disk.get(klic)!).hotovo.ekg, ['priprava']);
    assert.equal(upozorneni.mock.callCount(), 1);
    klicenka.clear();
    oznameni.length = 0;
  });
}

test('po chybě při rušení oznámení zůstane postup zamčený i po dokončení ostatních operací', async (t) => {
  t.mock.method(pristupKOznameni, 'cancelAllScheduledNotificationsAsync', () => { throw new Error('telefon'); }, { times: 1 });
  assert.equal(await smazatTelefon(), false);
  assert.equal(ziskat().nacteno, false);
  assert.equal(await smazatTelefon(), true);
  assert.equal(ziskat().nacteno, true);
});

test('při přerušeném mazání má značka přednost před původní návštěvou i její migrací', async (t) => {
  const puvodni = JSON.stringify({
    domov: 'rodic', navsteva: { jmeno: 'Ema', vysetreni: 'ekg' }, sdileni: true, vazba: 'puvodni',
    hugoDoma: { ucet: '1', server: 'https://centrum.test' }, domovCache: {}, hvezdy: 3,
  });
  disk.set(klic, puvodni);
  const cekani = zpozdeni<void>();
  let znackaPriMazani: string | undefined;
  const cteni = t.mock.method(uloziste, 'getItem');
  t.mock.method(uloziste, 'removeItem', async () => {
    znackaPriMazani = disk.get(klicMazani);
    await cekani.ceka;
    throw new Error('disk');
  }, { times: 1 });
  const mazani = smazatTelefon();
  await krok();
  assert.equal(znackaPriMazani, '1');
  const telefon = studenyStart();
  assert.equal(telefon.ziskat().chybaUlozeni, null);
  await telefon.nacist();
  assert.equal(telefon.ziskat().chybaUlozeni, 'mazani');
  assert.equal(telefon.ziskat().nacteno, false);
  assert.equal(telefon.ziskat().navsteva, null);
  assert.equal(telefon.ziskat().hugoDoma, null);
  assert.equal(telefon.ziskat().sdileni, false);
  assert.equal(telefon.ziskat().hvezdy, 0);
  telefon.zmenit(() => ({ domov: 'dite' }));
  await telefon.ulozitZnovu();
  await telefon.nacist();
  assert.deepEqual(cteni.mock.calls.map((c) => c.arguments[0]), [klicMazani]);
  assert.equal(disk.get(klic), puvodni);
  cekani.vyresit();
  assert.equal(await mazani, false);
  assert.equal(disk.get(klicMazani), '1');
  assert.equal(await telefon.smazatTelefon(), true);
  assert.equal(disk.size, 0);

  const cisty = studenyStart();
  await cisty.nacist();
  assert.equal(cisty.ziskat().nacteno, true);
  assert.equal(cisty.ziskat().chybaUlozeni, null);
  assert.equal(cisty.ziskat().domov, null);
  cisty.dokoncitKrok('ekg', 'priprava');
  await krok();
  const dalsi = studenyStart();
  await dalsi.nacist();
  assert.deepEqual(dalsi.ziskat().hotovo.ekg, ['priprava']);
  assert.equal(dalsi.ziskat().hvezdy, 1);
});

for (const cast of ['klíčenka', 'oznámení', 'značka'] as const) {
  test(`nedokončené smazání přežije restart bez profilu – ${cast}`, async (t) => {
    disk.set(klic, JSON.stringify({ hvezdy: 2 }));
    const selhat = async () => { throw new Error('telefon'); };
    if (cast === 'klíčenka') t.mock.method(secureStore, 'deleteItemAsync', selhat, { times: 1 });
    if (cast === 'oznámení') t.mock.method(pristupKOznameni, 'dismissAllNotificationsAsync', selhat, { times: 1 });
    if (cast === 'značka') t.mock.method(uloziste, 'removeItem', async (k: string) => {
      if (k === klicMazani) return selhat();
      disk.delete(k);
    }, { times: 2 });
    assert.equal(await smazatTelefon(), false);
    assert.deepEqual([...disk], [[klicMazani, '1']]);
    const telefon = studenyStart();
    await telefon.nacist();
    assert.equal(telefon.ziskat().chybaUlozeni, 'mazani');
    assert.equal(telefon.ziskat().nacteno, false);
    assert.deepEqual([...disk], [[klicMazani, '1']]);
    assert.equal(await telefon.smazatTelefon(), true);
    assert.equal(disk.size, 0);
    const cisty = studenyStart();
    await cisty.nacist();
    assert.equal(cisty.ziskat().nacteno, true);
    assert.equal(cisty.ziskat().chybaUlozeni, null);
  });
}

test('bez potvrzeného zápisu značky se profil nesmaže a telefon neohlásí úspěch', async (t) => {
  const puvodni = JSON.stringify({ hvezdy: 3 });
  disk.set(klic, puvodni);
  const odstraneni = t.mock.method(uloziste, 'removeItem');
  t.mock.method(uloziste, 'setItem', async () => { throw new Error('disk'); }, { times: 1 });
  assert.equal(await smazatTelefon(), false);
  assert.equal(odstraneni.mock.callCount(), 0);
  assert.equal(disk.get(klic), puvodni);
  assert.equal(ziskat().nacteno, false);
  assert.equal(await smazatTelefon(), true);
  assert.equal(disk.size, 0);
});
