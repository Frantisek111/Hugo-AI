import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { disk, klic } from './nativni';
import { hlasoveTexty } from '../src/audio/texty';
import { planOtazky, textPlanu } from '../src/content/procedures';
import { dataPripravy, nacist, smazatVse, ulozitPlan, ziskat, zmenit } from '../src/store/store';

beforeEach(smazatVse);

const prani = {
  bez: 'Nechce se držet za ruku',
  jiny: 'držet za ruku někoho jiného',
  maminka: 'držet za ruku maminku',
  tatinek: 'držet za ruku tatínka',
  babicka: 'držet za ruku babičku',
  dedecek: 'držet za ruku dědečka',
};

test('všechny volby včetně odmítnutí přežijí načtení návrhu i hotového plánu', async () => {
  for (const [ruka, veta] of Object.entries(prani)) {
    const plan = { divat: 'jinam' as const, pomoc: ['dychat'], ruka };
    const navrh = { ...plan, krok: 'ruka' };
    disk.set(klic, JSON.stringify({ rozdelanyPlan: navrh, vysetreni: 'ekg' }));
    await nacist();
    assert.deepEqual(ziskat().rozdelanyPlan, navrh);
    assert.equal(ziskat().plan, null);
    assert.equal(ulozitPlan(plan), true);
    await nacist();
    assert.deepEqual(ziskat().plan, plan);
    assert.equal(ziskat().rozdelanyPlan, null);
    assert.equal(ziskat().fronta, null);
    assert.ok(textPlanu(plan).endsWith(veta));
  }
});

test('přání zůstává srozumitelné pro všechny kombinace a vejde se do zprávy pro tým', () => {
  const pomoc = planOtazky.pomoc.moznosti.map(m => m.id);
  const kombinace = pomoc.flatMap(a => [[a], ...pomoc.filter(b => b !== a).map(b => [a, b])]);
  for (const { id: divat } of planOtazky.divat.moznosti) {
    for (const volby of kombinace) {
      for (const { id: ruka } of planOtazky.ruka.moznosti) {
        const plan = { divat, pomoc: volby, ruka };
        const proTym = textPlanu(plan);
        assert.match(proTym, /^chce /);
        assert.ok(proTym.length < 200 && proTym.endsWith(prani[ruka]), proTym);
        assert.doesNotMatch(proTym, /bude|drží ruku|undefined/);
        assert.match(textPlanu(plan, true), /^Chci /);
      }
    }
  }
  assert.match(hlasoveTexty()['plan.ruka'], /můžeš říct i ne/i);
});

test('změna uloženého přání na bez držení nahradí předchozí volbu až po potvrzení', async () => {
  const prvni = { divat: 'divat' as const, pomoc: ['pohadka', 'dychat'], ruka: 'tatinek' };
  const druhy = { ...prvni, ruka: 'bez' };
  zmenit(() => ({
    vysetreni: 'odber', navsteva: { jmeno: '', vysetreni: 'odber' }, sdileni: true, vazba: 'test',
  }));
  ulozitPlan(prvni);
  zmenit(() => ({ rozdelanyPlan: { ...druhy, krok: 'shrnuti' } }));
  await nacist();
  assert.equal(ziskat().rozdelanyPlan?.ruka, 'bez');
  assert.equal(ziskat().fronta?.plan, textPlanu(prvni));
  assert.equal(dataPripravy(ziskat())?.plan, textPlanu(prvni));
  assert.equal(ulozitPlan(druhy), false);
  await nacist();
  const veta = 'chce se dívat, poslouchat pohádku a dýchat s Hugem. Nechce se držet za ruku';
  assert.equal(ziskat().fronta?.plan, veta);
  assert.equal(dataPripravy(ziskat())?.plan, veta);
  assert.equal(textPlanu(druhy, true), 'Chci se dívat, poslouchat pohádku a dýchat s Hugem. Nechci se držet za ruku');
  assert.equal(ziskat().hvezdy, 1);
});

test('cizí text se neodešle ani nevybere doprovod za dítě', async () => {
  const plan = { divat: 'jinam' as const, pomoc: ['dychat'], ruka: 'volný text' };
  disk.set(klic, JSON.stringify({ plan, rozdelanyPlan: { ...plan, krok: 'shrnuti' } }));
  await nacist();
  assert.equal(ziskat().plan, null);
  assert.equal(ziskat().rozdelanyPlan?.krok, 'ruka');
  assert.equal(ziskat().rozdelanyPlan?.ruka, undefined);
  assert.doesNotMatch(textPlanu(plan), /volný text/);
});
