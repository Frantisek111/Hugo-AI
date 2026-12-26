/** Pravidla pro vývojový simulátor. Skutečný firmware má vlastní způsob hledání Centra. */
import fs from 'node:fs';
import { isIPv4 } from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { KROKY_VYSETRENI, WS_PATH, type Krok } from '../src/shared/protokol';

const MISTNI = 'ws://127.0.0.1:3001' + WS_PATH;

// Bez DNS a bez úprav adresy parserem URL (zkrácené zápisy IPv4, zpětná lomítka, tečky v cestě).
function adresaServeru(url: string) {
  const shoda = /^(wss?):\/\/(\[::1\]|[0-9.]+):([1-9][0-9]{0,4})(\/.*)$/.exec(url);
  if (!shoda || shoda[4] !== WS_PATH || Number(shoda[3]) > 65535) return false;
  const ip = shoda[2];
  return ip === '127.0.0.1' || ip === '[::1]' || (isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
}

export function volbySimulatoru(args: string[]) {
  const { values, tokens } = parseArgs({
    args, strict: true, tokens: true,
    options: {
      url: { type: 'string', default: MISTNI },
      pocet: { type: 'string', default: '3' },
      rychlost: { type: 'string', default: '1' },
      hned: { type: 'boolean' }, dokola: { type: 'boolean' },
      chyba: { type: 'boolean' }, zapomen: { type: 'boolean' },
    },
  });
  const nazvy = tokens.map((t) => t.kind === 'option' ? t.name : '');
  const rychlost = Number(values.rychlost);
  if (new Set(nazvy).size !== nazvy.length || !adresaServeru(values.url)
    || !/^[123]$/.test(values.pocet) || !/^\d+(\.\d+)?$/.test(values.rychlost) || rychlost < 0.1 || rychlost > 100) {
    throw new Error('Neplatné volby simulátoru.');
  }
  return { ...values, pocet: Number(values.pocet), rychlost };
}

/** Prázdný ani neznámý kód nesmí vybrat náhradní vyšetření. */
export function krokySimulatoru(kod: string): readonly Krok[] {
  return kod && Object.hasOwn(KROKY_VYSETRENI, kod)
    ? KROKY_VYSETRENI[kod as keyof typeof KROKY_VYSETRENI] : [];
}

export const UdajeParovani = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,31}$/),
  token: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
});
type UdajeParovani = z.infer<typeof UdajeParovani>;
const Zaznam = UdajeParovani.extend({
  server: z.string().refine(adresaServeru),
  mac: z.string().regex(/^02:48:55:47:4F:0[123]$/),
});
const Soubor = z.object({ verze: z.literal(2), parovani: z.array(Zaznam) });

/** Starý soubor s klíči podle samotné MAC neumíme přiřadit k žádnému serveru. */
export class TokenySimulatoru {
  private soubor: string;

  constructor(slozka: string, private readonly server: string) {
    if (!adresaServeru(server)) throw new Error('Neplatná adresa Centra.');
    this.soubor = path.join(slozka, '.sim-tokeny.json');
  }

  private cist(): z.infer<typeof Zaznam>[] {
    const stat = fs.lstatSync(this.soubor, { throwIfNoEntry: false });
    if (!stat) return [];
    if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('Neplatný soubor párování.');
    const obsah = fs.readFileSync(this.soubor, 'utf8');
    try {
      const data = Soubor.safeParse(JSON.parse(obsah));
      return data.success ? data.data.parovani : [];
    } catch { return []; }
  }

  pro(mac: string): UdajeParovani | undefined {
    const shody = this.cist().filter((p) => p.server === this.server && p.mac === mac);
    if (shody.length === 1) return { id: shody[0].id, token: shody[0].token };
  }

  /** Bez údajů zruší párování pro danou MAC, bez MAC všechna párování zvoleného serveru. */
  ulozit(mac?: string, udaje?: UdajeParovani) {
    const puvodni = this.cist();
    const parovani = puvodni.filter((p) => p.server !== this.server || (mac && p.mac !== mac));
    if (udaje) parovani.push(Zaznam.parse({ ...udaje, server: this.server, mac }));
    else if (puvodni.length === parovani.length) return;

    fs.mkdirSync(path.dirname(this.soubor), { recursive: true, mode: 0o700 });
    const docasny = this.soubor + '.' + process.pid + '.tmp';
    const fd = fs.openSync(docasny, 'wx', 0o600);
    try {
      try { fs.writeFileSync(fd, JSON.stringify({ verze: 2, parovani })); }
      finally { fs.closeSync(fd); }
      fs.renameSync(docasny, this.soubor);
    } finally { fs.rmSync(docasny, { force: true }); }
  }
}

/** Port i hostitel musí být stejné jako při hello. Přijímáme jen cestu skladu firmwaru. */
export function adresaOta(server: string, url: unknown): url is string {
  if (!adresaServeru(server) || typeof url !== 'string') return false;
  const zacatek = server.slice(0, -WS_PATH.length).replace(/^ws/, 'http') + '/ota/';
  return url.startsWith(zacatek) && /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}\.bin$/.test(url.slice(zacatek.length));
}

/** Simulace pouze počítá bajty. Obsah nespouští ani neukládá. */
export async function stahnoutOta(server: string, url: string, token: string, spojeni: AbortSignal) {
  if (!adresaOta(server, url) || !token) throw new Error('Neplatná žádost o aktualizaci.');
  const odpoved = await fetch(url, {
    headers: { 'X-Hugo-Token': token },
    redirect: 'error',
    signal: AbortSignal.any([spojeni, AbortSignal.timeout(30_000)]),
  });
  if (odpoved.status !== 200 || !odpoved.body) {
    await odpoved.body?.cancel();
    throw new Error('Stažení se nezdařilo.');
  }
  let bajty = 0;
  const cteni = odpoved.body.getReader();
  try {
    for (;;) {
      const { done, value } = await cteni.read();
      if (done) break;
      bajty += value.byteLength;
      if (bajty > 3 * 1024 * 1024) throw new Error('Soubor je příliš velký.');
    }
  } finally { await cteni.cancel(); }
  if (!bajty) throw new Error('Soubor je prázdný.');
  return bajty;
}
