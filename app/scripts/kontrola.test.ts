import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sestavitVydani } from '../src/server/provoz/vydani.js';

const app = fileURLToPath(new URL('../', import.meta.url));
const vzor = fs.readFileSync(path.join(app, 'data/nastaveni.example.yaml'), 'utf8');
const soukrome = 'NEVYPISOVAT';

function priprav(t: TestContext, prvni = false) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(tmpdir()), soukrome + '-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cesta = (jmeno: string) => path.join(dir, jmeno);
  const vloz = (jmeno: string, obsah: string) => {
    fs.mkdirSync(path.dirname(cesta(jmeno)), { recursive: true });
    fs.writeFileSync(cesta(jmeno), obsah);
  };
  for (const jmeno of ['node_modules', 'src']) fs.symlinkSync(fs.realpathSync(path.join(app, jmeno)), cesta(jmeno), 'junction');
  vloz('package.json', '{"type":"module"}');
  vloz('scripts/kontrola.ts', fs.readFileSync(path.join(app, 'scripts/kontrola.ts'), 'utf8'));
  const vystupy = ['index.html', 'mobile-v2/web/index.html', 'assets/web.js', 'assets/web.css', 'assets/pozdeji.js'];
  for (const soubor of [...vystupy, 'favicon.svg', 'hugo-logo.svg', 'hugo-logo-dark.svg']) {
    vloz('dist/' + soubor, 'test');
  }
  const vydani = sestavitVydani(cesta('dist'), vystupy);
  vloz('dist/vydani.json', JSON.stringify(vydani));
  vloz('relay/cesty.json', '{}');
  vloz('firmware-ref/config.h.reference', '// vzor');
  vloz('data/nastaveni.example.yaml', vzor);
  vloz('data/zarizeni.example.yaml', 'zarizeni: []');
  if (!prvni) {
    vloz('.env', '');
    vloz('data/nastaveni.yaml', vzor);
    for (const jmeno of ['uzivatele.json', 'zarizeni.yaml', 'historie.log', 'navstevy.jsonl']) vloz('data/' + jmeno, soukrome);
  }
  // Než naběhne kontrola, zablokujeme síť, zápis i čtení záznamů, a to i při povolených službách.
  vloz('hlidac.mjs', `
    import fs from 'node:fs';
    import net from 'node:net';
    import { syncBuiltinESMExports } from 'node:module';
    const zakaz = () => process.exit(90);
    net.Server.prototype.listen = net.Socket.prototype.connect = globalThis.fetch = zakaz;
    fs.writeFileSync = fs.appendFileSync = fs.renameSync = fs.mkdirSync = fs.unlinkSync = zakaz;
    for (const metoda of ['readFileSync', 'openSync']) {
      const cist = fs[metoda];
      fs[metoda] = (jmeno, ...args) => {
        if (/(uzivatele.json|zarizeni.yaml|historie.log|navstevy.jsonl)$/.test(String(jmeno))) zakaz();
        return cist(jmeno, ...args);
      };
    }
    syncBuiltinESMExports();
  `);
  function spust(kod: number, env: Record<string, string> = {}) {
    const vysledek = spawnSync(process.execPath, ['--import', 'tsx', '--import', './hlidac.mjs', 'scripts/kontrola.ts'], {
      cwd: dir, encoding: 'utf8', timeout: 15_000,
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(path|systemroot|windir|temp|tmp|tmpdir|home|userprofile)$/i.test(k))),
        TZ: 'Europe/Prague', TSX_DISABLE_CACHE: '1', ...env,
      },
    });
    const vystup = vysledek.stdout + vysledek.stderr;
    assert.ok(!vystup.includes(soukrome), 'Výstup obsahuje soukromou hodnotu nebo cestu.');
    assert.equal(vysledek.status, kod, vystup);
    return vystup;
  }
  return { cesta, vloz, spust, vydani };
}

test('první instalace načte vzory bez založení dat a účtů', (t) => {
  const { spust, cesta } = priprav(t, true);
  const vystup = spust(0, { HUGO_DATA_DIR: 'nove' });
  assert.match(vystup, /první instalaci vytvořte správce/);
  assert.match(vystup, /8787.*3001/);
  assert.match(vystup, /Volitelná připojení jsou vypnutá/);
  assert.ok(!fs.existsSync(cesta('nove')));
  assert.ok(!fs.existsSync(cesta('.env')));
});

test('ověří pásmo služby i mimo aktuální roční období bez požadavku na konkrétní název', (t) => {
  const { spust } = priprav(t);
  const upozorneni = /POZOR.*časové pásmo služby.*Praze/;
  assert.doesNotMatch(spust(0, { TZ: 'Europe/Prague' }), upozorneni);
  assert.doesNotMatch(spust(0, { TZ: 'Europe/Paris' }), upozorneni);
  for (const TZ of ['Etc/UTC', 'Africa/Lagos', 'Africa/Johannesburg']) {
    const zpravy = spust(0, { TZ });
    assert.match(zpravy, upozorneni);
    assert.ok(!zpravy.includes(TZ));
  }
});

