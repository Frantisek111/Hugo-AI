/**
 * Záznam činností (FÁZE 4): data/audit.jsonl, jeden ZaznamCinnosti na řádek, jen append.
 * Nezapisovat hesla, PINy, tokeny ani údaje dítěte. Skrytí při čtení nemění původní záznamy.
 * Starší soubory a zálohy mohou obsahovat údaje pacientů. Při nasazení omezit přístup
 * k datům na účet služby a pověřené správce, včetně kopií pro obnovu.
 */
import { appendFileSync } from 'node:fs';
import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { fieldByKey } from '../shared/fields.js';
import { LIMIT_ZAZNAMU, ZaznamCinnosti } from '../shared/ucty.js';
import { csvTabulka } from './csv.js';
import { DATA_DIR } from './paths.js';

export const AUDIT_SOUBOR = path.join(DATA_DIR, 'audit.jsonl');

export function zapsatCinnost(z: Omit<ZaznamCinnosti, 'cas'>, soubor = AUDIT_SOUBOR): ZaznamCinnosti {
  const zaznam: ZaznamCinnosti = { cas: new Date().toISOString(), ...z };
  appendFileSync(soubor, `${JSON.stringify(zaznam)}\n`, { encoding: 'utf8', mode: 0o600 });
  return zaznam;
}

export interface FiltrCinnosti { od?: string; do?: string; uzivatel?: string }

const dalsiPole = new Map(Object.entries({
  vychozi: 'Výchozí nastavení', upozorneni: 'Upozornění', wifi_profily: 'Profily Wi-Fi',
  hlasy: 'Hlasy', hlas_oddeleni: 'Hlasy oddělení', brana: 'Brána', firmware_slozka: 'Složka firmwaru',
  jazyk: 'Jazyk', hlas_vlastni: 'Vlastní hlas', pamet: 'Paměť', pas: 'Režim pro děti s PAS',
  mac: 'Adresa MAC', firmware_verze: 'Verze firmwaru', baterie: 'Baterie', aktivita: 'Aktivita', posledni_aktivita: 'Poslední aktivita',
}));

function popisNastaveni(popis: string): string {
  // Pouze známé názvy polí. Hodnoty ani vlastní názvy sítí do výstupu nepatří.
  if (popis.startsWith('Změněn klíč WIFI_PASS_')) return 'Změněno heslo k Wi-Fi';
  const pole = popis.match(/(?:^Změněno nastavení: |: upraveno )([\s\S]*)$/)?.[1];
  if (!pole) return popis;
  const stitky = pole.split(', ').map((k) => fieldByKey(k)?.stitek ?? dalsiPole.get(k) ?? 'Další nastavení');
  return [...new Set(stitky)].join(', ');
}

/** Nesnažíme se dělit staré popisy podle šipek, čárek či závorek. Mohou být i ve jméně.
 * Pro oba výstupy skládáme znovu jen provozní informace. */
function verejnyPopis({ akce, popis, zarizeni, reakce_s }: ZaznamCinnosti): string {
  switch (akce) {
    case 'vydat':
      if (!zarizeni && popis.startsWith('Naplánovaná návštěva')) return 'Naplánovaná návštěva';
      return popis.endsWith(' (z nemocničního systému)') ? 'Medvídek vydán (z nemocničního systému)' : 'Medvídek vydán';
    case 'vratit':
      return !zarizeni && popis === 'Návštěva uzavřena' ? popis : 'Medvídek vrácen';
    case 'jazyk':
      return 'Změněn jazyk medvídka';
    case 'faze':
      return 'Změna kroku vyšetření' + (popis.endsWith(' (nepotvrzeno)') ? ' (nepotvrzeno)' : '');
    case 'jdu_tam':
    case 'vyreseno': {
      // Starší přivolání obsahuje i volný text z umístění medvídka.
      const stav = akce === 'jdu_tam' ? 'převzato' : 'vyřešeno';
      const za = reakce_s === undefined ? '' : ` za ${reakce_s} s`;
      const dodatek = popis.endsWith(' (po eskalaci)') ? ' (po eskalaci)' : popis.endsWith(' (s poznámkou)') ? ' (s poznámkou)' : '';
      const doma = popis.endsWith(`: upozornění z domova ${stav}${za}${dodatek}`) || popis === `Upozornění z domova ${stav}${za}${dodatek}`;
      const co = doma ? 'Upozornění z domova' : 'Upozornění';
      return `${co} ${stav}${za}${dodatek}`;
    }
    case 'nastaveni_zmeneno':
      return popisNastaveni(popis);
    case 'export_zaznamu':
      return /^Export záznamu činností do CSV \(počet řádků \d+\)$/.test(popis) ? popis : 'Export záznamu činností do CSV';
    case 'heslo_reset':
      return popis.replace(/^Reset hesla:/, 'Obnovení hesla:');
    case 'iris_seed':
      return popis.replace(/^Demo data /, 'Ukázková data ');
    default:
      return popis;
  }
}

