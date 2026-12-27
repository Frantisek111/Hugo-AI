/** Oddělené vydání pro správce nemocnice. Expo ani Gradle nedostanou přístupové údaje k podpisu. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import {
  constants, copyFileSync, cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';

const projekt = resolve(import.meta.dirname, '..');
const balicek = 'cz.hugoai.hugo.nebojimse';
const ochranaOkna = './plugins/withSecureWindow.cjs';
const pripona = process.platform === 'win32' ? '.exe' : '';
const navod = 'Zadejte npm run apk -- --overit VERZE KÓD nebo npm run apk -- --vydat VERZE KÓD. Viz README.md.';
class ChybaVydani extends Error {}
function over(ok, zprava) {
  if (!ok) throw new ChybaVydani(zprava);
}

function soubor(cesta, chyba) {
  const stat = lstatSync(cesta, { throwIfNoEntry: false });
  over(stat?.isFile() && stat.size > 0, chyba);
  return cesta;
}

// Cesty se ověřují i po rozbalení odkazů na adresáře. Hodnoty hesel čtou jen nástroje JDK a SDK.
function mimoRepo(koren, cesta, chyba, slozka = false) {
  over(cesta && isAbsolute(cesta), chyba);
  const stat = lstatSync(cesta, { throwIfNoEntry: false });
  over(slozka ? stat?.isDirectory() : stat?.isFile() && stat.size > 0, chyba);
  const skutecna = realpathSync(cesta);
  const od = relative(realpathSync(resolve(koren, '../..')), skutecna);
  over(isAbsolute(od) || od === '..' || od.startsWith('..' + sep), chyba);
  return skutecna;
}

function konfigurace(koren, env, args) {
  const [akce, verze, cislo] = args;
  over(args.length === 3 && ['--overit', '--vydat'].includes(akce), navod);
  const config = JSON.parse(readFileSync(join(koren, 'app.json'), 'utf8'));
  const { expo } = config;
  const android = expo?.android;
  const seznam = Array.isArray(expo?.plugins) ? expo.plugins : [];
  const ochrany = seznam.filter((p) => (Array.isArray(p) ? p[0] : p) === ochranaOkna);
  over(ochrany.length === 1 && ochrany[0] === ochranaOkna, 'Zkontrolujte zapojení ochrany okna v app.json.');
  soubor(join(koren, ochranaOkna), 'Chybí ochrana okna v plugins/withSecureWindow.cjs.');
  const pluginy = seznam.filter((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
  over(android?.package === balicek && android.allowBackup === false
    && pluginy.length === 1 && pluginy[0][1]?.android?.usesCleartextTraffic === false,
  'Zkontrolujte identifikátor aplikace, vypnuté zálohy a zákaz nešifrovaného přenosu v app.json.');
  over(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(verze) && /^[1-9]\d{0,9}$/.test(cislo)
    && Number.isInteger(android.versionCode) && Number(cislo) > android.versionCode && Number(cislo) <= 2100000000,
  'Zadejte verzi se třemi čísly a vyšší celočíselný kód než v app.json.');
  expo.version = verze;
  // Expo při generování dává případné android.version přednost před expo.version.
  if ('version' in android) android.version = verze;
  android.versionCode = Number(cislo);

  const klic = mimoRepo(koren, env.HUGO_NEB_KEYSTORE, 'Chybí původní úložiště klíče mimo repozitář. Obnovte ho ze zálohy.');
  const heslo = mimoRepo(koren, env.HUGO_NEB_STORE_PASS_FILE, 'Chybí soubor s heslem k úložišti mimo repozitář.');
  const hesloKlice = env.HUGO_NEB_KEY_PASS_FILE
    ? mimoRepo(koren, env.HUGO_NEB_KEY_PASS_FILE, 'Chybí soubor s heslem ke klíči mimo repozitář.') : null;
  const alias = env.HUGO_NEB_ALIAS ?? 'max';
  over(/^[a-zA-Z0-9._-]{1,80}$/.test(alias) && !/debug/i.test(alias), 'Ověřte alias původního vydávacího klíče.');
  const otiskSpravce = env.HUGO_NEB_CERT_SHA256;
  over(/^(?:[0-9a-f]{64}|(?:[0-9a-f]{2}:){31}[0-9a-f]{2})$/i.test(otiskSpravce),
    'Zadejte ověřený otisk SHA-256 původního podpisového certifikátu.');
  const otisk = otiskSpravce.replaceAll(':', '').toLowerCase();
  const vystup = mimoRepo(koren, env.HUGO_NEB_OUTPUT, 'Zvolte existující výstupní složku mimo repozitář.', true);
  const cil = join(vystup, 'HUGO-Nebojim-se-' + verze + '-' + cislo + '.apk');
  over(!lstatSync(cil, { throwIfNoEntry: false }), 'APK této verze už existuje. Zkontrolujte číslo vydání.');
  const archiv = soubor(join(koren, 'release', 'HUGO-Nebojim-se-1.1.apk'), 'Chybí původní APK pro kontrolu podpisu.');
  over(env.JAVA_HOME && isAbsolute(env.JAVA_HOME) && env.ANDROID_HOME && isAbsolute(env.ANDROID_HOME),
    'Nastavte úplné cesty JAVA_HOME a ANDROID_HOME.');
  const sada = env.HUGO_NEB_BUILD_TOOLS ?? '36.0.0';
  over(/^\d+\.\d+\.\d+$/.test(sada), 'Zkontrolujte verzi Android Build Tools.');
  const sdk = join(env.ANDROID_HOME, 'build-tools', sada);
  const chybi = 'V sadě Android Build Tools chybí nástroje pro kontrolu APK.';
  const java = soubor(join(env.JAVA_HOME, 'bin', 'java' + pripona), 'V JDK chybí java.');
  const keytool = soubor(join(env.JAVA_HOME, 'bin', 'keytool' + pripona), 'V JDK chybí keytool.');
  const signer = soubor(join(sdk, 'lib', 'apksigner.jar'), chybi);
  const aapt = soubor(join(sdk, 'aapt2' + pripona), chybi);
  const zipalign = soubor(join(sdk, 'zipalign' + pripona), chybi);
  return { akce, config, verze, cislo, klic, heslo, hesloKlice, alias, otisk, cil, archiv, java, keytool, signer, aapt, zipalign };
}

/** Přijmeme jen známou šablonu Expo. Ladicí sestavení zůstává beze změny. */
export function bezPodpisu(gradle, verze, cislo) {
  const chyba = 'Neznámá šablona Gradle. Před vydáním ověřte nastavení verze a podpisu.';
  const radky = gradle.split(/\r?\n/);
  const kod = radky.map((text, i) => ({ text: text.trim(), i })).filter((r) => r.text && !r.text.startsWith('//'));
  const jednou = (radek) => kod.filter((r) => r.text === radek).length === 1;
  const odpovida = (nazev, ocekavana) => {
    const nalezy = kod.filter((r) => r.text.startsWith(nazev + ' '));
    if (nalezy.length !== 1) return false;
    const hodnota = nalezy[0].text.slice(nazev.length + 1);
    if (nazev === 'versionCode') return hodnota === ocekavana;
    return hodnota === '"' + ocekavana + '"' || hodnota === "'" + ocekavana + "'";
  };
  const zacatek = kod.findIndex((r) => r.text === 'buildTypes {');
  const podpis = 'signingConfig signingConfigs.debug';
  const vzor = ['buildTypes {', 'debug {', podpis, '}', 'release {', podpis];
  over(jednou('buildTypes {') && jednou('signingConfigs {') && jednou('release {')
    && odpovida('applicationId', balicek) && odpovida('versionName', verze) && odpovida('versionCode', cislo)
    && vzor.every((text, i) => kod[zacatek + i]?.text === text)
    && (gradle.match(/\bsigningConfig\b/g) ?? []).length === 2
    && !/keystore\.properties|android\.injected\.signing|\bdebuggable\s*(?:=\s*)?true\b/i.test(gradle), chyba);
  radky[kod[zacatek + vzor.length - 1].i] = '            signingConfig = null';
  return radky.join('\n');
}

