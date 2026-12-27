import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hodinaNaOddeleni, terminNavstevy } from '../src/screens/rodic/termin';

test('termín i zprávy přes půlnoc používají kalendář oddělení v Česku', () => {
  assert.equal(terminNavstevy('2026-12-31T23:00:00.000Z'), '1. 1. 2027 v 00:00');
  assert.equal(hodinaNaOddeleni(Date.UTC(2026, 11, 31, 23)), '00:00');
  assert.equal(terminNavstevy('2026-07-04T22:05:00Z'), '5. 7. 2026 v 00:05');
  assert.equal(terminNavstevy('2026-07-04T23:05+01:00'), '5. 7. 2026 v 00:05');
  assert.equal(terminNavstevy('2026-01-01T00:05:00+02:00'), '31. 12. 2025 v 23:05');
  assert.equal(terminNavstevy('2028-02-29T00:00:00+0100'), '29. 2. 2028 v 00:00');
  assert.equal(hodinaNaOddeleni(Date.UTC(2026, 6, 4, 22, 5)), '00:05');
});

test('na jaře se po 01:59 objeví 03:00', () => {
  assert.equal(terminNavstevy('2026-03-29T00:59:59.999Z'), '29. 3. 2026 v 01:59');
  assert.equal(terminNavstevy('2026-03-29T01:00:00Z'), '29. 3. 2026 v 03:00');
  assert.equal(hodinaNaOddeleni(Date.UTC(2026, 2, 29, 1)), '03:00');
});

test('opakovanou podzimní hodinu rozliší podle skutečného okamžiku', () => {
  const prvni = '25. 10. 2026 v 02:30 (letní čas)';
  const druhy = '25. 10. 2026 v 02:30 (zimní čas)';
  assert.equal(terminNavstevy('2026-10-25T00:30:00.000Z'), prvni);
  assert.equal(terminNavstevy('2026-10-25T02:30:00+02:00'), prvni);
  assert.equal(terminNavstevy('2026-10-24T20:30:00-04:00'), prvni);
  assert.equal(terminNavstevy('2026-10-25T01:30:00.000Z'), druhy);
  assert.equal(terminNavstevy('2026-10-25T02:30:00+01:00'), druhy);
  assert.equal(terminNavstevy('2026-10-25T02:00:00Z'), '25. 10. 2026 v 03:00');
  assert.equal(terminNavstevy('2026-10-24T00:30:00Z'), '24. 10. 2026 v 02:30');
});

test('starší čas bez data zůstává samostatný, chyby se neposunou na jiný termín', () => {
  for (const cas of ['9:05', '00:00', '23:59']) assert.equal(terminNavstevy(cas), cas);
  assert.equal(terminNavstevy(), null);
  for (const cas of [
    '', '9:5', '12:60', '24:00', '99:99', '9:05Z', '2026-10-25', '2026-10-25T02:30:00',
    '2026-03-29T02:15', '2026-02-29T09:05Z', '2026-04-31T23:30-01:00', '2026-00-01T09:05Z',
    '2026-12-00T09:05Z', '2026-12-31T24:00Z', '2026-01-01T09:60Z', '2026-01-01T09:05:60Z',
    '2026-12-31T09:05+24:00', '2026-01-01T09:05+01:60', '2026-01-01T09:05Z text',
  ]) assert.equal(terminNavstevy(cas), null, cas);
});

test('při nedostupnosti pražského pásma se nepoužijí hodiny telefonu', (t) => {
  assert.equal(hodinaNaOddeleni(NaN), 'Čas v nemocnici nelze zobrazit');
  t.mock.method(Intl.DateTimeFormat.prototype, 'formatToParts', () => { throw new RangeError(); });
  assert.equal(hodinaNaOddeleni(Date.UTC(2026, 9, 25, 1, 30)), 'Čas v nemocnici nelze zobrazit');
  assert.equal(terminNavstevy('2026-10-25T01:30:00Z'), 'Čas v nemocnici nelze zobrazit');
  assert.equal(terminNavstevy('9:05'), '9:05');
});