test('výslovné povolení firmwaru ohlásí riziko, jinou volbu odmítne bez výpisu hodnoty', (t) => {
  const { spust } = priprav(t);
  assert.match(spust(0, { HUGO_OTA: '1' }), /POZOR.*HUGO_OTA.*nešifrovaný/);
  assert.match(spust(1, { HUGO_OTA: soukrome }), /CHYBA.*HUGO_OTA/);
});

test('běžný provoz s nastavením služby má správnou přednost voleb', (t) => {
  const { spust, vloz } = priprav(t);
  vloz('sluzba.env', 'HUGO_API_PORT=3001\nHUGO_BEAR_LAN=0\nANTHROPIC_API_KEY=' + soukrome);
  const text = spust(0, { HUGO_ENV_FILE: 'sluzba.env', HUGO_API_PORT: '9292', HUGO_BEAR_LAN: '1' });
  assert.match(text, /9292.*3001/);
  assert.doesNotMatch(text, /POZOR|CHYBA|externí AI|brána v síti/);
});

test('při ztrátě souboru účtů u dřívějších záznamů nedoporučí vytvořit správce', (t) => {
  const { spust, cesta } = priprav(t);
  fs.unlinkSync(cesta('data/uzivatele.json'));
  const text = spust(1);
  assert.match(text, /Nezakládejte nového správce/);
  assert.doesNotMatch(text, /první instalaci/);
});

test('obě chybějící rozhraní a shodné porty ohlásí najednou', (t) => {
  const { spust, cesta } = priprav(t);
  fs.rmSync(cesta('dist'), { recursive: true });
  fs.unlinkSync(cesta('firmware-ref/config.h.reference'));
  const vystup = spust(1, { HUGO_API_PORT: '3001' });
  assert.match(vystup, /CHYBA.*počítač nebo telefon.*npm run build/);
  assert.match(vystup, /firmware-ref/);
  assert.match(vystup, /shodují/);
});

test('odmítne i kompletní web pro jinou verzi serveru a po obnově přijme oba vstupy', (t) => {
  const { spust, vloz, vydani } = priprav(t);
  assert.equal(vydani.verze, 3);
  for (const verze of [1, 2, 4]) {
    vloz('dist/vydani.json', JSON.stringify({ ...vydani, verze }));
    assert.match(spust(1), /CHYBA.*neodpovídá verzi serveru.*npm run build/);
  }
  vloz('dist/vydani.json', JSON.stringify(vydani));
  spust(0);
});

test('odhalí stejně dlouhou změnu odložené stránky a po obnově přijme celé vydání', (t) => {
  const { spust, vloz, cesta } = priprav(t, true);
  const soubor = 'dist/assets/pozdeji.js';
  vloz(soubor, 'jine');
  assert.match(spust(1), /CHYBA.*npm run build/);
  assert.equal(fs.readFileSync(cesta(soubor), 'utf8'), 'jine');
  vloz(soubor, 'test');
  spust(0);
  assert.ok(!fs.existsSync(cesta('data/zarizeni.yaml')));
});

test('nesáhne přes neplatný soupis do účtů a neprozradí obsah ani soukromou cestu', (t) => {
  const { spust, vloz, vydani } = priprav(t);
  vydani.soubory[0].cesta = '../data/uzivatele.json';
  vloz('dist/vydani.json', JSON.stringify(vydani));
  assert.match(spust(1), /CHYBA.*npm run build/);
  vloz('dist/vydani.json', '{' + soukrome);
  assert.match(spust(1), /CHYBA.*npm run build/);
});

test('služba SQL nevyhrazuje port 47811, ale Centrum a brána jej nesmějí sdílet', (t) => {
  const { spust, vloz } = priprav(t);
  const iris = { IRIS_ENABLED: '1', IRIS_FHIR_URL: 'https://test.example/r4', IRIS_ODDELENI: 'Ultrazvuk', IRIS_USER: soukrome, IRIS_PASS: soukrome };
  const centrum = { ...iris, HUGO_API_PORT: '47811' };
  const over = (env: Record<string, string>) => {
    const text = spust(0, env);
    assert.match(text, /Povolená připojení.*IRIS \(pouze čtení\)/);
    assert.doesNotMatch(text, /POZOR|CHYBA/);
  };
  over(centrum);
  assert.match(spust(1, { ...iris, IRIS_ODDELENI: soukrome }), /CHYBA.*IRIS_ODDELENI/);
  assert.match(spust(1, { ...iris, IRIS_FHIR_URL: '' }), /CHYBA.*IRIS_FHIR_URL/);
  over({ ...iris, IRIS_SQL_PORT: '47811' });
  vloz('data/nastaveni.yaml', vzor.replace('port: 3001', 'port: 47811'));
  over(iris);
  assert.match(spust(1, centrum), /CHYBA.*Porty Centra a brány se shodují/);
});

