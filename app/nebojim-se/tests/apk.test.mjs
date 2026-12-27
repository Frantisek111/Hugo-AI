import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { bezPodpisu, hledaniBalickuWindows, overOkno, pripravExpo, vydani, zpravaChyby } from '../scripts/apk.mjs';
import ochrana from '../plugins/withSecureWindow.cjs';

const projekt = resolve(import.meta.dirname, '..');
const plugin = './plugins/withSecureWindow.cjs';
const cestaAktivity = 'android/app/src/main/java/cz/hugoai/hugo/nebojimse/MainActivity.kt';
const podminka = [
  '    if (!BuildConfig.DEBUG) {',
  '      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)',
  '    }',
].join('\n');
const aktivita = [
  'package cz.hugoai.hugo.nebojimse',
  'class MainActivity : ReactActivity() {',
  '  override fun onCreate(savedInstanceState: Bundle?) {',
  podminka,
  '    SplashScreenManager.registerOnActivity(this)',
  '    super.onCreate(null)',
  '  }',
  '}',
].join('\n');

const sablona = [
  'android {', 'defaultConfig {', 'applicationId "cz.hugoai.hugo.nebojimse"', 'versionCode 3', 'versionName "1.2.0"', '}',
  'signingConfigs {', 'debug {}', '}', 'buildTypes {', 'debug {', 'signingConfig signingConfigs.debug', '}',
  'release {', '// Výchozí šablona Expo', 'signingConfig signingConfigs.debug', '}', '}', '}',
].join('\n');

const cert = Buffer.from('Zkušební veřejné údaje');
const otisk = createHash('sha256').update(cert).digest('hex');
const vydat = ['--vydat', '1.2.0', '3'];
const tajne = 'jen-zkusebni-hodnota';
function zapis(cesta, obsah = 'náhrada') {
  mkdirSync(dirname(cesta), { recursive: true });
  writeFileSync(cesta, obsah);
  return cesta;
}