const BAJTU_V_BLOKU = 8 * 1024;
const MAX_BAJTU_NA_RADEK = 16 * 1024;

/** I krátké čtení může být úspěšné. Chybějící část původního souboru ale nesmí vypadat jako konec výběru. */
async function nacistBlok(soubor: FileHandle, blok: Buffer, od: number, delka: number, signal?: AbortSignal) {
  let hotovo = 0;
  while (hotovo < delka) {
    signal?.throwIfAborted();
    const { bytesRead } = await soubor.read(blok, hotovo, delka - hotovo, od + hotovo);
    signal?.throwIfAborted();
    if (!bytesRead) throw new Error('Záznam činností se během čtení zkrátil.');
    hotovo += bytesRead;
  }
}

/** Od původního konce souboru zpět, nejvýše 5 000 shod. Poškozené a příliš dlouhé řádky přeskočíme. */
export async function nacistCinnosti(
  filtr: FiltrCinnosti = {}, limit = LIMIT_ZAZNAMU, soubor = AUDIT_SOUBOR, signal?: AbortSignal,
): Promise<ZaznamCinnosti[]> {
  signal?.throwIfAborted();
  // Starší řádky mohou mít jiný posun než hranice období nebo postrádat milisekundy.
  const od = filtr.od === undefined ? -Infinity : Date.parse(filtr.od);
  const doCasu = filtr.do === undefined ? Infinity : Date.parse(filtr.do);
  if (!(od <= doCasu)) throw new RangeError('Neplatné období záznamu činností.');
  const out: ZaznamCinnosti[] = [];
  const maximum = Math.min(Math.trunc(limit), LIMIT_ZAZNAMU);
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  function pridat(radek: Buffer) {
    let data: unknown;
    try { data = JSON.parse(utf8.decode(radek)); } catch { return; }
    const parsed = ZaznamCinnosti.safeParse(data);
    if (!parsed.success) return;
    const z = parsed.data;
    const cas = Date.parse(z.cas);
    if (cas < od || cas > doCasu) return;
    if (filtr.uzivatel !== undefined && z.uzivatel?.id !== filtr.uzivatel) return;
    out.push({ ...z, popis: verejnyPopis(z) });
  }

  let log: FileHandle;
  try {
    log = await fs.open(soubor, 'r');
  } catch (e) {
    signal?.throwIfAborted();
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  try {
    signal?.throwIfAborted();
    const stav = await log.stat();
    if (!stav.isFile() || !Number.isSafeInteger(stav.size)) throw new Error('Neplatný soubor záznamu činností.');
    const blok = Buffer.alloc(BAJTU_V_BLOKU);
    const radek = Buffer.alloc(MAX_BAJTU_NA_RADEK);
    let delkaRadku = 0;
    let pozice = stav.size;
    while (pozice > 0 && out.length < maximum) {
      const delka = Math.min(pozice, blok.length);
      pozice -= delka;
      await nacistBlok(log, blok, pozice, delka, signal);
      // Hranice bloku může rozdělit znak. UTF-8 převedeme až po sestavení celého řádku.
      for (let konec = delka; konec > 0 && out.length < maximum;) {
        const oddelovac = blok.lastIndexOf(0x0a, konec - 1);
        delkaRadku += konec - (oddelovac + 1);
        // Příliš dlouhý řádek už jen počítáme do dalšího oddělovače. Jeho části nečteme samostatně.
        if (delkaRadku <= radek.length) blok.copy(radek, radek.length - delkaRadku, oddelovac + 1, konec);
        if (oddelovac < 0 && pozice > 0) break;
        if (delkaRadku > 0 && delkaRadku <= radek.length) pridat(radek.subarray(radek.length - delkaRadku));
        delkaRadku = 0;
        konec = oddelovac;
      }
    }
    signal?.throwIfAborted();
    if ((await log.stat()).size < stav.size) throw new Error('Záznam činností se během čtení zkrátil.');
  } finally {
    await log.close();
  }
  signal?.throwIfAborted();
  return out;
}

/** CSV pro Excel: UTF-8 s BOM, středník, CRLF. */
export function cinnostiCsv(zaznamy: ZaznamCinnosti[]): string {
  return csvTabulka(
    ['Čas', 'Uživatel', 'Akce', 'Popis', 'Medvídek', 'Reakce (s)'],
    zaznamy.map((z) => [z.cas, z.uzivatel?.jmeno ?? '', z.akce, verejnyPopis(z), z.zarizeni ?? '', z.reakce_s ?? '']),
  );
}
