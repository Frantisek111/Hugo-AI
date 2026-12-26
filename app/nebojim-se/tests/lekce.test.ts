import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hlasoveTexty } from '../src/audio/texty';
import { sprity } from '../src/components/sprites';
import {
  lekarskyPokyn, obecneTipy, planOtazky, poradiVysetreni, postupy, predNavstevou,
} from '../src/content/procedures';

// Pořadí kroků a jejich ID používají uložený postup, nálepky a soubory s hlasem.
const hry = {
  odber: ['priprava:kdoSedi', 'gumicka:pest', 'dezinfekce:kapky', 'vpich:balonek', 'hotovo:naplast'],
  ekg: ['priprava:kdoSedi', 'nalepky:nalepkyEkg', 'lezet:socha', 'hotovo:sundatNalepky'],
  uzv: ['priprava:kdoSedi', 'gel:gel', 'vysetreni:ultrazvuk', 'hotovo:utritGel'],
};

test('uložené lekce dál vedou ke stejným hrám a položkám plánu', () => {
  assert.deepEqual(poradiVysetreni, Object.keys(hry));
  assert.deepEqual(Object.keys(postupy).sort(), Object.keys(hry).sort());
  for (const v of poradiVysetreni) {
    assert.equal(postupy[v].id, v);
    assert.deepEqual(postupy[v].kroky.map(k => k.id + ':' + k.dite.hra), hry[v]);
  }
  assert.deepEqual(planOtazky.divat.moznosti.map(m => m.id), ['divat', 'jinam']);
  assert.deepEqual(planOtazky.pomoc.moznosti.map(m => m.id), ['dychat', 'pocitat', 'pohadka', 'medvidek']);
  assert.deepEqual(planOtazky.ruka.moznosti.map(m => m.id), ['bez', 'jiny', 'maminka', 'tatinek', 'babicka', 'dedecek']);
  // Zaškrtnutí se ukládá podle pozice.
  const polozky = [/hračka/, /pití/i, /oblečení/, /pojišťovny/, /čekání/, /rozhovor/];
  assert.equal(predNavstevou.length, polozky.length);
  polozky.forEach((vzor, i) => assert.match(predNavstevou[i], vzor));
});

test('každá otázka má dvě různé možnosti s obrázky a jedinou správnou odpověď', () => {
  for (const v of poradiVysetreni) {
    for (const k of postupy[v].kroky) {
      const { text, odpovedi } = k.otazka;
      assert.match(text, /.+\?$/);
      assert.equal(odpovedi.length, 2, text);
      assert.equal(new Set(odpovedi.map(o => o.text.trim().toLowerCase())).size, 2, text);
      assert.equal(odpovedi.filter(o => o.spravne).length, 1, text);
      for (const o of odpovedi) {
        assert.ok(o.text.trim() && sprity[o.ikona]?.length, text);
      }
    }
  }
});

test('české podklady pro hlas používají původní klíče a aktuální text všech kroků', () => {
  const vety = hlasoveTexty();
  assert.equal(vety['plan.ruka'], planOtazky.ruka.text);
  for (const v of poradiVysetreni) {
    const p = postupy[v];
    assert.equal(vety['volba.' + v], p.nazev + '. ' + p.popisDite);
    for (const { id, dite, otazka } of p.kroky) {
      const klic = v + '.' + id + '.';
      assert.equal(vety[klic + 'co'], dite.co);
      assert.equal(vety[klic + 'hra'], dite.hraUvod);
      assert.equal(vety[klic + 'otazka'], otazka.text);
      for (const vjem of [dite.vidis, dite.slysis, dite.citis]) {
        assert.ok(vjem.trim() && vety[klic + 'vjem'].includes(vjem), klic);
      }
    }
  }
});

test('ultrazvuk neurčuje místo vyšetření dítěte a bříško ve hře patří Hugovi', () => {
  const { popisDite, popisRodic, kroky } = postupy.uzv;
  assert.doesNotMatch([popisDite, popisRodic].join(' '), /bři|bří/i);
  for (const { dite, otazka } of kroky) {
    const { co, vidis, slysis, citis, hra, hraUvod } = dite;
    assert.doesNotMatch([co, vidis, slysis, citis].join(' '), /bři|bří|studený gel|gel je studený/i);
    if (hra !== 'kdoSedi') assert.match(hraUvod, /ve hře.*Hugov/i);
    if (/bříš/i.test(otazka.text)) assert.match(otazka.text, /ve hře.*Hugov/i);
  }
});

test('lekce neslibují bezbolestnost, čas ani doprovod a dávají přednost pokynům pracoviště', () => {
  const obsah = JSON.stringify([postupy, planOtazky, obecneTipy]);
  assert.doesNotMatch(obsah, /nebolí|nebude (to )?bolet|jako komár|chvilku|minut|bude s tebou|kdo tě bude držet/i);
  for (const v of poradiVysetreni) {
    for (const krok of postupy[v].kroky) assert.equal(krok.rodic.jakDlouho, 'podle průběhu');
  }
  assert.match(predNavstevou[1], /podle pokynů/);
  assert.match(lekarskyPokyn, /pokyny pracoviště mají přednost/i);
});