// Veškeré soubory včetně archivu i nástrojů jsou textové náhrady. Žádný podproces se nespustí.
function priprav(t) {
  const zaklad = mkdtempSync(join(tmpdir(), 'hugo-test-'));
  t.after(() => rmSync(zaklad, { recursive: true, force: true }));
  const koren = join(zaklad, 'repo', 'app', 'nebojim-se');
  const archiv = zapis(join(koren, 'release', 'HUGO-Nebojim-se-1.1.apk'), 'původní');
  const config = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
  zapis(join(koren, 'app.json'), config);
  zapis(join(koren, plugin), readFileSync(join(projekt, plugin)));
  zapis(join(koren, 'plugins/soukrome.txt'));
  for (const cesta of ['package.json', 'package-lock.json', 'index.ts', 'App.tsx', 'tsconfig.json', 'src/a', 'assets/b',
    'node_modules/expo/bin/cli', 'node_modules/expo/template.tgz', '.env', 'keystore/keystore.properties', 'android/soukrome', 'assets/.env.local']) {
    zapis(join(koren, cesta));
  }
  const env = {
    HUGO_NEB_KEYSTORE: zapis(join(zaklad, 'sprava', 'puvodni.p12')),
    HUGO_NEB_STORE_PASS_FILE: zapis(join(zaklad, 'sprava', 'heslo'), tajne),
    HUGO_NEB_CERT_SHA256: otisk.toUpperCase().match(/../g).join(':'),
    HUGO_NEB_OUTPUT: join(zaklad, 'vystup'),
    JAVA_HOME: join(zaklad, 'java'), ANDROID_HOME: join(zaklad, 'sdk'), EXPO_PUBLIC_TEST: tajne,
  };
  mkdirSync(env.HUGO_NEB_OUTPUT);
  const cil = join(env.HUGO_NEB_OUTPUT, 'HUGO-Nebojim-se-1.2.0-3.apk');
  const exe = process.platform === 'win32' ? '.exe' : '';
  const sdk = join(env.ANDROID_HOME, 'build-tools', '36.0.0');
  for (const nazev of ['java', 'keytool']) zapis(join(env.JAVA_HOME, 'bin', nazev + exe));
  for (const nazev of ['aapt2', 'zipalign']) zapis(join(sdk, nazev + exe));
  zapis(join(sdk, 'lib', 'apksigner.jar'));
  const volani = [];
  const stav = { sablona, cert, otisk, aktivita,
    manifest: '<application android:allowBackup="false" android:usesCleartextTraffic="false"><activity android:name=".MainActivity" /></application>' };
  function spustit(program, args, nastaveni) {
    volani.push({ program, args, nastaveni });
    const { cwd } = nastaveni;
    let vystup = '';
    if (args.includes('verify')) {
      const hash = args.at(-1) === archiv ? otisk : stav.otisk;
      vystup = 'Signer #1 certificate DN: CN=Test\nSigner #1 certificate SHA-256 digest: ' + hash + '\n';
    } else if (args[0] === 'dump') {
      const puvodni = args.at(-1) === archiv;
      vystup = "package: name='cz.hugoai.hugo.nebojimse' " + (puvodni
        ? "versionCode='2' versionName='1.1.0'" : "versionCode='3' versionName='1.2.0'" + (stav.doplnek ?? ''));
    } else if (args[0] === '-exportcert') {
      if (stav.chyba) return { status: 1, stderr: tajne };
      vystup = stav.cert;
    } else if (args.includes('prebuild')) {
      stav.docasny = cwd;
      for (const cesta of ['.env', 'android', 'keystore', 'release', 'assets/.env.local', 'plugins/soukrome.txt']) assert.ok(!existsSync(join(cwd, cesta)));
      const { expo } = JSON.parse(readFileSync(join(cwd, 'app.json'), 'utf8'));
      assert.equal(expo.version, '1.2.0');
      assert.equal(expo.android.versionCode, 3);
      assert.ok(expo.plugins.includes(plugin));
      assert.deepEqual(readFileSync(join(cwd, plugin)), readFileSync(join(projekt, plugin)));
      if (stav.chybaExpo) {
        zapis(join(cwd, 'android/app/src/main/AndroidManifest.xml'), stav.manifest);
        for (const krok of stav.kroky ?? []) zapis(join(nastaveni.env.TEMP, 'hugo-' + krok), tajne);
        return stav.chybaExpo;
      }
      if (stav.aktivita !== null) zapis(join(cwd, cestaAktivity), stav.aktivita);
      zapis(join(cwd, 'android/app/build.gradle'), stav.sablona);
      zapis(join(cwd, 'android/app/src/main/AndroidManifest.xml'), stav.manifest);
    } else if (args.includes(':app:assembleRelease')) {
      assert.deepEqual(args.slice(0, 2), ['-jar', join(cwd, 'gradle/wrapper/gradle-wrapper.jar')]);
      assert.ok(args.includes('--offline'));
      assert.ok(args.includes('-Pandroid.builder.sdkDownload=false'));
      assert.match(readFileSync(join(cwd, 'app/build.gradle'), 'utf8'), /release \{[^}]*signingConfig = null/);
      zapis(join(cwd, 'app/build/outputs/apk/release', stav.soubor ?? 'app-release-unsigned.apk'));
    } else if (args.includes('sign')) {
      zapis(args[args.indexOf('--out') + 1], 'výsledek');
      if (stav.soubeh) zapis(cil, 'jiný výsledek');
    } else assert.equal(args[0], '-c');
    return { status: 0, stdout: Buffer.from(vystup) };
  }
  const proved = (args = vydat) => vydani(args, { koren, env, spustit });
  return { proved, koren, env, volani, archiv, cil, stav, config };
}