export function prostredi(env) {
  const povolene = /^(PATH|PATHEXT|SystemRoot|ComSpec|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|TEMP|TMP|TMPDIR|JAVA_HOME|ANDROID_HOME|GRADLE_USER_HOME)$/i;
  return {
    ...Object.fromEntries(Object.entries(env).filter(([k]) => povolene.test(k))),
    NODE_ENV: 'production', CI: '1', EXPO_NO_TELEMETRY: '1', EXPO_NO_DOTENV: '1', EXPO_OFFLINE: '1',
  };
}

function prikazy(spustit, env) {
  const ciste = prostredi(env);
  return (program, args, cwd, chyba, cist = false) => {
    // Nezveřejňovat příkaz, výpis nástroje ani výjimku. Mohou obsahovat soukromé cesty.
    const vysledek = spustit(program, args, {
      cwd, env: ciste, shell: false, windowsHide: true, stdio: ['ignore', cist ? 'pipe' : 'ignore', 'ignore'],
    });
    over(!vysledek.error && vysledek.status === 0, chyba);
    return vysledek.stdout;
  };
}

function overPodpis(p, prikaz, cwd, apk) {
  const chyba = 'APK nemá ověřený původní podpis. Vydání bylo zastaveno.';
  const vystup = prikaz(p.java, ['-jar', p.signer, 'verify', '--print-certs', apk], cwd, chyba, true).toString();
  const otisky = [...vystup.matchAll(/^Signer #\d+ certificate SHA-256 digest:\s*([a-f0-9]{64})\s*$/gim)];
  over(otisky.length === 1 && otisky[0][1].toLowerCase() === p.otisk && !/Android Debug/i.test(vystup), chyba);
}

function overApk(p, prikaz, cwd, apk, archiv = false) {
  const chyba = 'Zkontrolujte balíček, číslo verze a vypnutí ladění v APK.';
  const popis = prikaz(p.aapt, ['dump', 'badging', apk], cwd, chyba, true).toString();
  const udaje = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(popis);
  over(udaje?.[1] === balicek && !/^application-debuggable\b/m.test(popis), chyba);
  if (archiv) over(Number(udaje[2]) < Number(p.cislo), 'Kód vydání musí být vyšší než u původního APK.');
  else over(udaje[2] === p.cislo && udaje[3] === p.verze, chyba);
}

/** Ověříme skutečný výstup Expo nezávisle na tom, zda se doplněk úspěšně načetl. */
export function overOkno(aktivita) {
  const kod = aktivita.split(/\r?\n/).map((radek) => radek.trim())
    .filter((r) => r && !r.startsWith('//') && !r.startsWith('import '));
  const zacatek = [
    'package ' + balicek,
    'class MainActivity : ReactActivity() {',
    'override fun onCreate(savedInstanceState: Bundle?) {',
    'if (!BuildConfig.DEBUG) {',
    'window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)',
    '}',
    'SplashScreenManager.registerOnActivity(this)',
    'super.onCreate(null)',
    '}',
  ];
  over(zacatek.every((r, i) => kod[i] === r)
    && (aktivita.match(/\bFLAG_SECURE\b/g) ?? []).length === 1
    && (aktivita.match(/\bfun\s+onCreate\s*\(/g) ?? []).length === 1
    && (aktivita.match(/\bsuper\.onCreate\s*\(/g) ?? []).length === 1,
  'Ochrana okna v MainActivity.kt chybí nebo se změnilo pořadí při spuštění. Zkontrolujte šablonu Expo.');
}

// Řetězec s tečkou zařadí Expo přímo mezi místní soubory i na disku s písmenem ve Windows.
const sablonaExpo = './node_modules/expo/template.tgz';
const limitExpo = 120_000;

// @expo/config-plugins 58.0.14 používá v android/Package.js pro debug a release
// path.join i pro vzor. Tinyglobby 0.2.17 bere zpětná lomítka jako uvození znaků.
// Stejně jako android/Paths.js hledáme od kořene projektu se vzorem s lomítky.
export function hledaniBalickuWindows(cwd, globSync, oznacit) {
  const vzory = new Map(['debug', 'release'].map((typ) => {
    const vzor = `android/app/src/${typ}/java/**/*.@(java|kt)`;
    return [win32.join(cwd, vzor), vzor];
  }));
  return (vzor, ...volby) => {
    const relativni = vzory.get(vzor);
    if (relativni && !volby.length) {
      oznacit('varianty');
      return globSync(relativni, { cwd, absolute: true, followSymbolicLinks: false });
    }
    if (vzor === 'android/app/src/main/java/**/MainApplication.@(java|kt)') oznacit('hlavni');
    return globSync(vzor, ...volby);
  };
}

// Pouze v procesu místního Expo. Na disku se žádná závislost neupravuje.
const doplnekWindows = '#expo-windows';
if (process.platform === 'win32' && import.meta.url.endsWith(doplnekWindows)) {
  const cwd = process.cwd();
  const mistni = createRequire(join(cwd, 'package.json'));
  const tinyglobby = mistni('./node_modules/tinyglobby');
  const oznacit = (krok) => {
    try { writeFileSync(join(tmpdir(), 'hugo-' + krok), '', { flag: 'wx' }); }
    catch { /* Nepovinná značka nesmí ovlivnit přípravu. */ }
  };
  // Pevné značky v dočasném profilu, bez ukládání jmen souborů či výstupu procesu.
  channel('tracing:module.require:start').subscribe((udalost) => {
    if (udalost?.id === 'expo-modules-autolinking/exports') oznacit('moduly');
    if (udalost?.id === '@expo/config' && typeof udalost.parentFilename === 'string'
      && udalost.parentFilename.endsWith('getPrebuildConfig.js')) oznacit('doplnky');
  });
  tinyglobby.globSync = hledaniBalickuWindows(cwd, tinyglobby.globSync, oznacit);
}

function fazeExpo(cwd, profil) {
  const hlavni = join(cwd, 'android/app/src/main');
  if (existsSync(join(hlavni, 'java', ...balicek.split('.'), 'MainActivity.kt'))) return 'Aktivita aplikace už vznikla.';
  if (!existsSync(join(hlavni, 'AndroidManifest.xml'))) return 'Manifest zatím chybí.';
  if (existsSync(join(profil, 'hugo-hlavni'))) return 'Expo začalo hledat hlavní třídu aplikace.';
  if (existsSync(join(profil, 'hugo-varianty'))) return 'Expo začalo hledat zdroje pro varianty Androidu.';
  if (existsSync(join(profil, 'hugo-doplnky'))) return 'Expo načetlo seznam modulů a připravuje doplňky.';
  if (existsSync(join(profil, 'hugo-moduly'))) return 'Expo začalo vyhledávat místní moduly.';
  // Expo po kopírování šablony nahrazuje výchozí název. Obsah souboru nikdy nevypisujeme.
  const nazev = join(hlavni, 'res/values/strings.xml');
  try {
    const stat = lstatSync(nazev, { throwIfNoEntry: false });
    if (stat?.isFile() && stat.size <= 16_384 && readFileSync(nazev, 'utf8').includes('HUGO')) {
      return 'Název aplikace už je v šabloně, ale aktivita aplikace ještě chybí.';
    }
  } catch { /* Nedokončený soubor nesmí zakrýt původní chybu. */ }
  return 'Manifest už vznikl, ale aktivita aplikace ještě chybí.';
}

function chybaExpo(cwd, profil, vysledek) {
  // Pouze předem známé mezníky. Chyba procesu může obsahovat příkaz, argumenty i místní cesty.
  const kod = vysledek.error?.code;
  const duvod = kod === 'ETIMEDOUT' ? `Příprava překročila limit ${limitExpo / 1000} s (ETIMEDOUT).`
    : ['ENOENT', 'EACCES', 'EPERM', 'EAGAIN', 'EINVAL', 'ENOMEM', 'ENOSPC'].includes(kod) ? `Chyba procesu (${kod}).`
    : Number.isInteger(vysledek.status) && vysledek.status > 0 && vysledek.status <= 255
      ? `Proces skončil s kódem ${vysledek.status}.` : 'Proces se nedokončil.';
  return new ChybaVydani(`Expo nepřipravilo projekt. ${duvod} ${fazeExpo(cwd, profil)} Zkontrolujte místní závislosti a šablonu Expo.`);
}

/** Test i vydání používají stejný místní příkaz. Dočasný profil nečte nastavení správce. */
export function pripravExpo(cwd, { env = process.env, spustit = spawnSync } = {}) {
  const cli = soubor(join(cwd, 'node_modules/expo/bin/cli'), 'Chybí místní nástroj Expo.');
  soubor(join(cwd, sablonaExpo), 'Chybí místní šablona Expo.');
  const profil = mkdtempSync(join(tmpdir(), 'hugo-expo-'));
  try {
    const system = Object.fromEntries(Object.entries(env).filter(([k]) => /^(SystemRoot|ComSpec|PATHEXT)$/i.test(k)));
    const nastaveni = {
      cwd, shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'],
      timeout: limitExpo, killSignal: 'SIGKILL',
      env: {
        ...prostredi(system),
        HOME: profil, USERPROFILE: profil, LOCALAPPDATA: profil, APPDATA: profil,
        TMPDIR: profil, TMP: profil, TEMP: profil, PATH: profil,
        // Expo jinak při hledání globálního sharp-cli spouští i správce balíčků.
        EXPO_IMAGE_UTILS_NO_SHARP: '1', npm_config_offline: 'true', npm_config_yes: 'false',
        npm_config_fetch_retries: '0', COREPACK_ENABLE_NETWORK: '0',
      },
    };
    let vysledek;
    try {
      const volby = process.platform === 'win32' ? ['--import=' + import.meta.url + doplnekWindows] : [];
      vysledek = spustit(process.execPath, [
        '--no-global-search-paths', ...volby, cli, 'prebuild', '-p', 'android', '--no-install', '--template', sablonaExpo,
      ], nastaveni);
    } catch (error) {
      throw chybaExpo(cwd, profil, { error });
    }
    if (vysledek.error || vysledek.status !== 0) throw chybaExpo(cwd, profil, vysledek);
  } finally {
    rmSync(profil, { recursive: true, force: true });
  }
}

function pripravProjekt(koren, docasny, p, prikaz, { env, spustit }) {
  // Čistá kopie bez místního android/, .env, původních APK a keystore.properties.
  for (const soucast of ['package.json', 'package-lock.json', 'App.tsx', 'index.ts', 'tsconfig.json', ochranaOkna, 'src', 'assets', 'node_modules']) {
    cpSync(join(koren, soucast), join(docasny, soucast), {
      recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE,
      filter: (cesta) => !/(?:^|[\\/])(?:\.env(?:\..*)?|keystore\.properties|\.gradle|\.cache|.*\.(?:apk|jks|p12|pfx|keystore))$/i.test(cesta),
    });
  }
  writeFileSync(join(docasny, 'app.json'), JSON.stringify(p.config));
  pripravExpo(docasny, { env, spustit });
  const android = join(docasny, 'android');
  const hlavni = join(android, 'app', 'src', 'main');
  const aktivita = soubor(join(hlavni, 'java', ...balicek.split('.'), 'MainActivity.kt'), 'Chybí MainActivity.kt pro ověření ochrany okna.');
  overOkno(readFileSync(aktivita, 'utf8'));
  const gradle = join(android, 'app', 'build.gradle');
  const uprava = bezPodpisu(readFileSync(gradle, 'utf8'), p.verze, p.cislo);
  const manifest = readFileSync(join(hlavni, 'AndroidManifest.xml'), 'utf8');
  const cinnosti = manifest.replace(/<!--[\s\S]*?-->/g, '').match(/<activity\s[^>]*>/g) ?? [];
  over(cinnosti.length === 1 && /\bandroid:name="\.MainActivity"/.test(cinnosti[0]),
    'Zkontrolujte, že se v manifestu spouští pouze chráněná MainActivity.');
  over(/android:allowBackup="false"/.test(manifest) && /android:usesCleartextTraffic="false"/.test(manifest)
    && !/android:debuggable="true"/.test(manifest), 'Ověřte vypnuté zálohy, ladění a nešifrovaný provoz v manifestu.');
  writeFileSync(gradle, uprava);

  // Delší cesty v systému Windows vyžadují novější CMake a Ninja.
  const cmake = join(env.ANDROID_HOME, 'cmake', '3.31.6');
  if (existsSync(cmake)) {
    const cesta = (s) => s.replaceAll('\\', '/');
    writeFileSync(join(android, 'local.properties'), 'sdk.dir=' + cesta(env.ANDROID_HOME) + '\ncmake.dir=' + cesta(cmake) + '\n');
  }
  // Přímo přes Javu i ve Windows, aby shell nikdy nevyhodnocoval argumenty.
  prikaz(p.java, [
    '-jar', join(android, 'gradle', 'wrapper', 'gradle-wrapper.jar'),
    '--no-daemon', '--no-build-cache', '--offline', '-Pandroid.builder.sdkDownload=false',
    '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a', ':app:assembleRelease',
  ], android, 'Sestavení selhalo. Zkontrolujte místní JDK, Android SDK, Gradle a předem uložené závislosti.');
  const slozka = join(android, 'app', 'build', 'outputs', 'apk', 'release');
  over(!existsSync(join(slozka, 'app-release.apk')), 'Gradle vytvořil podepsaný soubor. Zkontrolujte nastavení podpisu.');
  return soubor(join(slozka, 'app-release-unsigned.apk'), 'Gradle nevytvořil samostatné nepodepsané APK.');
}

function podepis(p, prikaz, cwd, vstup) {
  const cil = join(cwd, 'overovane.apk');
  overApk(p, prikaz, cwd, vstup);
  prikaz(p.zipalign, ['-c', '-P', '16', '4', vstup], cwd, 'Zkontrolujte zarovnání APK.');
  const hesloKlice = p.hesloKlice && p.hesloKlice !== p.heslo ? ['--key-pass', 'file:' + p.hesloKlice] : [];
  prikaz(p.java, [
    '-jar', p.signer, 'sign', '--ks', p.klic, '--ks-key-alias', p.alias,
    '--ks-pass', 'file:' + p.heslo, ...hesloKlice, '--out', cil, vstup,
  ], cwd, 'Podpis se nezdařil. Ověřte původní klíč a jeho hesla.');
  soubor(cil, 'Podepsané APK chybí.');
  overPodpis(p, prikaz, cwd, cil);
  overApk(p, prikaz, cwd, cil);
  // Znovu chráníme cíl i tehdy, když ho mezitím vytvořil jiný správce.
  copyFileSync(cil, p.cil, constants.COPYFILE_EXCL);
}

export function vydani(args, { koren = projekt, env = process.env, spustit = spawnSync } = {}) {
  const p = konfigurace(koren, env, args);
  const prikaz = prikazy(spustit, env);
  overPodpis(p, prikaz, koren, p.archiv);
  overApk(p, prikaz, koren, p.archiv, true);
  const cert = prikaz(p.keytool, [
    '-exportcert', '-keystore', p.klic, '-alias', p.alias, '-storepass:file', p.heslo,
  ], koren, 'Nelze ověřit certifikát. Zkontrolujte úložiště, alias a heslo.', true);
  over(createHash('sha256').update(cert).digest('hex') === p.otisk,
    'Vybraný klíč neodpovídá původnímu podpisu. Obnovte původní klíč ze zálohy.');
  if (p.akce === '--overit') return 'Původní podpis a certifikát souhlasí. Sestavení ani podpis neproběhly.';

  const docasny = mkdtempSync(join(tmpdir(), 'hugo-apk-'));
  try {
    const vstup = pripravProjekt(koren, docasny, p, prikaz, { env, spustit });
    podepis(p, prikaz, docasny, vstup);
    return 'Ověřené APK je ve výstupní složce pod názvem HUGO-Nebojim-se-' + p.verze + '-' + p.cislo + '.apk.';
  } finally {
    rmSync(docasny, { recursive: true, force: true });
  }
}

export function zpravaChyby(chyba) {
  return chyba instanceof ChybaVydani ? chyba.message
    : 'Vydání se nezdařilo. Zkontrolujte cesty, přístupová práva, závislosti a volné místo.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(vydani(process.argv.slice(2)));
  } catch (chyba) {
    console.error(zpravaChyby(chyba));
    process.exitCode = 1;
  }
}
