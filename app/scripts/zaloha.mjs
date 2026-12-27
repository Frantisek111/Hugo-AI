import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { CHYBA_REZERVACE, rezervovatData } from '../src/server/provoz/rezervaceDat.mjs';

const POUZITI = [
  'Záloha a obnova dat HUGO Centra',
  '  node scripts/zaloha.mjs vytvor --offline ZDROJ NOVA_ZALOHA',
  '  node scripts/zaloha.mjs over ZALOHA OTISK',
  '  node scripts/zaloha.mjs obnov --offline ZALOHA NOVA_DATA OTISK',
  'Uveďte úplné cesty. Cíl nesmí existovat. Přepínačem --offline potvrzujete zastavení Centra i ostatních zápisů.',
  'Otisk SHA-256 uložte odděleně. Soubor .env a klíče zálohuje správce samostatně.',
].join('\n');
const VAROVANI = 'Citlivá data. Použijte šifrované úložiště s omezeným přístupem (ACL). Nástroj data nešifruje.';
const ZMENA = 'Zdroj se během operace změnil. Zastavte všechny zápisy a začněte s novým cílem.';
const POSKOZENO = 'Obsah zálohy, seznam souborů nebo otisk nesouhlasí. Obnovu nelze potvrdit.';
const ODKAZ = 'Odkazy a zvláštní soubory nejsou povoleny.';
const CESTA = 'Zkontrolujte úplné cesty. Použijte samostatné složky bez odkazů a bez překryvu.';
const EXISTUJE = 'Cíl už existuje. Zvolte novou složku.';

class Chyba extends Error {}
function vyzaduj(plati, zprava) {
  if (!plati) throw new Chyba(zprava);
}