test('odmítne smíšení dat, .env a dist i přes odkaz na nadřazený adresář', (t) => {
  const { spust, cesta } = priprav(t);
  fs.symlinkSync(cesta('dist'), cesta('odkaz'), 'junction');
  assert.match(spust(1, { HUGO_DATA_DIR: 'odkaz/nove' }), /HUGO_DATA_DIR/);
  assert.match(spust(1, { HUGO_ENV_FILE: 'dist/' + soukrome }), /HUGO_ENV_FILE/);
  assert.match(spust(1, { HUGO_DATA_DIR: '.' }), /HUGO_DATA_DIR/);
});

test('vadný soubor a ztracené nastavení u účtů neprohlásí za první instalaci', (t) => {
  const { spust, vloz, cesta } = priprav(t);
  vloz('data/nastaveni.yaml', 'oddeleni: [' + soukrome);
  assert.match(spust(1), /nastaveni.yaml/);
  vloz('data/nastaveni.yaml', vzor.replace('port: 3001', 'port: 80') + '\n' + soukrome + ': !' + soukrome + ' text');
  assert.match(spust(1), /1024/);
  fs.unlinkSync(cesta('data/nastaveni.yaml'));
  assert.match(spust(1), /ze zálohy/);
  fs.mkdirSync(cesta('data/nastaveni.yaml'));
  assert.match(spust(2), /nelze dokončit/);
});

test('telefon bez HTTPS, ukázka, neúplné ntfy a místní brána jsou varování', (t) => {
  const { spust } = priprav(t);
  const text = spust(0, {
    HUGO_MOBIL: '1', HUGO_MOBIL_ORIGIN: 'http://' + soukrome, HUGO_DEMO: '1',
    HUGO_BEAR_LAN: '1', HUGO_LOCAL_ONLY: '1', HUGO_NTFY: '1', NTFY_TOPIC: soukrome,
  });
  for (const klic of ['HUGO_MOBIL_ORIGIN', 'HUGO_DEMO', 'HUGO_LOCAL_ONLY', 'NTFY_TOPIC']) assert.match(text, new RegExp('POZOR.*' + klic));
});

test('změna provozního režimu po dotenv i vypnuté ověření TLS zastaví předání', (t) => {
  const { spust, vloz } = priprav(t);
  vloz('.env', 'NODE_ENV=' + soukrome);
  assert.match(spust(1, { DOTENV_CONFIG_OVERRIDE: 'true' }), /NODE_ENV/);
  assert.match(spust(1, { NODE_TLS_REJECT_UNAUTHORIZED: '0' }), /NODE_TLS_REJECT_UNAUTHORIZED/);
  vloz('.env', 'HUGO_ENV_FILE=dist/' + soukrome);
  assert.match(spust(1), /HUGO_ENV_FILE/);
});

test('neplatný port, neúplný tunel a nechráněné IRIS zastaví předání', (t) => {
  const { spust } = priprav(t);
  const text = spust(1, {
    HUGO_API_PORT: soukrome, RELAY_TOKEN: soukrome, RODIC_URL: 'https://a:' + soukrome + '@rodice.example',
    IRIS_ENABLED: 'ano', IRIS_FHIR_URL: 'http://' + soukrome,
  });
  for (const klic of ['HUGO_API_PORT', 'RELAY_TOKEN', 'IRIS_FHIR_URL']) assert.match(text, new RegExp('CHYBA.*' + klic));
});

test('povolená připojení shrne bez volání služeb, adres, jmen a klíčů', (t) => {
  const { spust, vloz } = priprav(t);
  vloz('data/nastaveni.yaml', vzor.replace('ntfy_zapnuto: false', 'ntfy_zapnuto: true').replace('Ultrazvuk', soukrome));
  const text = spust(0, {
    HUGO_AI_ALLOWED: '1', ELEVENLABS_API_KEY: soukrome, HUGO_BEAR_LAN: '1', HUGO_NTFY: '1', NTFY_TOPIC: soukrome,
    HUGO_MOBIL: '1', HUGO_MOBIL_ORIGIN: 'https://telefon.example:8443',
    RODIC_URL: 'https://rodice.example', RELAY_URL: 'wss://rodice.example/tunel', RELAY_TOKEN: soukrome.repeat(4),
    IRIS_ENABLED: '1', IRIS_FHIR_URL: 'https://test.example/r4', IRIS_ODDELENI: soukrome, IRIS_USER: soukrome, IRIS_PASS: soukrome,
  });
  assert.match(text, /brána v síti.*telefony přes HTTPS.*tunel pro rodiče.*IRIS.*externí AI.*ntfy/);
  assert.doesNotMatch(text, /\.example|IRIS_ODDELENI/);
});
