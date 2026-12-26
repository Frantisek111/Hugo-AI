import assert from 'node:assert/strict';
import { test } from 'node:test';
import scenar from '../mock-server/scenar.json';
import { nazevNavstevy } from '../src/store/obnova';
import { poUdalosti, prazdnyPohled, precistSnimek, precistUdalost } from '../src/net/snapshot';

test('kód bez vyšetření zachová spojení, bez náhradních kroků nebo nálepek', () => {
  assert.equal(nazevNavstevy(''), 'Bez vyšetření');
  assert.equal(nazevNavstevy('jine'), 'Jiné vyšetření');
  assert.equal(nazevNavstevy('constructor'), 'Vyšetření neuvedeno');
  assert.equal(nazevNavstevy('odber'), 'Odběr krve');
  const z = precistSnimek({
    stav: 'probiha', vysetreni: '', krok: 'vpich', pripraveno: ['priprava'],
    udalosti: [{ typ: 'krok', krok: 'vpich', ts: 1 }, { typ: 'pruvodce', krok: 'vpich', jak: 'zkouska', ts: 2 }],
  }, '');
  assert.equal(z?.stav, 'probiha');
  assert.equal(z?.krok, null);
  assert.deepEqual(z?.pripraveno, []);
  assert.deepEqual(z?.udalosti, []);
  assert.equal(precistUdalost({ typ: 'pruvodce', krok: 'vpich', jak: 'zkouska', vysetreni: '', ts: 2 }, 'odber'), null);
});

test('RodicSnapshot přečte plán, skutečné kroky, stav medvídka a hodnotu 0', () => {
  const snimek = precistSnimek({
    stav: 'probiha', krok: 'gumicka', vysetreni: 'odber', strach_pred: 0, strach_po: null,
    plan: { text: 'počítá do deseti', zdroj: 'domov', cas: '2026-01-02T03:04:05Z' },
    pripraveno: [{ krok: 'priprava', jak: 'vysvetleno', cas: '2026-01-02T03:04:05Z' }, { krok: 'gumicka' }],
    max: { online: true, cinnost: 'dycha' },
    udalosti: [{ typ: 'plan', text: 'předchozí' }, { typ: 'max', online: false }, { typ: 'strach', hodnota: 3, kdy: 'pred' }],
  }, 'odber');
  assert.ok(snimek);
  assert.equal(snimek.plan, 'počítá do deseti');
  assert.equal(snimek.plan.charAt(0), 'p');
  assert.deepEqual(snimek.pripraveno, ['priprava', 'gumicka']);
  assert.deepEqual(snimek.max, { online: true, cinnost: 'dycha' });
  assert.equal(snimek.strachPred, 0);
  assert.equal(snimek.strachPo, null);
});

test('aktuální prázdné hodnoty nepřebírají starý stav a události neobsahují soukromá pole', () => {
  const snimek = precistSnimek({
    stav: 'ceka', krok: null, max: null, plan: null, pripraveno: [], strach_pred: null,
    udalosti: [
      { typ: 'krok', krok: 'gumicka' }, { typ: 'max', online: true }, { typ: 'plan', text: 'ukázka' },
      { typ: 'strach', hodnota: 2, kdy: 'pred' }, { typ: 'pruvodce', krok: 'priprava' },
      { typ: 'prosba', text: 'prosí o deku', vyrizeno: true, citace: 'soukromé', prepis: 'soukromé' },
      { typ: 'souhrn', text: 'soukromé' }, { typ: 'prepis', text: 'soukromé' }, null,
    ],
  }, 'odber');
  assert.ok(snimek);
  assert.deepEqual([snimek.krok, snimek.max, snimek.plan, snimek.strachPred], [null, null, null, null]);
  assert.deepEqual(snimek.pripraveno, []);
  assert.doesNotMatch(JSON.stringify(snimek), /citace|prepis|souhrn|soukromé/);
  assert.equal(snimek.prosby[0].vyrizeno, true);
});

test('původní ukázka, seznam i řetězec s čárkami dávají stejný výsledek', () => {
  let z = prazdnyPohled();
  for (const data of scenar.udalosti) {
    const u = precistUdalost(data, 'odber');
    assert.ok(u);
    z = poUdalosti(z, u);
  }
  assert.equal(z.stav, 'hotovo');
  assert.equal(z.prosby.length, 1);
  assert.equal(z.prosby[0].vyrizeno, true);
  assert.deepEqual(z.pripraveno, ['priprava', 'gumicka']);
  for (const pripraveno of ['priprava, gumicka,priprava', ['priprava', 'gumicka']]) {
    assert.deepEqual(precistSnimek({ udalosti: scenar.udalosti, plan: z.plan, pripraveno }, 'odber'), z);
  }
});

test('neznámé události, vadné hodnoty a jiný druh vyšetření se zahodí', () => {
  for (const u of [null, {}, { typ: 'krok', krok: 'gel' }, { typ: 'pruvodce', krok: 'priprava', vysetreni: 'uzv' },
    { typ: 'strach', hodnota: null, kdy: 'pred' }, { typ: 'strach', hodnota: 6, kdy: 'pred' },
    { typ: 'plan', text: {} }, { typ: 'ping' }]) assert.equal(precistUdalost(u, 'ekg'), null);
  assert.equal(precistSnimek({ stav: 'ceka', vysetreni: 'ekg' }, 'odber'), null);
  assert.equal(precistSnimek({ chyba: 'error' }, 'odber'), null);
  assert.deepEqual(precistSnimek({ pripraveno: [null, 'zakrok', 'gel', { krok: 'gel' }] }, 'uzv')?.pripraveno, ['gel']);
  const behem = precistUdalost({ typ: 'strach', hodnota: 1, kdy: 'behem' }, 'uzv');
  assert.ok(behem);
  const z = poUdalosti(prazdnyPohled(), behem);
  assert.equal(z.strachPred, null);
  assert.equal(z.strachPo, null);
});