function overJmeno(jmeno) {
  // Na Windows by část za dvojtečkou mohla označovat jiný datový proud.
  vyzaduj(jmeno && !/[\\/:*?"<>|\x00-\x1f]|[. ]$|\uFFFD/.test(jmeno) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(jmeno), CESTA);
}

function uplna(cesta) {
  vyzaduj(path.isAbsolute(cesta), CESTA);
  const koren = path.parse(cesta).root;
  vyzaduj(process.platform !== 'win32' || /^[a-z]:[\\/]$/i.test(koren), CESTA);
  for (const cast of cesta.slice(koren.length).split(/[\\/]/).filter(Boolean)) overJmeno(cast);
  const plna = path.resolve(cesta);
  vyzaduj(plna !== koren && !/^\.env(?:\.|$)/i.test(path.basename(plna)), CESTA);
  return plna;
}

function overSlozku(cesta) {
  let cast = cesta;
  for (;;) {
    vyzaduj(fs.lstatSync(cast).isDirectory(), ODKAZ);
    if (path.dirname(cast) === cast) break;
    cast = path.dirname(cast);
  }
  vyzaduj(!path.relative(cesta, fs.realpathSync.native(cesta)), CESTA);
}

function uvnitr(koren, cesta) {
  const rozdil = path.relative(koren, cesta);
  return !path.isAbsolute(rozdil) && rozdil !== '..' && !rozdil.startsWith('..' + path.sep);
}

function novaSlozka(cil) {
  try {
    fs.mkdirSync(cil, { mode: 0o700 });
  } catch (e) {
    if (e.code === 'EEXIST') throw new Chyba(EXISTUJE);
    throw e;
  }
}

function znamka(s) {
  return [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join(':');
}

function vynechat(jmeno) {
  return /^\.env|^\.sim-tokeny\.json$|(?:\.(?:env|pem|key|p12|pfx|tmp|swp|part|lock|pid)|~)$/i.test(jmeno);
}

// Pracujeme s obsahem disku. Žádné jméno pro čtení ani zápis nepřebíráme z manifestu.
function seznam(koren, puvodni = false) {
  overSlozku(koren);
  const polozky = [];
  const slozky = new Set();
  const disk = fs.lstatSync(koren, { bigint: true }).dev;
  function projdi(cesta) {
    const soubor = path.join(koren, cesta);
    const s = fs.lstatSync(soubor, { bigint: true });
    vyzaduj(s.dev === disk && (s.isDirectory() || (s.isFile() && s.nlink === 1n)), ODKAZ);
    if (vynechat(path.basename(cesta))) {
      vyzaduj(puvodni && s.isFile(), POSKOZENO);
      return;
    }
    polozky.push({ cesta, slozka: s.isDirectory(), stav: znamka(s) });
    if (s.isDirectory()) {
      vyzaduj(!slozky.has(s.ino), ODKAZ);
      slozky.add(s.ino);
      for (const jmeno of fs.readdirSync(soubor).sort()) {
        overJmeno(jmeno);
        projdi(cesta ? cesta + '/' + jmeno : jmeno);
      }
    }
  }
  projdi('');
  vyzaduj(polozky.some((p) => !p.slozka), 'Ve složce nejsou žádná data k zálohování.');
  return polozky;
}

function otiskSouboru(zdroj, stav, cil) {
  const otisk = createHash('sha256');
  const fd = fs.openSync(zdroj, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  const overStav = () => {
    const s = fs.fstatSync(fd, { bigint: true });
    vyzaduj(s.isFile() && s.nlink === 1n && znamka(s) === stav, ZMENA);
    return s.size;
  };
  let vystup;
  try {
    const velikost = overStav();
    if (cil) vystup = fs.openSync(cil, 'wx', 0o600);
    const blok = Buffer.allocUnsafe(64 * 1024);
    let precteno = 0n;
    let delka;
    while ((delka = fs.readSync(fd, blok)) > 0) {
      precteno += BigInt(delka);
      vyzaduj(precteno <= velikost, ZMENA);
      const cast = blok.subarray(0, delka);
      otisk.update(cast);
      if (cil) fs.writeFileSync(vystup, cast);
    }
    vyzaduj(precteno === overStav(), ZMENA);
    if (cil) fs.fsyncSync(vystup);
    return otisk.digest('hex');
  } finally {
    fs.closeSync(fd);
    if (vystup !== undefined) fs.closeSync(vystup);
  }
}

function zpracuj(koren, polozky, cil) {
  const obsah = [];
  for (const { cesta, slozka, stav } of polozky) {
    if (!cesta) continue;
    const vystup = cil && path.join(cil, cesta);
    if (slozka) {
      if (vystup) novaSlozka(vystup);
      obsah.push({ slozka: cesta });
    } else {
      const sha256 = otiskSouboru(path.join(koren, cesta), stav, vystup);
      obsah.push({ soubor: cesta, sha256 });
    }
  }
  return JSON.stringify({ verze: 1, obsah }) + '\n';
}

const otisk = (text) => createHash('sha256').update(text).digest('hex');

function overKorenZalohy(zaloha, potvrzeni) {
  vyzaduj(/^[0-9a-f]{64}$/.test(potvrzeni), POSKOZENO);
  overSlozku(zaloha);
}

function stavManifestu(soubor) {
  const s = fs.lstatSync(soubor, { bigint: true, throwIfNoEntry: false });
  vyzaduj(s, POSKOZENO);
  vyzaduj(s.isFile() && s.nlink === 1n, ODKAZ);
  return znamka(s);
}

function overZalohu(zaloha, potvrzeni) {
  overKorenZalohy(zaloha, potvrzeni);
  const soubor = path.join(zaloha, 'manifest.json');
  const data = path.join(zaloha, 'data');
  const obal = () => {
    vyzaduj(isDeepStrictEqual(fs.readdirSync(zaloha).sort(), ['data', 'manifest.json']), POSKOZENO);
    return stavManifestu(soubor);
  };
  const stav = obal();
  vyzaduj(otiskSouboru(soubor, stav) === potvrzeni, POSKOZENO);
  const polozky = seznam(data);
  vyzaduj(otisk(zpracuj(data, polozky)) === potvrzeni, POSKOZENO);
  vyzaduj(stav === obal() && isDeepStrictEqual(polozky, seznam(data)), ZMENA);
  return polozky;
}

async function rezervuj(cesta) {
  try {
    return await rezervovatData(cesta);
  } catch {
    throw new Chyba(CHYBA_REZERVACE);
  }
}

export async function proved(argv) {
  const [akce, ...args] = argv;
  if (akce === 'over' && args.length === 2) {
    overZalohu(uplna(args[0]), args[1]);
    return 'Záloha odpovídá uloženému otisku.';
  }
  const vytvor = akce === 'vytvor';
  vyzaduj(args[0] === '--offline' && (vytvor ? args.length === 3 : akce === 'obnov' && args.length === 4), POUZITI);
  const zdroj = uplna(args[1]);
  const cil = uplna(args[2]);
  vyzaduj(!uvnitr(zdroj, cil) && !uvnitr(cil, zdroj), CESTA);
  overSlozku(path.dirname(cil));
  vyzaduj(!fs.lstatSync(cil, { throwIfNoEntry: false }), EXISTUJE);
  const data = vytvor ? zdroj : path.join(zdroj, 'data');
  const vystup = vytvor ? path.join(cil, 'data') : cil;
  const potvrzeni = args[3];
  // Před rezervací ověříme cesty bez procházení dat a čtení obsahu souborů.
  if (!vytvor) {
    overKorenZalohy(zdroj, potvrzeni);
    stavManifestu(path.join(zdroj, 'manifest.json'));
    vyzaduj(fs.lstatSync(data, { throwIfNoEntry: false }), POSKOZENO);
  }
  overSlozku(data);

  const uvolnitZdroj = await rezervuj(data);
  try {
    const uvolnitCil = await rezervuj(vystup);
    try {
      return kopiruj({ vytvor, zdroj, cil, data, vystup, potvrzeni });
    } finally {
      await uvolnitCil();
    }
  } finally {
    await uvolnitZdroj();
  }
}

function kopiruj({ vytvor, zdroj, cil, data, vystup, potvrzeni }) {
  // Během čekání na rezervace se mohly cesty změnit. Znovu je prověříme pod rezervací.
  overSlozku(path.dirname(cil));
  const polozky = vytvor ? seznam(data, true) : overZalohu(zdroj, potvrzeni);
  // Také případ, kdy rodič cíle přes jinou cestu označuje složku ze zdroje.
  const rodic = znamka(fs.statSync(path.dirname(cil), { bigint: true }));
  vyzaduj(!polozky.some((p) => p.slozka && p.stav === rodic), CESTA);
  novaSlozka(cil);
  if (vytvor) novaSlozka(vystup);
  const manifest = zpracuj(data, polozky, vystup);
  vyzaduj(manifest === zpracuj(vystup, seznam(vystup)), POSKOZENO);
  vyzaduj(isDeepStrictEqual(polozky, seznam(data, vytvor)), ZMENA);
  if (vytvor) {
    // Až úplná a znovu přečtená kopie dostane manifest.
    fs.writeFileSync(path.join(cil, 'manifest.json'), manifest, { flag: 'wx', mode: 0o600, flush: true });
    return 'Záloha vytvořena. Odděleně uložte otisk SHA-256\n' + otisk(manifest);
  }
  vyzaduj(otisk(manifest) === potvrzeni, POSKOZENO);
  overZalohu(zdroj, potvrzeni);
  return 'Obnova ověřena. Před připojením k síti zkontrolujte účty, oprávnění, zápůjčky a párování.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.error(VAROVANI);
  const args = process.argv.slice(2);
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) console.log(POUZITI);
  else {
    try {
      console.log(await proved(args));
    } catch (e) {
      // Systémové chyby mohou obsahovat cesty, jména a další citlivé údaje.
      console.error(e instanceof Chyba ? e.message : 'Operace se nezdařila. Zkontrolujte cesty, oprávnění a volné místo.');
      console.error('Případnou neúplnou kopii zabezpečte a nepoužívejte ji.');
      process.exitCode = 1;
    }
  }
}
