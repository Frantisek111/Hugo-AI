import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hlasoveTexty } from '../src/audio/texty';
import { sprity } from '../src/components/sprites';
import { postupy, type HraId } from '../src/content/procedures';
import { kroky, prubeh, zacatek } from '../src/games/kroky';
import { cs } from '../src/i18n/cs';

const hry = Object.values(postupy).flatMap((p) => p.kroky.map((k) => k.dite.hra));
const cviceni = hry.filter((h) => h !== 'kdoSedi');
const puvodni = (hra: HraId) => prubeh(zacatek(hra), { typ: 'predvolba', ctecka: false, omezit: false });

test('každé cvičení má krátké vlastní pokyny, obrázky a samostatný klíč pro český hlas', () => {
  const hlas = hlasoveTexty();
  assert.deepEqual(Object.keys(kroky).sort(), [...new Set(cviceni)].sort());
  for (const hra of cviceni) {
    const krokyHry = kroky[hra];
    assert.ok(krokyHry.length >= 2 && krokyHry.length <= 4, hra);
    assert.equal(new Set(krokyHry.map((k) => k.akce)).size, krokyHry.length);
    for (const [i, k] of krokyHry.entries()) {
      assert.ok(sprity[k.ikona]?.length && k.akce.trim() && k.text.trim(), hra);
      assert.doesNotMatch(k.text + ' ' + k.akce, /podrž|zadrž|nehýbej|ztuhni|přetáhni|přejeď|rychle|sekund|nebolí/i);
      assert.equal(hlas[`hra.kroky.${hra}.${i}`], undefined);
      assert.equal(cs.hry.krok(i + 1, 3), `Krok ${i + 1} ze 3`);
    }
  }
  for (const hra of ['gel', 'ultrazvuk', 'utritGel'] as const) {
    for (const k of kroky[hra]) if (/bříš/i.test(k.text)) assert.match(k.text, /Hug/);
  }
});

test('před zjištěním předvoleb hra čeká, obě předvolby přístupnosti vedou ke krokům a výběr doprovodu zůstává', () => {
  for (const hra of cviceni) {
    const s = zacatek(hra);
    assert.equal(s.rezim, null);
    assert.equal(prubeh(s, { typ: 'dohrano', pokus: 0 }), s);
    assert.equal(puvodni(hra).rezim, 'puvodni');
    for (const [ctecka, omezit] of [[true, false], [false, true], [true, true]]) {
      const klid = prubeh(s, { typ: 'predvolba', ctecka, omezit });
      assert.equal(klid.rezim, 'kroky');
      assert.equal(prubeh(klid, { typ: 'zvolit', rezim: 'puvodni' }).rezim, 'puvodni');
    }
    const volba = prubeh(s, { typ: 'zvolit', rezim: 'kroky' });
    assert.equal(prubeh(volba, { typ: 'predvolba', ctecka: false, omezit: false }), volba);
  }
  const kdo = zacatek('kdoSedi');
  assert.equal(kdo.rezim, 'puvodni');
  assert.equal(prubeh(kdo, { typ: 'zvolit', rezim: 'kroky' }), kdo);
  assert.equal(prubeh(kdo, { typ: 'dohrano', pokus: 0 }).hotovo, true);
});

test('jeden stisk znamená jeden krok a až poslední dovolí pokračovat', () => {
  for (const hra of cviceni) {
    let s = prubeh(puvodni(hra), { typ: 'zvolit', rezim: 'kroky' });
    for (const [krok] of kroky[hra].entries()) {
      assert.equal(s.krok, krok);
      assert.equal(s.hotovo, false);
      const tuk = { typ: 'tuk', krok, pokus: s.pokus } as const;
      s = prubeh(s, tuk);
      assert.equal(prubeh(s, tuk), s);
    }
    assert.equal(s.hotovo, true);
    assert.equal(prubeh(s, { typ: 'zvolit', rezim: 'puvodni' }), s);
  }
});

test('přepnutí zahájí nový pokus, starý časovač ani opožděné ťuknutí ho nedokončí', () => {
  const puvod = puvodni('socha');
  const konec = { typ: 'dohrano', pokus: puvod.pokus } as const;
  const prvni = prubeh(puvod, { typ: 'zvolit', rezim: 'kroky' });
  assert.equal(prubeh(prvni, konec), prvni);
  const tuk = { typ: 'tuk', pokus: prvni.pokus, krok: 0 } as const;
  const druhy = prubeh(prvni, tuk);
  assert.equal(druhy.krok, 1);
  assert.equal(prubeh(druhy, { typ: 'zvolit', rezim: 'kroky' }), druhy);
  const znovu = prubeh(druhy, { typ: 'zvolit', rezim: 'puvodni' });
  assert.equal(prubeh(znovu, konec), znovu);
  assert.equal(prubeh(znovu, { typ: 'dohrano', pokus: znovu.pokus }).hotovo, true);
  const dalsi = prubeh(znovu, { typ: 'zvolit', rezim: 'kroky' });
  assert.equal(dalsi.krok, 0);
  assert.equal(prubeh(dalsi, tuk), dalsi);
});

test('klidná hra nemá čidlo, hodiny, síť ani úložiště a původní Socha uklízí odběry a časovače', () => {
  const zdroj = (soubor: string) => readFileSync(join(__dirname, '../src/games', soubor), 'utf8');
  assert.doesNotMatch(zdroj('PoKrocich.tsx') + zdroj('kroky.ts'),
    /expo-sensors|Accelerometer|setInterval|setTimeout|onLongPress|onPressIn|PanResponder|\.\.\/(net|store)\//);
  const socha = zdroj('Socha.tsx');
  assert.match(socha, /s\?\.remove\(\)/);
  assert.match(socha, /stav\.remove\(\)/);
  assert.match(socha, /clearTimeout\(konec\)/);
  assert.match(socha, /clearInterval\(t\)/);
});
