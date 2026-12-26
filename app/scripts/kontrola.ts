/** Kontrola před npm start. Nespouští server ani úložiště, které by doplnilo chybějící soubory. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import YAML from 'yaml';
import { Settings } from '../src/shared/schema.js';
import { adresaRodicu, ChybaProvozu, jenMistniBrana, proSluzby, type Prostredi } from '../src/server/podminky.js';
import { adresaOddeleni } from '../src/server/mobil.js';
import { nactiIrisConfig } from '../src/server/iris/config.js';

const chyby: string[] = [];
const pozor: string[] = [];
const informace: string[] = [];
const sluzby: string[] = [];

// Také pro dosud neexistující cestu ověříme skutečné umístění nejbližšího rodiče.
function umisteni(cesta: string): string {
  if (/^[\\/]{2}/.test(cesta)) throw new Error();
  const jmeno = path.resolve(cesta);
  if (fs.lstatSync(jmeno, { throwIfNoEntry: false })) return fs.realpathSync(jmeno);
  const rodic = path.dirname(jmeno);
  if (rodic === jmeno) throw new Error();
  return path.join(umisteni(rodic), path.basename(jmeno));
}

function uvnitr(koren: string, cesta: string) {
  const cast = path.relative(koren, cesta);
  return !path.isAbsolute(cast) && cast !== '..' && !cast.startsWith('..' + path.sep);
}

function soubor(cesta: string): boolean {
  const stav = fs.lstatSync(cesta, { throwIfNoEntry: false });
  if (!stav) return false;
  if (!stav.isFile()) throw new Error();
  fs.accessSync(cesta, fs.constants.R_OK);
  return true;
}

function prostredi(app: string, dist: string) {
  function zeSouboru(cesta: string) {
    if (uvnitr(dist, umisteni(cesta)) || uvnitr(dist, path.resolve(cesta))) {
      throw new ChybaProvozu('Přesuňte soubor .env mimo dist a opravte HUGO_ENV_FILE.');
    }
    if (/\.(?:ya?ml|jsonl?|ndjson|log)$/i.test(cesta)) throw new Error();
    return soubor(cesta) ? parse(fs.readFileSync(cesta)) : undefined;
  }
  // produkce.ts načte dotenv před paths.ts. Pro port a telefon rozhoduje prostředí
  // procesu, ale readSecrets() u brány a služeb dává přednost obsahu souboru.
  const vychozi = path.join(app, '.env');
  const prvni = process.env.HUGO_ENV_FILE || process.env.DOTENV_CONFIG_PATH || vychozi;
  const hodnoty = zeSouboru(prvni);
  const start: Prostredi = process.env.DOTENV_CONFIG_OVERRIDE
    ? { ...process.env, ...hodnoty } : { ...hodnoty, ...process.env };
  const druhy = start.HUGO_ENV_FILE || vychozi;
  const tajne = prvni === druhy ? hodnoty : zeSouboru(druhy);
  if (!hodnoty || !tajne) pozor.push('Chybí soubor .env. Ověřte cestu a volby služby. Bez souboru platí proměnné prostředí a výchozí hodnoty.');
  if (path.resolve(prvni) !== path.resolve(druhy)) pozor.push('Centrum načítá dvě různá nastavení. Sjednoťte HUGO_ENV_FILE v prostředí služby.');
  if (start.NODE_ENV !== 'production' || start.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    chyby.push('Zkontrolujte NODE_ENV, DOTENV_CONFIG_OVERRIDE a NODE_TLS_REJECT_UNAUTHORIZED. Zachovejte provozní režim a ověřování certifikátů.');
  }
  return { start, env: { ...start, ...tajne } };
}

function nastaveni(app: string, data: string): Settings | undefined {
  const ucty = soubor(path.join(data, 'uzivatele.json'));
  const zarizeni = soubor(path.join(data, 'zarizeni.yaml'));
  const vlastni = path.join(data, 'nastaveni.yaml');
  const existuje = soubor(vlastni);
  const zaznamy = !ucty && ['audit.jsonl', 'navstevy.jsonl', 'historie.log'].some((jmeno) =>
    fs.lstatSync(path.join(data, jmeno), { throwIfNoEntry: false })?.size);
  if (zaznamy) chyby.push('U dřívějších záznamů chybí soubor účtů. Nezakládejte nového správce. Ověřte složku dat a zálohu.');
  else if (!ucty) pozor.push('Chybí soubor účtů. Při první instalaci vytvořte správce přímo u počítače Centra. Při aktualizaci nejdřív ověřte složku dat a zálohu.');
  if (ucty && (!existuje || !zarizeni)) chyby.push('Chybí část nastavení u existujících účtů. Před spuštěním zkontrolujte složku dat a obnovu ze zálohy.');
  if (!zarizeni && !soubor(path.join(app, 'data/zarizeni.example.yaml'))) {
    chyby.push('Chybí seznam medvídků i vzor. Doplňte zarizeni.example.yaml z vydání aplikace.');
  }
  const cesta = existuje ? vlastni : path.join(app, 'data/nastaveni.example.yaml');
  if (!soubor(cesta)) {
    chyby.push('Chybí nastavení i vzor. Doplňte nastaveni.example.yaml z vydání aplikace.');
    return;
  }
  if (!ucty && !zaznamy && (!existuje || !zarizeni)) informace.push('Při prvním spuštění Centrum doplní chybějící soubory YAML ze vzorů.');
  try {
    // Chybové zprávy parseru i výstrahy k neznámým značkám mohou obsahovat soukromé údaje.
    const doc = YAML.parseDocument(fs.readFileSync(cesta, 'utf8'), { prettyErrors: false, logLevel: 'silent' });
    if (doc.errors.length) throw new Error();
    const vysledek = Settings.parse(doc.toJS({ maxAliasCount: 0 }));
    if (vysledek.vychozi.CHILD_NAME || vysledek.vychozi.CHILD_AGE) {
      pozor.push('Ve výchozím nastavení vymažte jméno a věk dítěte.');
    }
    return vysledek;
  } catch {
    chyby.push('Zkontrolujte zápis a hodnoty v ' + (existuje ? 'nastaveni.yaml' : 'nastaveni.example.yaml') + ' včetně portu brány (1024–65535).');
  }
}

function pripojeni(env: Prostredi, cfg: Settings | undefined, api: number) {
  if (env.HUGO_DEMO === '1' || cfg?.demo_rezim) pozor.push('Vypněte ukázkový režim. Při npm start se HUGO_DEMO a demo_rezim ignorují.');
  if (!jenMistniBrana(env)) {
    sluzby.push('brána v síti');
    pozor.push('HUGO_BEAR_LAN povoluje nešifrovanou bránu. Oddělte síť medvídků a omezte přístup firewallem.');
  } else if (env.HUGO_BEAR_LAN === '1') pozor.push('HUGO_LOCAL_ONLY omezuje bránu na tento počítač i při zapnutém HUGO_BEAR_LAN.');

  if (adresaOddeleni()) sluzby.push('telefony přes HTTPS');
  else if (process.env.HUGO_MOBIL === '1') pozor.push('Přístup z telefonů zůstane vypnutý. Zadejte v HUGO_MOBIL_ORIGIN jednu adresu HTTPS bez cesty.');
  else if (process.env.HUGO_MOBIL && process.env.HUGO_MOBIL !== '0') pozor.push('Přístup z telefonů je vypnutý. Pro provoz použijte HUGO_MOBIL=1 nebo 0.');
  try {
    if (adresaRodicu(env)) sluzby.push('tunel pro rodiče');
  } catch (e) {
    if (!(e instanceof ChybaProvozu)) throw e;
    chyby.push(e.message);
  }
  try {
    const iris = nactiIrisConfig(env);
    if (iris.zapnuto) {
      sluzby.push('IRIS');
      if (cfg && !cfg.oddeleni.includes(iris.oddeleni ?? '')) pozor.push('Ověřte přesný název IRIS_ODDELENI v seznamu oddělení.');
      if ([api, cfg?.brana.port, iris.sqlPort].includes(47811)) pozor.push('Uvolněte místní port 47811 pro pomocnou službu IRIS.');
    }
  } catch (e) {
    if (!(e instanceof ChybaProvozu)) throw e;
    chyby.push(e.message);
  }
  if (env.HUGO_AI_ALLOWED === '1') {
    sluzby.push('externí AI a hlas');
    if (!['ANTHROPIC_API_KEY', 'ELEVENLABS_API_KEY', 'SONIOX_API_KEY'].some((k) => env[k]?.trim())) {
      pozor.push('HUGO_AI_ALLOWED je zapnuté bez klíčů. Ověřte, které služby pracoviště povolilo.');
    }
  }
  const oznameni = cfg?.upozorneni;
  if (env.HUGO_NTFY === '1' || oznameni?.ntfy_zapnuto) {
    const url = oznameni && new URL(oznameni.ntfy_server);
    if (proSluzby(env).NTFY_TOPIC?.trim() && oznameni?.ntfy_zapnuto && url?.protocol === 'https:'
        && !url.username && !url.password && !url.search && !url.hash) sluzby.push('oznámení ntfy');
    else pozor.push('Oznámení ntfy vyžadují HUGO_NTFY=1, NTFY_TOPIC, zapnutí v nastavení a adresu HTTPS bez přihlašovacích údajů a parametrů.');
  }
}

function kontrola() {
  process.env.NODE_ENV = 'production';
  const app = fs.realpathSync(fileURLToPath(new URL('../', import.meta.url)));
  const dist = path.join(app, 'dist');
  if (Number(process.versions.node.split('.')[0]) < 20) chyby.push('Použijte Node.js 20 nebo novější.');
  if (umisteni(dist) !== dist) throw new ChybaProvozu('Nahraďte odkaz na dist místní složkou a znovu spusťte npm run build.');
  if (!soubor(path.join(app, 'relay/cesty.json'))) chyby.push('Z vydání aplikace doplňte relay/cesty.json. Centrum jej načítá i bez tunelu.');
  for (const vstup of ['index.html', 'mobile-v2/web/index.html']) {
    const cesta = path.join(dist, vstup);
    if (!soubor(cesta) || fs.realpathSync(cesta) !== cesta || !fs.statSync(cesta).size) {
      chyby.push(`Chybí funkční vstup dist/${vstup}. Ve složce app spusťte npm run build.`);
    }
  }
  const { start, env } = prostredi(app, dist);
  process.env.HUGO_MOBIL = start.HUGO_MOBIL ?? '';
  process.env.HUGO_MOBIL_ORIGIN = start.HUGO_MOBIL_ORIGIN ?? '';
  const api = Number(start.HUGO_API_PORT ?? 8787);
  const platny = Number.isInteger(api) && api >= 1024 && api <= 65535;
  if (!platny) chyby.push('Zadejte HUGO_API_PORT v rozsahu 1024 až 65535.');
  const cesta = start.HUGO_DATA_DIR || path.join(app, 'data');
  const data = umisteni(cesta);
  if ([path.resolve(cesta), data].some((d) => uvnitr(dist, d) || uvnitr(d, dist))) {
    throw new ChybaProvozu('Oddělte HUGO_DATA_DIR od složky dist. Jedna složka nesmí obsahovat druhou.');
  }
  const cfg = nastaveni(app, data);
  if (cfg && platny) {
    if (cfg.brana.port === api) chyby.push('Porty Centra a brány se shodují. Změňte HUGO_API_PORT nebo brana.port v nastaveni.yaml.');
    else informace.push(`Centrum na tomto počítači používá port ${api}. Brána medvídků používá port ${cfg.brana.port}.`);
  }
  pripojeni(env, cfg, api);
  if (sluzby.length) informace.push('Povolená připojení – ' + sluzby.join(', ') + '.');
  else if (!chyby.length) informace.push('Volitelná připojení jsou vypnutá.');
}

try {
  kontrola();
} catch (e) {
  if (e instanceof ChybaProvozu) chyby.push(e.message);
  else {
    chyby.push('Kontrolu nelze dokončit. Ověřte místní cesty, typ souborů a oprávnění ke čtení v dist, .env a složce dat.');
    process.exitCode = 2;
  }
}
console.log('HUGO Centrum – kontrola před spuštěním');
for (const zprava of chyby) console.log('CHYBA  ' + zprava);
for (const zprava of pozor) console.log('POZOR  ' + zprava);
for (const zprava of informace) console.log('INFO   ' + zprava);
if (chyby.length) process.exitCode ??= 1;
else console.log('Kontrola nenašla překážku spuštění. Dostupnost portů, spojení a zabezpečení ověřte samostatně.');