test('místní Expo vytvoří chráněnou aktivitu ještě před úvodní obrazovkou bez instalace, Gradle a podpisu', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'hugo-okno-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const cesta of ['app.json', 'package.json', 'package-lock.json', 'assets', 'index.ts', 'App.tsx', plugin]) {
    cpSync(join(projekt, cesta), join(cwd, cesta), { recursive: true });
  }
  // Použijeme jen místní závislosti a přibalenou šablonu. Expo zapisuje pouze do zkušebního projektu.
  symlinkSync(join(projekt, 'node_modules'), join(cwd, 'node_modules'), 'junction');
  try {
    pripravExpo(cwd);
  } catch (chyba) {
    assert.fail(zpravaChyby(chyba));
  }
  assert.ok(existsSync(join(cwd, cestaAktivity)), 'Expo nevytvořilo aktivitu pro očekávaný balíček.');
  assert.ok(existsSync(join(cwd, 'android/app/src/main/AndroidManifest.xml')), 'Expo nevytvořilo manifest.');
  const kod = readFileSync(join(cwd, cestaAktivity), 'utf8').replaceAll('\r\n', '\n');
  assert.ok(kod.includes('  override fun onCreate(savedInstanceState: Bundle?) {\n' + podminka + '\n'));
  assert.equal(kod.match(/FLAG_SECURE/g)?.length, 1);
  assert.ok(kod.indexOf(podminka) < kod.indexOf('SplashScreenManager.registerOnActivity(this)'));
  assert.ok(kod.indexOf(podminka) < kod.indexOf('super.onCreate(null)'));
  assert.ok(ochrana.zabezpecit(kod, 'kt') === kod, 'Opakování doplňku změnilo chráněnou aktivitu.');
  overOkno(kod);
  const manifest = readFileSync(join(cwd, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.equal(manifest.match(/<activity\s/g)?.length, 1);
  assert.ok(manifest.includes('android:name=".MainActivity"'));
  assert.ok(manifest.includes('android:allowBackup="false"'));
  assert.ok(manifest.includes('android:usesCleartextTraffic="false"'));
  assert.ok(!/DETECT_SCREEN_CAPTURE|DETECT_SCREEN_RECORDING|android:debuggable="true"/.test(manifest));
});

test('ve Windows se jen hledání zdrojů debug a release převede na vzory od kořene projektu', () => {
  const cwd = 'D:\\Příprava [test]\\hugo-okno';
  const kroky = [];
  const hledat = hledaniBalickuWindows(cwd, (...args) => args, (krok) => kroky.push(krok));
  for (const typ of ['debug', 'release']) {
    const vzor = `android/app/src/${typ}/java/**/*.@(java|kt)`;
    const cesta = cwd + '\\' + vzor.replaceAll('/', '\\');
    assert.deepEqual(hledat(cesta), [vzor, { cwd, absolute: true, followSymbolicLinks: false }]);
    assert.deepEqual(hledat(cesta, { dot: true }), [cesta, { dot: true }]);
    assert.deepEqual(hledat(vzor), [vzor]);
    const jinde = cesta.replace('hugo-okno', 'jiny-projekt');
    assert.deepEqual(hledat(jinde), [jinde]);
  }
  const hlavni = 'android/app/src/main/java/**/MainApplication.@(java|kt)';
  const volby = { cwd, absolute: true };
  assert.deepEqual(hledat(hlavni, volby), [hlavni, volby]);
  assert.deepEqual(kroky, ['varianty', 'varianty', 'hlavni']);
});

test('příprava spouští pouze místní Expo s časovým limitem a odděleným profilem', (t) => {
  const { proved, volani, env } = priprav(t);
  Object.assign(env, { Path: tajne, USERPROFILE: tajne, NODE_OPTIONS: tajne, NODE_PATH: tajne });
  proved();
  const spusteni = volani.filter(({ args }) => args.includes('prebuild'));
  assert.equal(spusteni.length, 1);
  const [{ program, args, nastaveni }] = spusteni;
  assert.ok(program === process.execPath);
  const indexCli = process.platform === 'win32' ? 2 : 1;
  if (process.platform === 'win32') {
    assert.ok(args[1] === '--import=' + new URL('../scripts/apk.mjs#expo-windows', import.meta.url).href);
  }
  assert.ok(args[indexCli] === join(nastaveni.cwd, 'node_modules/expo/bin/cli'));
  assert.deepEqual([args[0], ...args.slice(indexCli + 1)], [
    '--no-global-search-paths', 'prebuild', '-p', 'android', '--no-install', '--template', './node_modules/expo/template.tgz',
  ]);
  assert.equal(nastaveni.timeout, 120_000);
  assert.equal(nastaveni.killSignal, 'SIGKILL');
  assert.deepEqual(nastaveni.stdio, ['ignore', 'ignore', 'ignore']);
  assert.equal(nastaveni.shell, false);
  const ciste = nastaveni.env;
  assert.ok(!JSON.stringify(ciste).includes(tajne));
  assert.ok(ciste.HOME === ciste.USERPROFILE && ciste.PATH === ciste.HOME && !existsSync(ciste.HOME));
  for (const klic of ['CI', 'EXPO_OFFLINE', 'EXPO_NO_DOTENV', 'EXPO_NO_TELEMETRY', 'EXPO_IMAGE_UTILS_NO_SHARP']) {
    assert.equal(ciste[klic], '1');
  }
  assert.equal(ciste.npm_config_offline, 'true');
});

