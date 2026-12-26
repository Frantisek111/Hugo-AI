/** Obě cesty rodiče používají stejné dočasné Centrum. Hodiny řídí test. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { setTimeout: pockat } = require('node:timers/promises');
require('./nativni.ts');
const { smazatTelefon } = require('../src/net/soukromi.ts');

// Centrum má vlastní závislosti a vlastní konfiguraci TypeScriptu.
const centrum = createRequire(require.resolve('../../package.json'));
const { testovaciFaze2 } = centrum('./src/server/events/testovaci-jadro.ts');
const { vytvoritDomov } = centrum('./src/server/domov/index.ts');
const { vytvoritRodice } = centrum('./src/server/rodic/index.ts');
const { KnihaNavstev } = centrum('./src/server/vysetreni/kniha.ts');
const adresa = 'https://rodice.test';

async function overit(podminka, popis) {
  for (let i = 0; i < 600; i++) {
    if (podminka()) return;
    await pockat(10);
  }
  assert.fail(popis);
}

function sestava(t) {
  const { dir, hodiny, jadro } = testovaciFaze2();
  jadro.upravZarizeni('hugo-01', { CHILD_NAME: '', CHILD_AGE: '' });
  const zaklad = { dataDir: dir, now: () => hodiny.ted, verejnaUrl: () => adresa };
  const kniha = new KnihaNavstev(path.join(dir, 'navstevy.jsonl'), zaklad.now);
  const rodice = vytvoritRodice({
    ...zaklad, kniha, upozorneni: () => [], spojeni: () => undefined, posliConfig: () => true,
  });
  const zapujcky = vytvoritDomov({
    ...zaklad, cost: 4, getDevice: jadro.getDevice, spojeni: () => ({ pripojeno: true, stav: 'klid', v_rozhovoru: false }),
    hlasy: () => [], oddeleni: () => ['Odběry'], vydany: (id) => !!kniha.aktivni(id), zmena: jadro.notifyChange,
    nalehave: () => {}, vycistit: async () => true, najit: async () => ({ ok: true }),
  });
  t.after(async () => {
    await smazatTelefon();
    rodice.zastavit();
    zapujcky.sluzba.zastavit();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { hodiny, kniha, rodice, zapujcky };
}

module.exports = { centrum, adresa, overit, sestava };
