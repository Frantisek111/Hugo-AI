import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hlasoveTexty, idKroku } from '../src/audio/texty';
import { poradiVysetreni, postupy } from '../src/content/procedures';
import { cs } from '../src/i18n/cs';

test('každé přání dítěte má vlastní českou větu i v podkladech pro nahrávky', () => {
  const vety = hlasoveTexty();
  const lide = cs.hry.doprovod;
  assert.equal(new Set(lide.map((k) => k.id)).size, lide.length);
  for (const id of ['maminka', 'tatinek', 'babicka', 'sam', 'jiny']) assert.ok(lide.some((k) => k.id === id));
  for (const { id, veta } of lide) {
    assert.equal(vety[`hra.kdo.${id}`], veta);
    assert.doesNotMatch(veta, /bude s tebou|budu s tebou|zvládneš to sám/i);
  }
});

test('při čtení vjemů Hugo popisuje možnosti a hra s gelem se odehrává na Hugovi', () => {
  const vety = hlasoveTexty();
  for (const v of poradiVysetreni) {
    for (const k of postupy[v].kroky) {
      const veta = vety[idKroku(v, k.id, 'vjem')];
      assert.match(veta, /Můžeš vidět: .+Můžeš slyšet: .+Můžeš cítit: .+/);
    }
  }
  assert.match(cs.hry.gelTukej, /Hugovo/);
  assert.match(cs.hry.rubJezdi, /Hugově/);
});