test('chybějící místní šablona zastaví přípravu bez náhradního stažení', (t) => {
  const { proved, koren, volani } = priprav(t);
  rmSync(join(koren, 'node_modules/expo/template.tgz'));
  assert.throws(() => proved(), /Chybí místní šablona Expo/);
  assert.ok(!volani.some(({ args }) => args.includes('prebuild') || args.includes(':app:assembleRelease') || args.includes('sign')));
});

test('po chybě Expo se pokus neopakuje a hlášení obsahuje jen bezpečnou fázi a důvod', (t) => {
  const { proved, stav, volani, cil } = priprav(t);
  for (const [vysledek, duvod] of [
    [{ status: null, error: { code: 'ETIMEDOUT', message: tajne } }, /120 s \(ETIMEDOUT\)/],
    [{ status: 7 }, /kódem 7/],
    [{ status: null, error: { code: 'EPERM' } }, /EPERM/],
    [{ status: null, signal: tajne, error: { code: tajne } }, /nedokončil/],
  ]) {
    volani.length = 0;
    stav.chybaExpo = { ...vysledek, stdout: tajne, stderr: tajne };
    assert.throws(() => proved(), (chyba) => {
      const text = zpravaChyby(chyba);
      return duvod.test(text) && text.includes('Manifest už vznikl') && !text.includes(tajne)
        && !text.includes(stav.docasny) && !text.includes(process.execPath) && !text.includes('--template');
    });
    assert.equal(volani.filter(({ args }) => args.includes('prebuild')).length, 1);
    assert.ok(!volani.some(({ args }) => args.includes(':app:assembleRelease') || args.includes('sign')));
    assert.ok(!existsSync(stav.docasny) && !existsSync(cil));
  }
});

test('při zastavení Expo se hlásí poslední známý krok bez obsahu značek a cest', (t) => {
  const { proved, stav, volani } = priprav(t);
  stav.chybaExpo = { status: null, error: { code: 'ETIMEDOUT', message: tajne } };
  stav.kroky = ['moduly', 'doplnky', 'varianty', 'hlavni', 'neocekavana'];
  assert.throws(() => proved(), (chyba) => {
    const text = zpravaChyby(chyba);
    return text.includes('ETIMEDOUT') && text.includes('hlavní třídu') && !text.includes('neocekavana')
      && !text.includes(tajne) && !text.includes(stav.docasny);
  });
  const [expo] = volani.filter(({ args }) => args.includes('prebuild'));
  assert.ok(!existsSync(expo.nastaveni.env.TEMP));
});

test('ochrana se přidá jednou, zachová konce řádků a odmítne neznámou šablonu', () => {
  for (const oddelovac of ['\n', '\r\n']) {
    const vzor = aktivita.replaceAll('\n', oddelovac);
    const bez = aktivita.replace(podminka + '\n', '').replaceAll('\n', oddelovac);
    const prvni = ochrana.zabezpecit(bez, 'kt');
    assert.equal(prvni, vzor);
    assert.equal(ochrana.zabezpecit(prvni, 'kt'), prvni);
    overOkno(prvni);
  }
  assert.throws(() => ochrana.zabezpecit(aktivita, 'java'), /MainActivity/);
  for (const jiny of ['', aktivita.replace('Bundle?', 'Bundle'), aktivita.replace('super.onCreate(null)', ''),
    aktivita.replace('!BuildConfig.DEBUG', 'BuildConfig.DEBUG'), aktivita + '\n' + aktivita]) {
    assert.throws(() => ochrana.zabezpecit(jiny, 'kt'), /MainActivity/);
    assert.throws(() => overOkno(jiny), /MainActivity/);
  }
});

