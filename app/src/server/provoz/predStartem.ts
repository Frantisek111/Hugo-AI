// Před načtením paths.ts, úložiště i ostatních modulů serveru. Žádné zakládání souborů.
import fs from 'node:fs';
import path from 'node:path';
import { ChybaProvozu } from '../podminky.js';
import { CHYBA_REZERVACE, rezervovatData, umisteni } from './rezervaceDat.mjs';
import { nacistVydani, type OverenyWeb } from './vydani.js';

/** Oba spouštěče předají skutečnou cestu. Samotná kontrola instalace nic nerezervuje. */
export async function rezervovatProCentrum(data: string): Promise<void> {
  try {
    await rezervovatData(data);
  } catch {
    throw new ChybaProvozu(CHYBA_REZERVACE);
  }
  // paths.ts musí i po přesměrování původního odkazu otevřít rezervovanou složku.
  process.env.HUGO_DATA_DIR = data;
}

export function ukoncitPoChybe(e: unknown): never {
  // Surová chyba může obsahovat část záznamu, hesla, adresu nebo cestu k souboru.
  console.error(e instanceof ChybaProvozu ? e.message : 'Centrum se nepodařilo spustit. Zkontrolujte nastavení, přístup ke složce dat a zálohu.');
  process.exit(1);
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

export function zkontrolovatVydani(app: string, dist: string): { chyby: string[]; web: OverenyWeb | null } {
  const chyby: string[] = [];
  for (const soucast of ['relay/cesty.json', 'firmware-ref/config.h.reference']) {
    if (!soubor(path.join(app, soucast))) chyby.push(`Z vydání aplikace doplňte ${soucast}. Centrum jej načítá při spuštění.`);
  }
  const web = nacistVydani(dist);
  if (!web) {
    chyby.push('Web Centra pro počítač nebo telefon je neúplný, změněný nebo neodpovídá verzi serveru. Na schváleném počítači ve složce app spusťte npm run build a nahraďte celou složku dist.');
  }
  return { chyby, web: chyby.length ? null : web };
}

function overEnv(dist: string, cesta: string) {
  if (uvnitr(dist, umisteni(cesta)) || uvnitr(dist, path.resolve(cesta))) {
    throw new ChybaProvozu('Přesuňte soubor .env mimo dist a opravte HUGO_ENV_FILE.');
  }
  if (/\.(?:ya?ml|jsonl?|ndjson|log)$/i.test(cesta)) throw new Error();
  return soubor(cesta);
}

/** Provozní spouštěč a samostatná kontrola načtou dotenv před ověřením výsledného nastavení. */
export async function pripravProvoz(app: string) {
  const dist = path.join(app, 'dist');
  if (fs.lstatSync(dist, { throwIfNoEntry: false })?.isSymbolicLink() || umisteni(dist) !== dist) {
    throw new ChybaProvozu('Nahraďte odkaz na dist místní složkou a znovu spusťte npm run build.');
  }
  // Parametry dotenv mají přednost i před HUGO_ENV_FILE. Ladicí výpis a zpráva
  // o chybějícím .vault by mohly do protokolu zapsat soukromou cestu.
  if (process.argv.slice(2).some((arg) => arg.startsWith('dotenv_config_'))) {
    throw new ChybaProvozu('Vynechte parametry dotenv_config_ a nastavte HUGO_ENV_FILE v prostředí služby.');
  }
  const prvni = process.env.HUGO_ENV_FILE || process.env.DOTENV_CONFIG_PATH || path.resolve('.env');
  const maPrvni = overEnv(dist, prvni);
  if ((process.env.DOTENV_KEY || process.env.DOTENV_CONFIG_DOTENV_KEY)
      && !overEnv(dist, prvni.endsWith('.vault') ? prvni : prvni + '.vault')) {
    throw new ChybaProvozu('Chybí soubor .vault. Zkontrolujte cestu nebo odeberte nepoužívaný klíč DOTENV_KEY.');
  }
  process.env.DOTENV_CONFIG_PATH = path.resolve(prvni);
  delete process.env.DOTENV_CONFIG_DEBUG;
  process.env.NODE_ENV = 'production';
  await import('dotenv/config');
  if (process.env.NODE_ENV !== 'production' || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new ChybaProvozu('Zkontrolujte NODE_ENV, DOTENV_CONFIG_OVERRIDE a NODE_TLS_REJECT_UNAUTHORIZED. Zachovejte provozní režim a ověřování certifikátů.');
  }

  // readSecrets() může načítat jiný soubor, například když HUGO_ENV_FILE nastaví až dotenv.
  const druhy = process.env.HUGO_ENV_FILE || path.join(app, '.env');
  const maDruhy = overEnv(dist, druhy);
  const cesta = process.env.HUGO_DATA_DIR || path.join(app, 'data');
  const data = umisteni(cesta);
  if ([path.resolve(cesta), data].some((d) => uvnitr(dist, d) || uvnitr(d, dist))) {
    throw new ChybaProvozu('Oddělte HUGO_DATA_DIR od složky dist. Jedna složka nesmí obsahovat druhou.');
  }
  const api = Number(process.env.HUGO_API_PORT ?? 8787);
  const chybaPortu = Number.isInteger(api) && api >= 1024 && api <= 65535
    ? undefined : 'Zadejte HUGO_API_PORT v rozsahu 1024 až 65535.';
  return {
    dist, data, api, chybaPortu, chybiEnv: !maPrvni || !maDruhy,
    dvaSoubory: path.resolve(prvni) !== path.resolve(druhy), tajne: maDruhy ? druhy : undefined,
  };
}

function drivejsiZaznamy(data: string): boolean {
  // Obsah záznamů, přepisů ani účtů se kvůli kontrole neotvírá.
  const soubory = [
    'audit.jsonl', 'navstevy.jsonl', 'historie.log', 'upozorneni.jsonl', 'hodnoceni.jsonl',
    'domov.json', 'rodice.json', 'parovani.json', 'zive.json', 'lekce.json',
  ];
  if (soubory.some((jmeno) => fs.lstatSync(path.join(data, jmeno), { throwIfNoEntry: false })?.size)) return true;
  function obsahujeData(cesta: string): boolean {
    const stav = fs.lstatSync(cesta, { throwIfNoEntry: false });
    if (!stav) return false;
    if (!stav.isDirectory()) return !stav.isFile() || stav.size > 0;
    return fs.readdirSync(cesta).some((jmeno) => obsahujeData(path.join(cesta, jmeno)));
  }
  return ['udalosti', 'souhrny', 'statistiky'].some((jmeno) => obsahujeData(path.join(data, jmeno)));
}

export function overInstalaci(app: string, data: string) {
  const ucty = soubor(path.join(data, 'uzivatele.json'));
  const zarizeni = soubor(path.join(data, 'zarizeni.yaml'));
  const vlastni = path.join(data, 'nastaveni.yaml');
  const existuje = soubor(vlastni);
  if (!ucty && drivejsiZaznamy(data)) {
    throw new ChybaProvozu('U dřívějších záznamů chybí soubor účtů. Nezakládejte nového správce. Ověřte složku dat a zálohu podle docs/KONTROLA.md.');
  }
  if (ucty && (!existuje || !zarizeni)) {
    throw new ChybaProvozu('U existujících účtů chybí nastaveni.yaml nebo zarizeni.yaml. Před spuštěním zkontrolujte složku dat a obnovu ze zálohy.');
  }
  if (!zarizeni && !soubor(path.join(app, 'data/zarizeni.example.yaml'))) {
    throw new ChybaProvozu('Chybí seznam medvídků i vzor. Doplňte zarizeni.example.yaml z vydání aplikace.');
  }
  const cesta = existuje ? vlastni : path.join(app, 'data/nastaveni.example.yaml');
  if (!existuje && !soubor(cesta)) {
    throw new ChybaProvozu('Chybí nastavení i vzor. Doplňte nastaveni.example.yaml z vydání aplikace.');
  }
  return { ucty, zarizeni, existuje, cesta };
}
