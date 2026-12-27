/** Kontrola před npm start. Nespouští server ani úložiště, které by doplnilo chybějící soubory. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import YAML from 'yaml';
import { overInstalaci, pripravProvoz, zkontrolovatVydani } from '../src/server/provoz/predStartem.js';
import { Settings } from '../src/shared/schema.js';
import { adresaRodicu, ChybaProvozu, jenMistniBrana, povolenaOta, proSluzby, type Prostredi } from '../src/server/podminky.js';
import { adresaOddeleni } from '../src/server/mobil.js';
import { nactiIrisConfig, overitOddeleniIris } from '../src/server/iris/config.js';

const chyby: string[] = [];
const pozor: string[] = [];
const informace: string[] = [];
const sluzby: string[] = [];

// Den pro ukládání záznamů vychází z místního času služby. Porovnáváme hodiny,
// ne názvy pásem. Stejná pravidla může systém označit i jiným městem.
function odpovidaCasOddeleni(): boolean {
  try {
    const praha = new Intl.DateTimeFormat('cs-CZ', {
      timeZone: 'Europe/Prague', calendar: 'gregory', numberingSystem: 'latn',
      day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    if (praha.resolvedOptions().timeZone !== 'Europe/Prague') return false;
    const ted = new Date();
    const vzorky = Array.from({ length: 12 }, (_, i) =>
      new Date(Date.UTC(ted.getUTCFullYear(), ted.getUTCMonth() + i, 15, 23, 30)));
    return [ted, ...vzorky].every((d) => {
      const casti = praha.formatToParts(d);
      const cislo = (typ: Intl.DateTimeFormatPartTypes) => Number(casti.find((c) => c.type === typ)?.value);
      return d.getDate() === cislo('day') && d.getHours() === cislo('hour') && d.getMinutes() === cislo('minute');
    });
  } catch {
    return false;
  }
}

function nastaveni(app: string, data: string): Settings | undefined {
  const { ucty, zarizeni, existuje, cesta } = overInstalaci(app, data);
  if (!ucty) pozor.push('Chybí soubor účtů. Při první instalaci vytvořte správce přímo u počítače Centra. Při aktualizaci nejdřív ověřte složku dat a zálohu.');
  if (!existuje || !zarizeni) informace.push('Při prvním spuštění Centrum doplní chybějící soubory YAML ze vzorů.');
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

function pripojeni(env: Prostredi, cfg: Settings | undefined) {
  if (env.HUGO_DEMO === '1' || cfg?.demo_rezim) pozor.push('Vypněte ukázkový režim. Při npm start se HUGO_DEMO a demo_rezim ignorují.');
  if (!jenMistniBrana(env)) {
    sluzby.push('brána v síti');
    pozor.push('HUGO_BEAR_LAN povoluje nešifrovanou bránu. Oddělte síť medvídků a omezte přístup firewallem.');
  } else if (env.HUGO_BEAR_LAN === '1') pozor.push('HUGO_LOCAL_ONLY omezuje bránu na tento počítač i při zapnutém HUGO_BEAR_LAN.');

  try {
    if (povolenaOta(env)) {
      sluzby.push('aktualizace firmwaru');
      pozor.push('HUGO_OTA umožňuje nešifrovaný přenos firmwaru. Ověřte obraz i cílové zařízení v oddělené servisní síti. Po údržbě volbu vypněte a restartujte Centrum.');
    }
  } catch (e) {
    if (!(e instanceof ChybaProvozu)) throw e;
    chyby.push(e.message);
  }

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
      sluzby.push('IRIS (pouze čtení)');
      if (cfg) overitOddeleniIris(iris, cfg.oddeleni);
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

async function kontrola() {
  const app = fs.realpathSync(fileURLToPath(new URL('../', import.meta.url)));
  const { dist, data, api, chybaPortu, chybiEnv, dvaSoubory, tajne } = await pripravProvoz(app);
  if (Number(process.versions.node.split('.')[0]) < 20) chyby.push('Použijte Node.js 20 nebo novější.');
  if (!odpovidaCasOddeleni()) {
    pozor.push('Zkontrolujte časové pásmo služby. Ověřte shodu s časem v Praze v zimě i v létě.');
  }
  chyby.push(...zkontrolovatVydani(app, dist).chyby);
  if (chybiEnv) pozor.push('Chybí soubor .env. Ověřte cestu a volby služby. Bez souboru platí proměnné prostředí a výchozí hodnoty.');
  if (dvaSoubory) pozor.push('Centrum načítá dvě různá nastavení. Sjednoťte HUGO_ENV_FILE v prostředí služby.');
  // readSecrets() dává přednost obsahu souboru před prostředím procesu.
  const env = tajne ? { ...process.env, ...parse(fs.readFileSync(tajne)) } : process.env;
  if (chybaPortu) chyby.push(chybaPortu);
  const cfg = nastaveni(app, data);
  if (cfg && !chybaPortu) {
    if (cfg.brana.port === api) chyby.push('Porty Centra a brány se shodují. Změňte HUGO_API_PORT nebo brana.port v nastaveni.yaml.');
    else informace.push(`Centrum na tomto počítači používá port ${api}. Brána medvídků používá port ${cfg.brana.port}.`);
  }
  pripojeni(env, cfg);
  if (sluzby.length) informace.push('Povolená připojení – ' + sluzby.join(', ') + '.');
  else if (!chyby.length) informace.push('Volitelná připojení jsou vypnutá.');
}

try {
  await kontrola();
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