test('chybějící doplněk zastaví ověření dřív, než se volá první nástroj', (t) => {
  const { proved, koren, config, volani } = priprav(t);
  const soubor = join(koren, 'app.json');
  const bez = JSON.parse(config);
  bez.expo.plugins = bez.expo.plugins.filter((p) => p !== plugin);
  zapis(soubor, JSON.stringify(bez));
  assert.throws(() => proved(), /ochrany okna/);
  bez.expo.plugins.push(plugin, plugin);
  zapis(soubor, JSON.stringify(bez));
  assert.throws(() => proved(), /ochrany okna/);
  zapis(soubor, config);
  rmSync(join(koren, plugin));
  assert.throws(() => proved(), /withSecureWindow/);
  assert.equal(volani.length, 0);
});

test('chybějící, pozdní nebo neúčinná ochrana ve výstupu Expo zastaví vydání před Gradle', (t) => {
  const { proved, stav, volani, cil } = priprav(t);
  const bez = aktivita.replace(podminka + '\n', '');
  for (const obsah of [null, bez, bez + '\n' + podminka, aktivita.replace('!BuildConfig.DEBUG', 'BuildConfig.DEBUG'),
    aktivita.replace('window.addFlags', '// window.addFlags'), aktivita.replace('window.addFlags', 'window.clearFlags'),
    aktivita.replace('super.onCreate(null)', 'super.onCreate(savedInstanceState)'), aktivita.replace(podminka, '/*' + podminka + '*/'),
    aktivita.replace(podminka, podminka + '\n' + podminka), bez.replace('super.onCreate(null)', 'super.onCreate(null)\n' + podminka)]) {
    stav.aktivita = obsah;
    assert.throws(() => proved(), /MainActivity/);
    assert.ok(!existsSync(stav.docasny));
  }
  stav.aktivita = aktivita;
  stav.manifest = stav.manifest.replace('.MainActivity', '.NovaActivity');
  assert.throws(() => proved(), /MainActivity/);
  assert.ok(!volani.some(({ args }) => args.includes(':app:assembleRelease') || args.includes('sign')));
  assert.ok(!existsSync(cil));
});

test('bez výslovného souhlasu, původního klíče, hesla, otisku nebo nové verze se nic nespustí', (t) => {
  const { proved, env, volani, koren } = priprav(t);
  for (const args of [[], ['--vydat'], ['--vydat', '../1.2.0', '3'], ['--vydat', '1.2.0', '2']]) {
    assert.throws(() => proved(args), /Zadejte/);
  }
  for (const klic of ['HUGO_NEB_KEYSTORE', 'HUGO_NEB_STORE_PASS_FILE', 'HUGO_NEB_CERT_SHA256', 'HUGO_NEB_OUTPUT']) {
    const puvodni = env[klic];
    delete env[klic];
    assert.throws(() => proved(), /Chybí|Zadejte|Zvolte/);
    env[klic] = puvodni;
  }
  env.HUGO_NEB_ALIAS = 'androiddebugkey';
  assert.throws(() => proved(), /alias/);
  delete env.HUGO_NEB_ALIAS;
  env.HUGO_NEB_OUTPUT = resolve(koren, '../..');
  assert.throws(() => proved(), /mimo repozitář/);
  rmSync(env.HUGO_NEB_KEYSTORE);
  assert.throws(() => proved(), /zálohy/);
  assert.ok(!existsSync(env.HUGO_NEB_KEYSTORE));
  assert.equal(volani.length, 0);
});

test('zálohy, nešifrovaný provoz a změna balíčku v konfiguraci zastaví vydání', (t) => {
  const { proved, volani, config, koren } = priprav(t);
  for (const klic of ['allowBackup', 'usesCleartextTraffic', 'package']) {
    zapis(join(koren, 'app.json'), config.replace('"' + klic + '"', '"zmena"'));
    assert.throws(() => proved(), /app\.json/);
  }
  assert.equal(volani.length, 0);
});

