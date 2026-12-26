// Z app/ spusťte node --test mobile-v2/tests/release.mjs. Všechny výstupy vznikají
// v dočasné složce. Capacitor, Gradle i aapt2 nahrazuje funkce prikaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sestavit } from '../../mobile/scripts/build.mjs';

const cist = (soubor) => readFileSync(soubor, 'utf8');
const ulozit = (soubor, obsah) => {
  mkdirSync(dirname(soubor), { recursive: true });
  writeFileSync(soubor, obsah);
};
const puvodni = 'Původní soubor musí zůstat beze změny.';
const apk = 'app-release-unsigned.apk';
const paket = 'cz.hugo.centrum';

for (const [edice, kod, verze] of [['mobile', 6, '1.3'], ['mobile-v2', 7, '2.2']]) {
  const zdroj = fileURLToPath(new URL('../../' + edice + '/', import.meta.url));

  function pripravit(t) {
    const dir = mkdtempSync(join(tmpdir(), 'hugo vydani '));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const android = join(dir, 'android');
    const app = join(android, 'app');
    const projekt = join(app, 'build.gradle');
    const nasazeni = join(app, 'hugo-deployment.gradle');
    const retezce = join(app, 'src/main/res/values/strings.xml');
    const debug = join(app, 'build/outputs/apk/debug/app-debug.apk');
    const stary = join(dir, 'release/drivejsi.apk');
    const sdk = join(dir, 'sdk');
    const jdk = join(dir, 'jdk');
    const env = {
      HUGO_MOBIL_ORIGIN: 'https://Centrum.Nemocnice.test:8443/',
      HUGO_ANDROID_LAST_VERSION_CODE: '5',
      ANDROID_HOME: sdk,
      JAVA_HOME: jdk,
    };
    ulozit(join(jdk, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), '');
    ulozit(join(sdk, 'platforms/android-36/android.jar'), '');
    const aapt = join(sdk, 'build-tools/36.0.0', process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');
    ulozit(aapt, '');
    for (const slozka of ['native', 'www']) cpSync(join(zdroj, slozka), join(dir, slozka), { recursive: true });
    copyFileSync(join(zdroj, 'capacitor.config.json'), join(dir, 'capacitor.config.json'));
    mkdirSync(join(app, 'src/main/assets/public'), { recursive: true });
    ulozit(retezce, '<resources><string name="app_name">Test</string><string name="title_activity_main">Test</string></resources>');
    ulozit(projekt, 'android {\r\n  defaultConfig {\r\n    applicationId "cz.hugo.centrum"\r\n    versionCode 1\r\n    versionName "1.0"\r\n  }\r\n}\r\n');
    ulozit(join(android, 'variables.gradle'), 'minSdkVersion = 24');
    ulozit(join(android, 'gradle/wrapper/gradle-wrapper.properties'), 'distributionUrl=https://services.gradle.org/distributions/gradle-8.14-all.zip');
    ulozit(stary, puvodni);
    ulozit(join(app, 'build/outputs/apk/release', apk), puvodni);
    const volani = [];
    let vystup;
    function spustit(args, podminky = {}, porucha = '') {
      function prikaz(program, argumenty, cwd, vystupNaStdout) {
        volani.push(argumenty);
        if (program === process.execPath) {
          assert.deepEqual(argumenty.slice(1), ['sync', 'android']);
          assert.equal(cwd, dir);
          return;
        }
        assert.equal(cwd, android);
        if (program === aapt) {
          assert.equal(vystupNaStdout, true);
          assert.deepEqual(argumenty, ['dump', 'badging', join(vystup, apk)]);
          const nazev = porucha === 'manifest' ? paket + '.test' : paket;
          return "package: name='" + nazev + "' versionCode='" + kod + "' versionName='" + verze + "'\n"
            + (porucha === 'ladeni' ? 'application-debuggable\n' : '');
        }
        assert.ok(argumenty.includes('hugo.init.gradle'));
        if (argumenty.at(-1) === 'assembleDebug') {
          ulozit(debug, 'Ladicí soubor');
          return;
        }
        assert.equal(argumenty.at(-1), ':app:assembleRelease');
        assert.ok(argumenty.includes('--offline'));
        assert.ok(argumenty.includes('-Pandroid.builder.sdkDownload=false'));
        if (porucha === 'selhani') throw new Error('Zkouška selhání Gradle.');
        const relativni = cist(nasazeni).match(/layout\.projectDirectory\.dir\('\.\.\/(hugo-release-[a-zA-Z0-9]+)'\)/);
        assert.ok(relativni);
        vystup = join(android, relativni[1], 'outputs/apk/release');
        if (porucha === 'chybi') return;
        if (porucha === 'souběh') ulozit(nasazeni, cist(nasazeni).replace('centrum.nemocnice.test', 'jine.test'));
        ulozit(join(vystup, apk), porucha === 'prazdny' ? '' : 'Náhrada APK');
        if (porucha === 'dalsi') ulozit(join(vystup, 'dalsi/app-release.apk'), 'Jiný soubor');
        if (porucha === 'podepsany') {
          rmSync(join(vystup, apk));
          ulozit(join(vystup, 'app-release.apk'), 'Jiný soubor');
        }
        const cast = { outputFile: apk, versionCode: kod, versionName: verze };
        const data = { applicationId: paket, variantName: 'release', elements: [cast] };
        if (porucha === 'cizi') data.applicationId += '.test';
        if (porucha === 'varianta') data.variantName = 'debug';
        if (porucha === 'kod') cast.versionCode--;
        if (porucha === 'nazev') cast.versionName = '0.1';
        if (porucha === 'cesta') cast.outputFile = '../' + apk;
        if (porucha === 'deleny') data.elements.push(cast);
        if (porucha !== 'bez-metadat') ulozit(join(vystup, 'output-metadata.json'), porucha === 'json' ? '{' : JSON.stringify(data));
      }
      return sestavit(dir, edice, args, { ...env, ...podminky }, prikaz);
    }
    return { spustit, volani, nasazeni, retezce, projekt, android, debug, stary, aapt };
  }

  test(edice + ' • chyby konfigurace nebo režimu zastaví vydání před synchronizací', (t) => {
    const f = pripravit(t);
    for (const argument of ['--local-test', '--debug', '--build', '--release', '--local-test=false', '--test']) {
      assert.throws(() => f.spustit(['--release', argument]), /přepínač|Vydání/);
    }
    for (const hodnota of [undefined, '', 'http://10.1.1.1', 'https://localhost', 'https://a.test/p', 'https://a.test?x', 'https://a.test,https://b.test']) {
      assert.throws(() => f.spustit(['--release'], { HUGO_MOBIL_ORIGIN: hodnota }), /HUGO_MOBIL_ORIGIN/);
    }
    for (const posledni of ['', '5a', '5.1', '-1', String(kod), '999']) {
      assert.throws(() => f.spustit(['--release'], { HUGO_ANDROID_LAST_VERSION_CODE: posledni }), /VERSION_CODE/);
    }
    for (const volba of ['HUGO_LOCAL_TEST', 'npm_config_local_test', 'npm_config_debug']) {
      assert.throws(() => f.spustit(['--release'], { [volba]: '1' }), /Vydání/);
    }
    assert.throws(() => f.spustit(['--release'], { JAVA_HOME: '' }), /JAVA_HOME/);
    assert.throws(() => f.spustit(['--release'], { ANDROID_HOME: '' }), /ANDROID_HOME/);
    rmSync(f.aapt);
    assert.throws(() => f.spustit(['--release']), /aapt2/);
    assert.equal(f.volani.length, 0);
  });

  test(edice + ' • test, vydání a ladění ve stejném projektu mají oddělené nastavení a výstupy', (t) => {
    const f = pripravit(t);
    const lokalni = f.spustit(['--build', '--local-test'], { HUGO_MOBIL_ORIGIN: undefined });
    assert.equal(lokalni.test, true);
    assert.match(cist(f.nasazeni), /applicationIdSuffix '\.test'/);
    assert.match(cist(f.nasazeni), /hugoCleartext = 'true'/);
    assert.match(cist(f.nasazeni), /variant.enable = false/);
    assert.match(cist(f.retezce), /\(test\)/);
    const prvni = f.spustit(['--release']);
    assert.equal(prvni.balicek, paket);
    assert.equal(prvni.verze.kod, kod);
    assert.equal(prvni.verze.nazev, verze);
    assert.equal(prvni.adresa, 'https://centrum.nemocnice.test:8443');
    assert.equal(prvni.sha256, createHash('sha256').update('Náhrada APK').digest('hex'));
    assert.equal(basename(prvni.apk), apk);
    assert.match(cist(f.nasazeni), /https:\/\/centrum\.nemocnice\.test:8443/);
    assert.match(cist(f.nasazeni), /signingConfig = null/);
    assert.match(cist(f.nasazeni), /debuggable = false/);
    assert.doesNotMatch(cist(f.nasazeni), /'true'|\.test'|variant.enable = false/);
    assert.doesNotMatch(cist(f.retezce), /\(test\)|\(ladění\)/);
    assert.ok(cist(f.projekt).includes('versionCode ' + kod));
    assert.ok(cist(f.projekt).includes('versionName "' + verze + '"'));
    const dalsi = f.spustit(['--release']);
    assert.notEqual(prvni.apk, dalsi.apk);
    assert.equal(cist(f.projekt).match(/hugo-deployment\.gradle/g).length, 1);
    const ladeni = f.spustit(['--build']);
    assert.equal(ladeni.apk, f.debug);
    assert.equal(ladeni.test, false);
    assert.match(cist(f.retezce), /\(ladění\)/);
    assert.match(cist(f.nasazeni), /variant.enable = false/);
    assert.doesNotMatch(cist(f.nasazeni), /hugo-release-|applicationIdSuffix/);
    assert.equal(cist(f.stary), puvodni);
    assert.equal(cist(join(f.android, 'app/build/outputs/apk/release', apk)), puvodni);
    assert.equal(cist(prvni.apk), 'Náhrada APK');
  });

  test(edice + ' • stará APK ani nejednoznačný výstup se k podpisu nikdy nepředají', (t) => {
    const f = pripravit(t);
    const ok = f.spustit(['--release']);
    for (const chyba of ['chybi', 'souběh', 'dalsi', 'prazdny', 'podepsany', 'bez-metadat', 'deleny', 'json',
      'cizi', 'varianta', 'kod', 'nazev', 'cesta', 'manifest', 'ladeni', 'selhani']) {
      assert.throws(() => f.spustit(['--release'], {}, chyba), /Nic nepředávejte|selhání Gradle/, chyba);
    }
    assert.equal(cist(ok.apk), 'Náhrada APK');
    assert.equal(cist(f.stary), puvodni);
  });

  test(edice + ' • odlišná šablona, cizí balíček nebo vlastní podpis zastaví sestavení', (t) => {
    const f = pripravit(t);
    const puvodniGradle = cist(f.projekt);
    for (const zmena of [puvodniGradle.replace(paket, 'cz.jiny'), puvodniGradle.replace('versionName', 'other'),
      puvodniGradle + '\nversionCode 4', puvodniGradle + '\nsigningConfig signingConfigs.debug']) {
      ulozit(f.projekt, zmena);
      assert.throws(() => f.spustit(['--release']), /ID balíčku|versionName|versionCode|podpis/);
    }
    assert.ok(f.volani.every((args) => args[1] === 'sync'));
    rmSync(f.android, { recursive: true });
    assert.throws(() => f.spustit(['--release']), /android:sync/);
  });

  test(edice + ' • český postup odlišuje kontroly nemocnice od testovací APK', () => {
    const skripty = JSON.parse(cist(join(zdroj, 'package.json'))).scripts;
    assert.equal(skripty['apk:release'], 'node scripts/android.mjs --release');
    assert.equal(skripty.apk, 'node scripts/android.mjs --build');
    assert.ok(cist(join(zdroj, 'scripts/android.mjs')).includes("main(import.meta.url, '" + edice + "')"));
    const postup = cist(join(zdroj, 'README.md'));
    for (const text of ['HUGO_MOBIL_ORIGIN', 'HUGO_ANDROID_LAST_VERSION_CODE', 'npm run apk:release', 'app-release-unsigned.apk',
      'cz.hugo.centrum', 'SHA-256', '--local-test', 'nepodepsan', 'podpis', 'telefon']) {
      assert.ok(postup.includes(text), text);
    }
  });
}
