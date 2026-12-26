import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync,
} from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mobilniAdresa, nastaveniSestaveni } from './deployment.mjs';

// Stejný balíček pro obě edice. Poslední APK v repozitáři mají versionCode 3 a 5.
const BALICEK = 'cz.hugo.centrum';
const VERZE = {
  mobile: { kod: 6, nazev: '1.3' },
  'mobile-v2': { kod: 7, nazev: '2.2' },
};
const windows = process.platform === 'win32';
const cist = (soubor) => readFileSync(soubor, 'utf8');

function spustit(prikaz, argumenty, cwd, vystup = false) {
  const beh = spawnSync(prikaz, argumenty, { cwd, encoding: 'utf8', stdio: vystup ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
  if (beh.error) throw beh.error;
  if (beh.status !== 0) throw new Error('Příkaz skončil kódem ' + beh.status + '.');
  return beh.stdout;
}

function rezim(args, env) {
  const vydani = args.includes('--release');
  const ladeni = args.includes('--build');
  const test = args.includes('--local-test');
  if (args.some((a) => !['--release', '--build', '--local-test'].includes(a)) || new Set(args).size !== args.length) {
    throw new Error('Neznámý nebo opakovaný přepínač sestavení.');
  }
  if (vydani && (test || ladeni || env.HUGO_LOCAL_TEST || env.npm_config_local_test || env.npm_config_debug)) {
    throw new Error('Vydání nelze spojit s laděním ani s režimem --local-test.');
  }
  return { vydani, ladeni, test };
}

function overitVerzi(verze, posledni) {
  if (VERZE.mobile.kod <= 5 || VERZE['mobile-v2'].kod <= VERZE.mobile.kod) {
    throw new Error('Kódy obou edic musí růst v jedné řadě po verzi s kódem 5.');
  }
  if (posledni !== undefined && (!/^(0|[1-9]\d*)$/.test(posledni) || Number(posledni) >= verze.kod)) {
    throw new Error('HUGO_ANDROID_LAST_VERSION_CODE musí být celé nezáporné číslo nižší než ' + verze.kod + '. Zkontrolujte poslední nasazenou verzi obou edic.');
  }
}

// Změna šablony Capacitoru nesmí potichu vrátit výchozí verzi nebo jiné ID.
function nahradit(text, vzor, hodnota, pole) {
  if (text.match(vzor)?.length !== 1) throw new Error('V projektu Android chybí jednoznačné nastavení ' + pole + '.');
  return text.replace(vzor, hodnota);
}

function upravitGradle(app, verze, vydani) {
  const soubor = join(app, 'build.gradle');
  let gradle = cist(soubor);
  if (vydani && /\b(?:signingConfigs?|applicationIdSuffix)\b/.test(gradle)) {
    throw new Error('Projekt obsahuje vlastní podpis nebo příponu balíčku. Použijte čistý projekt Android.');
  }
  const id = [...gradle.matchAll(/^\s*applicationId\s*(?:=\s*)?["']([^"']+)["']\s*$/gm)];
  if (id.length !== 1 || id[0][1] !== BALICEK) throw new Error('Neočekávané ID balíčku v build.gradle.');
  gradle = nahradit(gradle, /^([ \t]*versionCode) \d+[ \t]*$/gm, '$1 ' + verze.kod, 'versionCode');
  gradle = nahradit(gradle, /^([ \t]*versionName) "[^"]*"[ \t]*$/gm, '$1 "' + verze.nazev + '"', 'versionName');
  const pouzit = "apply from: 'hugo-deployment.gradle'";
  if (!gradle.includes('hugo-deployment.gradle')) gradle = gradle.trimEnd() + '\n\n' + pouzit + '\n';
  if (gradle.match(/hugo-deployment\.gradle/g).length !== 1 || !gradle.split(/\r?\n/).includes(pouzit)) {
    throw new Error('Nejednoznačné použití hugo-deployment.gradle.');
  }
  writeFileSync(soubor, gradle.replace('proguard-android.txt', 'proguard-android-optimize.txt'));
}

function pripravit(mobile, android, edice, nastaveni, test, vydani, verze) {
  const app = join(android, 'app');
  const platform = join(app, 'src', 'main');
  const java = join(platform, 'java', 'cz', 'hugo', 'centrum');
  if (edice === 'mobile') {
    copyFileSync(join(mobile, 'www', 'hugo-znak.svg'), join(platform, 'assets', 'public', 'hugo-znak.svg'));
  }
  mkdirSync(java, { recursive: true });
  cpSync(join(mobile, 'native', 'java'), java, { recursive: true });
  cpSync(join(mobile, 'native', 'res'), join(platform, 'res'), { recursive: true });
  copyFileSync(join(mobile, 'native', 'AndroidManifest.xml'), join(platform, 'AndroidManifest.xml'));
  const strings = join(platform, 'res', 'values', 'strings.xml');
  const { appName } = JSON.parse(cist(join(mobile, 'capacitor.config.json')));
  const nazev = appName + (test ? ' (test)' : vydani ? '' : ' (ladění)');
  let zdroj = cist(strings);
  for (const pole of ['app_name', 'title_activity_main']) {
    zdroj = nahradit(zdroj, new RegExp('(<string name="' + pole + '">)[^<]*(</string>)', 'g'), '$1' + nazev + '$2', pole);
  }
  writeFileSync(strings, zdroj);
  const variables = join(android, 'variables.gradle');
  writeFileSync(variables, nahradit(cist(variables), /minSdkVersion = \d+/g, 'minSdkVersion = 26', 'minSdkVersion'));
  const wrapper = join(android, 'gradle', 'wrapper', 'gradle-wrapper.properties');
  writeFileSync(wrapper, nahradit(cist(wrapper), /gradle-[\d.]+-(?:all|bin)\.zip/g, 'gradle-9.4.1-bin.zip', 'Gradle'));
  upravitGradle(app, verze, vydani);
  copyFileSync(join(mobile, 'native', 'gradle.init'), join(android, 'hugo.init.gradle'));

  // Nová cesta při každém vydání. Gradle nesmí omylem předat starou APK po neúplném sestavení.
  const vystup = vydani ? mkdtempSync(join(android, 'hugo-release-')) : join(app, 'build');
  if (vydani) {
    nastaveni += `layout.buildDirectory.set(layout.projectDirectory.dir('../${basename(vystup)}'))
android {
    buildTypes {
        release {
            debuggable = false
            signingConfig = null
        }
    }
}
`;
  } else if (!test) {
    nastaveni += "androidComponents.beforeVariants(androidComponents.selector().withBuildType('release')) { variant -> variant.enable = false }\n";
  }
  writeFileSync(join(app, 'hugo-deployment.gradle'), nastaveni);
  return { slozka: join(vystup, 'outputs', 'apk', vydani ? 'release' : 'debug'), nastaveni };
}

function najitAapt(sdk) {
  const nastroje = join(sdk, 'build-tools');
  const verze = existsSync(nastroje) ? readdirSync(nastroje)
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : [];
  const aapt = verze.map((v) => join(nastroje, v, windows ? 'aapt2.exe' : 'aapt2')).find(existsSync);
  if (!aapt) throw new Error('V Android SDK chybí nástroj aapt2 pro ověření výsledného balíčku.');
  return aapt;
}

function overitManifest(vypis, verze) {
  const balicky = vypis.match(/^package: .+$/gm);
  if (balicky?.length !== 1 || !balicky[0].includes(" name='" + BALICEK + "'")
      || !balicky[0].includes(" versionCode='" + verze.kod + "'")
      || !balicky[0].includes(" versionName='" + verze.nazev + "'")
      || /^application-(debuggable|testOnly)/im.test(vypis)) {
    throw new Error('Manifest APK neodpovídá provozní verzi. Nic nepředávejte k podpisu.');
  }
}

function overitVydani(slozka, verze) {
  const jmeno = 'app-release-unsigned.apk';
  const chyba = 'Chybí jediná nepodepsaná APK nebo nesouhlasí balíček, varianta či verze. Nic nepředávejte k podpisu.';
  const apk = join(slozka, jmeno);
  const metadata = join(slozka, 'output-metadata.json');
  if (!lstatSync(slozka, { throwIfNoEntry: false })?.isDirectory()) throw new Error(chyba);
  const nalezene = readdirSync(slozka, { recursive: true }).filter((f) => /\.apk$/i.test(f));
  if (nalezene.length !== 1 || nalezene[0] !== jmeno || !lstatSync(apk).isFile() || !lstatSync(apk).size
      || !lstatSync(metadata, { throwIfNoEntry: false })?.isFile()) throw new Error(chyba);
  let data;
  try { data = JSON.parse(cist(metadata)); } catch { throw new Error(chyba); }
  const cast = data?.elements?.[0];
  if (data?.applicationId !== BALICEK || data.variantName !== 'release' || !Array.isArray(data.elements)
      || data.elements.length !== 1 || cast?.outputFile !== jmeno || cast.versionCode !== verze.kod
      || cast.versionName !== verze.nazev) throw new Error(chyba);
  return apk;
}

export function sestavit(mobile, edice, args, env, run = spustit) {
  const { vydani, ladeni, test } = rezim(args, env);
  const nastaveni = nastaveniSestaveni(env.HUGO_MOBIL_ORIGIN, test);
  const verze = VERZE[edice];
  const android = join(mobile, 'android');
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT || (env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android', 'Sdk'));
  let aapt;
  if (vydani) {
    overitVerzi(verze, env.HUGO_ANDROID_LAST_VERSION_CODE);
    if (!sdk || !existsSync(join(sdk, 'platforms', 'android-36', 'android.jar'))) {
      throw new Error('Zkontrolujte ANDROID_HOME a připravenou platformu Android SDK 36.');
    }
    if (!env.JAVA_HOME || !existsSync(join(env.JAVA_HOME, 'bin', windows ? 'javac.exe' : 'javac'))) {
      throw new Error('Nastavte JAVA_HOME na připravené JDK 21.');
    }
    aapt = najitAapt(sdk);
    // cap add může sám spustit Gradle ještě před použitím našich přepínačů.
    if (!existsSync(android)) throw new Error('Nejprve připravte projekt příkazem npm run android:sync.');
  }
  if (JSON.parse(cist(join(mobile, 'capacitor.config.json'))).appId !== BALICEK) {
    throw new Error('Nesouhlasí ID balíčku v capacitor.config.json.');
  }
  const cli = join(mobile, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
  if (!existsSync(android)) run(process.execPath, [cli, 'add', 'android'], mobile);
  run(process.execPath, [cli, 'sync', 'android'], mobile);
  const { slozka, nastaveni: zapsano } = pripravit(mobile, android, edice, nastaveni, test, vydani, verze);
  if (!vydani && !ladeni) return;
  if (sdk && existsSync(sdk)) {
    const properties = join(android, 'local.properties');
    if (!existsSync(properties) || !cist(properties).includes('sdk.dir=')) {
      writeFileSync(properties, 'sdk.dir=' + sdk.replaceAll('\\', '/') + '\n');
    }
  }
  const gradleArgs = [
    '--init-script', 'hugo.init.gradle', '-Pandroid.newDsl=false', '-Pandroid.builtInKotlin=false',
    ...(vydani ? ['--offline', '-Pandroid.builder.sdkDownload=false', ':app:assembleRelease'] : ['assembleDebug']),
  ];
  if (windows) run(env.ComSpec || 'cmd.exe', ['/d', '/c', '.\\gradlew.bat', ...gradleArgs], android);
  else run('./gradlew', gradleArgs, android);
  if (!vydani) {
    const apk = join(slozka, 'app-debug.apk');
    if (!lstatSync(apk, { throwIfNoEntry: false })?.isFile()) throw new Error('Ladicí APK chybí.');
    return { apk, test };
  }
  if (cist(join(android, 'app', 'hugo-deployment.gradle')) !== zapsano) {
    throw new Error('Během sestavení se změnilo nastavení instalace. Nic nepředávejte k podpisu.');
  }
  const apk = overitVydani(slozka, verze);
  overitManifest(run(aapt, ['dump', 'badging', apk], android, true), verze);
  return {
    apk, verze, balicek: BALICEK, adresa: mobilniAdresa(env.HUGO_MOBIL_ORIGIN),
    sha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
  };
}

export function main(url, edice) {
  try {
    const vysledek = sestavit(fileURLToPath(new URL('../', url)), edice, process.argv.slice(2), process.env);
    if (!vysledek) return;
    if (vysledek.verze) {
      const { balicek, verze, adresa, sha256 } = vysledek;
      console.log('Nepodepsaná APK pro kontrolu a podpis nemocnice. Neinstalovat.');
      console.log(`${balicek} • ${verze.nazev} (kód ${verze.kod}) • ${adresa}`);
      console.log('SHA-256 ' + sha256);
    } else {
      console.log(vysledek.test ? 'Místní test s HTTP. Jen pro testovací síť.' : 'Ladicí APK s HTTPS. Jen pro vývoj.');
    }
    console.log(vysledek.apk);
  } catch (chyba) {
    console.error('Sestavení se nezdařilo. ' + chyba.message);
    process.exitCode = 1;
  }
}