test('samotné ověření porovná certifikát archivu, správce a klíče bez sestavení', (t) => {
  const { proved, stav, volani, env, cil } = priprav(t);
  assert.match(proved(['--overit', '1.2.0', '3']), /souhlasí/);
  assert.equal(volani.length, 3);
  assert.ok(volani.at(-1).args.includes('-storepass:file'));
  stav.cert = Buffer.from('jiný');
  assert.throws(() => proved(), /neodpovídá/);
  env.HUGO_NEB_CERT_SHA256 = '0'.repeat(64);
  assert.throws(() => proved(), /původní podpis/);
  assert.ok(!stav.docasny && !existsSync(cil));
});

test('změněná šablona, nebezpečný manifest i podepsaný výstup Gradle se odmítnou před podpisem', (t) => {
  const { proved, stav, volani, cil } = priprav(t);
  const expo = sablona.replace('"cz.hugoai.hugo.nebojimse"', "'cz.hugoai.hugo.nebojimse'");
  assert.match(bezPodpisu(expo, '1.2.0', '3'), /signingConfig = null/);
  assert.throws(() => bezPodpisu(expo + '\nversionCode 4', '1.2.0', '3'), /šablona/);
  assert.throws(() => bezPodpisu(sablona + '\nsigningConfig signingConfigs.debug', '1.2.0', '3'), /šablona/);
  stav.sablona = sablona.replace('release {', 'release {\ndebuggable true');
  assert.throws(() => proved(), /šablona/);
  assert.ok(!existsSync(stav.docasny));
  stav.sablona = sablona;
  const manifest = stav.manifest;
  stav.manifest = manifest.replace('false', 'true');
  assert.throws(() => proved(), /manifestu/);
  stav.manifest = manifest;
  stav.soubor = 'app-release.apk';
  assert.throws(() => proved(), /podepsaný/);
  delete stav.soubor;
  stav.doplnek = '\napplication-debuggable';
  assert.throws(() => proved(), /ladění/);
  assert.ok(!volani.some(({ args }) => args.includes('sign')) && !existsSync(cil));
});

test('při neplatném podpisu ani při kolizi před vydáním nebo během něj se již uložené soubory nemění', (t) => {
  const { proved, stav, cil, archiv } = priprav(t);
  stav.otisk = '1'.repeat(64);
  assert.throws(() => proved(), /původní podpis/);
  assert.ok(!existsSync(cil));
  stav.otisk = otisk;
  stav.soubeh = true;
  assert.throws(() => proved(), { code: 'EEXIST' });
  assert.throws(() => proved(), /už existuje/);
  assert.equal(readFileSync(cil, 'utf8'), 'jiný výsledek');
  assert.equal(readFileSync(archiv, 'utf8'), 'původní');
});

test('hesla ani výpis nástroje se neobjeví v hlášení, argumentech nebo prostředí', (t) => {
  const { proved, stav, volani, env, cil, koren, config } = priprav(t);
  stav.chyba = true;
  assert.throws(() => proved(), (chyba) => zpravaChyby(chyba).startsWith('Nelze ověřit') && !zpravaChyby(chyba).includes(tajne));
  assert.ok(!zpravaChyby(new Error(tajne)).includes(tajne));
  stav.chyba = false;
  assert.match(proved(), /1\.2\.0-3\.apk/);
  assert.ok(!JSON.stringify(volani).includes(tajne));
  for (const { nastaveni, args } of volani) {
    assert.equal(nastaveni.shell, false);
    assert.equal(nastaveni.stdio[2], 'ignore');
    assert.ok(!('HUGO_NEB_KEYSTORE' in nastaveni.env));
    if (args.includes('sign')) assert.ok(args.includes('file:' + env.HUGO_NEB_STORE_PASS_FILE));
  }
  assert.ok(!existsSync(stav.docasny));
  assert.equal(readFileSync(cil, 'utf8'), 'výsledek');
  assert.equal(readFileSync(join(koren, 'app.json'), 'utf8'), config);
});
