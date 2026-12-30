import { expect, it } from 'vitest';
import { RevizeVyreseni, type Upozorneni } from '../../shared/udalosti.js';
import { revizeVyreseni, sReviziVyreseni } from './revize.js';

const u: Upozorneni = {
  id: 'a', cas: '2026-03-02T10:00:00Z', zarizeni: 'bruno', nazev_zarizeni: 'Bruno', umisteni: 'Pokoj 1',
  oddeleni: 'Odběry', stav: 'nove', uroven: 'info', volat: false, popis: 'Popis', citace: 'Citace',
  zdroj: 'medvidek', eskalovano: false, ponechat: false,
};

it('přidá revizi jen na kopii a nepřebírá dodanou hodnotu ani pořadí klíčů', () => {
  const proPohled = sReviziVyreseni(u);
  expect(u).not.toHaveProperty('revize_vyreseni');
  expect(proPohled.revize_vyreseni).toMatch(/^[a-f0-9]{64}$/);
  const stejna = Object.fromEntries(Object.entries(u).reverse()) as Upozorneni;
  expect(sReviziVyreseni({ ...stejna, revize_vyreseni: 'stará' })).toEqual(proPohled);
  expect(revizeVyreseni({ ...u, ikona: 'deka', ponechat: true })).toBe(proPohled.revize_vyreseni);
  for (const revize of ['A'.repeat(64), 'x'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 'a'.repeat(64) + '\n']) {
    expect(RevizeVyreseni.safeParse(revize).success).toBe(false);
  }
});

it('změní revizi při předání, změně obsahu, stavu, naléhavosti nebo odpovědi', () => {
  const pred = revizeVyreseni(u);
  const jine: Partial<Upozorneni> = {
    id: 'b', cas: '2026-03-02T10:01:00Z', zarizeni: 'fanda', nazev_zarizeni: 'Fanda', umisteni: 'Pokoj 2', oddeleni: 'Jiné',
    domov: true, predchozi: true, neurcene: true, stav: 'jde', uroven: 'nalehave', volat: true, prosba: true,
    vzkaz: 'Prosí o deku', kratce: 'Chce deku', popis: 'Jiný', citace: 'Jiná', duvod: 'Jiný', replika_id: 'r', zdroj: 'oba',
    opakovani: 2, potlaceno: true, eskalovano: true, eskalovano_cas: u.cas, prevzal: 'Petr', prevzato_cas: u.cas,
    jde_kdo: 'Jana', jde_cas: u.cas, vyreseno_kdo: 'Eva', vyreseno_cas: u.cas, poznamka: 'Vyřízeno',
  };
  for (const [pole, hodnota] of Object.entries(jine)) {
    expect(revizeVyreseni({ ...u, [pole]: hodnota }), pole).not.toBe(pred);
  }
});
