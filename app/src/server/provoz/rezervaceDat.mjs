import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';

// Na Linuxu je jméno soketu za úvodní nulou podporováno až od Node.js 20.8.
const [rada, verze] = process.versions.node.split('.').map(Number);
const chybiPodpora = process.platform === 'linux' && (rada < 20 || (rada === 20 && verze < 8));
export const CHYBA_REZERVACE = 'Složku dat se nepodařilo rezervovat. Ověřte, že ji nepoužívá jiné Centrum ani záloha.'
  + (chybiPodpora ? ' Na Linuxu aktualizujte Node.js na podporované vydání LTS od verze 22.' : '');

/** Nejbližší existující rodič rozhoduje i před vytvořením cíle. Přerušený odkaz je chyba. */
function mistniCesta(cesta, realpath) {
  const sitova = /^[\\/]{2}/;
  try {
    if (sitova.test(cesta)) throw new Error();
    const cil = path.resolve(cesta);
    if (sitova.test(cil)) throw new Error();
    let rodic = cil;
    while (!fs.lstatSync(rodic, { throwIfNoEntry: false })) {
      const dalsi = path.dirname(rodic);
      if (dalsi === rodic) throw new Error();
      rodic = dalsi;
    }
    const skutecny = realpath(rodic);
    if (sitova.test(skutecny)) throw new Error();
    return path.join(skutecny, path.relative(rodic, cil));
  } catch {
    throw new Error(CHYBA_REZERVACE);
  }
}

export function umisteni(cesta) {
  return mistniCesta(cesta, fs.realpathSync);
}

function adresa(cesta) {
  // Windows může existující složku označit i zkráceným názvem 8.3.
  const klic = process.platform === 'win32'
    ? mistniCesta(cesta, fs.realpathSync.native).toLowerCase()
    : umisteni(cesta);
  const jmeno = 'hugo-centrum-data-' + createHash('sha256').update(klic).digest('hex');
  if (process.platform === 'win32') return '\\\\.\\pipe\\' + jmeno;
  if (process.platform === 'linux') return '\0' + jmeno;
  // Na ostatních Unixech soubor po pádu může zůstat. Nikdy nemažeme cizí soket.
  return '/tmp/' + jmeno + '.sock';
}

/** Centrum drží rezervaci až do konce procesu. Záloha ji uvolní ve finally. */
export async function rezervovatData(cesta) {
  if (chybiPodpora) throw new Error(CHYBA_REZERVACE);
  const server = createServer({ pauseOnConnect: true }, spojeni => spojeni.destroy());
  try {
    const ipc = adresa(cesta);
    await new Promise((resolve, reject) => {
      server.on('error', reject);
      server.listen({ path: ipc, exclusive: true }, resolve);
    });
  } catch {
    throw new Error(CHYBA_REZERVACE);
  }

  // Nečekáme na další události kvůli rezervaci, ale ani ji nepustíme před uzavřením úložiště.
  server.unref();
  const priUkonceni = () => server.close();
  process.once('exit', priUkonceni);
  let ukonceni;
  return () => {
    if (!ukonceni) {
      process.off('exit', priUkonceni);
      ukonceni = new Promise(resolve => server.close(() => resolve()));
    }
    return ukonceni;
  };
}
