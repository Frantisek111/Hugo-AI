/**
 * Release APK: expo prebuild → podpis klíčem z keystore/ → gradlew assembleRelease → release/HUGO-Nebojim-se-1.0.apk
 * Klíč se vytvoří při prvním spuštění (keystore/ je v .gitignore, hesla v keystore/keystore.properties).
 * android/keystore.properties se kopíruje z keystore/ (android/ se při prebuildu přegeneruje).
 */
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

const koren = join(import.meta.dirname, '..');
const sh = (cmd, cwd = koren) => execSync(cmd, { cwd, stdio: 'inherit', env: process.env });
const win = process.platform === 'win32';

// 1) klíč
const ks = join(koren, 'keystore');
const props = join(ks, 'keystore.properties');
if (!existsSync(props)) {
  mkdirSync(ks, { recursive: true });
  const heslo = randomBytes(18).toString('base64url');
  const keytool = process.env.JAVA_HOME ? `"${join(process.env.JAVA_HOME, 'bin', 'keytool')}"` : 'keytool';
  sh(`${keytool} -genkeypair -v -storetype PKCS12 -keystore "${join(ks, 'max-nebojim-se.p12')}" -alias max -keyalg RSA -keysize 2048 -validity 10000 -storepass ${heslo} -keypass ${heslo} -dname "CN=MAX Nebojim se, O=Hugo AI, C=CZ"`);
  writeFileSync(props, `storeFile=../../keystore/max-nebojim-se.p12\nstorePassword=${heslo}\nkeyAlias=max\nkeyPassword=${heslo}\n`);
  console.log('Nový podpisový klíč: keystore/ (zálohujte ho, bez něj nejde vydat aktualizaci).');
}

// 2) nativní projekt
sh('npx expo prebuild -p android --no-install');
copyFileSync(props, join(koren, 'android', 'keystore.properties'));
// novější CMake/ninja (1.12+) zvládne dlouhé cesty Windows; 3.22 z SDK ne
const sdk = process.env.ANDROID_HOME || join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
const cmake = join(sdk, 'cmake', '3.31.6');
const lomitka = (p) => p.split('\\').join('/');
if (existsSync(cmake)) writeFileSync(join(koren, 'android', 'local.properties'), `sdk.dir=${lomitka(sdk)}\ncmake.dir=${lomitka(cmake)}\n`);
// jen procesory skutečných telefonů (rychlejší sestavení, menší APK)
const gp = join(koren, 'android', 'gradle.properties');
writeFileSync(gp, readFileSync(gp, 'utf8').replace(/^reactNativeArchitectures=.*$/m, 'reactNativeArchitectures=armeabi-v7a,arm64-v8a'));

// 3) podpis v build.gradle (jen jednou)
const gradle = join(koren, 'android', 'app', 'build.gradle');
let g = readFileSync(gradle, 'utf8');
if (!g.includes('keystore.properties')) {
  g = g.replace(
    /signingConfigs \{/,
    `signingConfigs {
        release {
            def p = new Properties()
            def f = rootProject.file("keystore.properties")
            if (f.exists()) { f.withInputStream { p.load(it) } }
            storeFile p['storeFile'] ? file(p['storeFile']) : null
            storePassword p['storePassword']
            keyAlias p['keyAlias']
            keyPassword p['keyPassword']
        }`,
  );
  g = g.replace(/(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
  writeFileSync(gradle, g);
}

// 4) sestavení
sh(`"${join(koren, 'android', win ? 'gradlew.bat' : 'gradlew')}" assembleRelease`, join(koren, 'android'));
mkdirSync(join(koren, 'release'), { recursive: true });
const cil = join(koren, 'release', 'HUGO-Nebojim-se-1.0.apk');
copyFileSync(join(koren, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), cil);
console.log(`\nAPK: ${cil}`);
