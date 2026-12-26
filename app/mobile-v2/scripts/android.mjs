import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { nastaveniSestaveni } from './deployment.mjs';

const testovaci = process.argv.includes('--local-test');
const nastaveni = nastaveniSestaveni(process.env.HUGO_MOBIL_ORIGIN, testovaci);
const mobile = fileURLToPath(new URL('../', import.meta.url));
const android = path.join(mobile, 'android');
const platform = path.join(android, 'app', 'src', 'main');
const java = path.join(platform, 'java', 'cz', 'hugo', 'centrum');
const windows = process.platform === 'win32';

function run(command, args, cwd = mobile) {
  const process = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (process.error) throw process.error;
  if (process.status !== 0) throw new Error(`Příkaz skončil kódem ${process.status}.`);
}

const cli = path.join(mobile, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
if (!existsSync(android)) run(process.execPath, [cli, 'add', 'android']);
run(process.execPath, [cli, 'sync', 'android']);
mkdirSync(java, { recursive: true });
cpSync(path.join(mobile, 'native', 'java'), java, { recursive: true });
cpSync(path.join(mobile, 'native', 'res'), path.join(platform, 'res'), { recursive: true });
copyFileSync(path.join(mobile, 'native', 'AndroidManifest.xml'), path.join(platform, 'AndroidManifest.xml'));
// název aplikace vždy podle capacitor.config.json (Capacitor ho zapíše jen při prvním „cap add“)
const strings = path.join(platform, 'res', 'values', 'strings.xml');
const { appName } = JSON.parse(readFileSync(path.join(mobile, 'capacitor.config.json'), 'utf8'));
writeFileSync(strings, readFileSync(strings, 'utf8').replace(
  /(<string name="(?:app_name|title_activity_main)">)[^<]*(<\/string>)/g,
  (_match, open, close) => open + appName + (testovaci ? ' (test)' : '') + close,
));
const variables = path.join(android, 'variables.gradle');
const androidVersions = readFileSync(variables, 'utf8');
writeFileSync(variables, androidVersions.replace(/minSdkVersion = \d+/, 'minSdkVersion = 26'));
const wrapper = path.join(android, 'gradle', 'wrapper', 'gradle-wrapper.properties');
const wrapperConfig = readFileSync(wrapper, 'utf8');
writeFileSync(wrapper, wrapperConfig.replace(/gradle-[\d.]+-(?:all|bin)\.zip/, 'gradle-9.4.1-bin.zip'));
const appGradle = path.join(android, 'app', 'build.gradle');
// HUGO Centrum pro Android 2.1 (kód 5: vyšší než dřívější verze 2.0 s kódem 4) (mobilní rozhraní, hledání centra v síti, adaptivní ikona)
writeFileSync(appGradle, readFileSync(appGradle, 'utf8')
  .replace('proguard-android.txt', 'proguard-android-optimize.txt')
  .replace(/versionCode \d+/, 'versionCode 5')
  .replace(/versionName "[^"]*"/, 'versionName "2.1"'));
writeFileSync(path.join(android, 'app', 'hugo-deployment.gradle'), nastaveni);
const pouzit = "apply from: 'hugo-deployment.gradle'";
const gradle = readFileSync(appGradle, 'utf8');
if (!gradle.includes(pouzit)) writeFileSync(appGradle, gradle.trimEnd() + '\n\n' + pouzit + '\n');
copyFileSync(path.join(mobile, 'native', 'gradle.init'), path.join(android, 'hugo.init.gradle'));

if (process.argv.includes('--build')) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
    || (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'));
  if (sdk && existsSync(sdk)) {
    const properties = path.join(android, 'local.properties');
    if (!existsSync(properties) || !readFileSync(properties, 'utf8').includes('sdk.dir=')) {
      writeFileSync(properties, `sdk.dir=${sdk.replaceAll('\\', '/')}\n`);
    }
  }
  const gradleArgs = [
    '--init-script', 'hugo.init.gradle', '-Pandroid.newDsl=false', '-Pandroid.builtInKotlin=false', 'assembleDebug',
  ];
  if (windows) run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', '.\\gradlew.bat', ...gradleArgs], android);
  else run('./gradlew', gradleArgs, android);
  const apk = path.join(android, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  console.log(apk);
}
