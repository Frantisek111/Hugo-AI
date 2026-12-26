/**
 * Záznam činností (FÁZE 4): data/audit.jsonl, jeden ZaznamCinnosti na řádek, jen append.
 * Nezapisovat hesla, PINy, tokeny ani údaje dítěte. Skrytí při čtení nemění původní záznamy.
 * Starší soubory a zálohy mohou obsahovat údaje pacientů. Při nasazení omezit přístup
 * k datům na účet služby a pověřené správce, včetně kopií pro obnovu.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { fieldByKey } from '../shared/fields.js';
import { AKCE, type ZaznamCinnosti } from '../shared/ucty.js';
import { csvTabulka } from './csv.js';
import { DATA_DIR } from './paths.js';

export const AUDIT_SOUBOR = path.join(DATA_DIR, 'audit.jsonl');

export function zapsatCinnost(z: Omit<ZaznamCinnosti, 'cas'>, soubor = AUDIT_SOUBOR): ZaznamCinnosti {
  const zaznam: ZaznamCinnosti = { cas: new Date().toISOString(), ...z };
  appendFileSync(soubor, `${JSON.stringify(zaznam)}\n`, { encoding: 'utf8', mode: 0o600 });
  return zaznam;
}

export interface FiltrCinnosti { od?: string; do?: string; uzivatel?: string }

// JSONL může pocházet ze starší verze. Do odpovědi patří jen pole veřejného záznamu,
// včetně povolených polí uvnitř uživatele.
const Radek = z.object({
  cas: z.string().datetime({ offset: true }),
  uzivatel: z.object({ id: z.string(), jmeno: z.string() }).nullable(),
  akce: z.enum(AKCE),
  popis: z.string(),
  zarizeni: z.string().optional(),
  reakce_s: z.number().finite().nonnegative().optional(),
});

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
    case 'heslo_reset':
      return popis.replace(/^Reset hesla:/, 'Obnovení hesla:');
    case 'iris_seed':
      return popis.replace(/^Demo data /, 'Ukázková data ');
    default:
      return popis;
  }
}

/** Nejnovější první, max `limit`. Poškozené řádky se přeskočí. */
export function nacistCinnosti(filtr: FiltrCinnosti = {}, limit = 5000, soubor = AUDIT_SOUBOR): ZaznamCinnosti[] {
  let text = '';
  try {
    text = readFileSync(soubor, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e; // nedostupný soubor nesmí vypadat jako prázdný záznam
  }
  const out: ZaznamCinnosti[] = [];
  const radky = text.split('\n');
  for (let i = radky.length - 1; i >= 0 && out.length < limit; i--) {
    if (!radky[i]) continue;
    let radek: unknown;
    try { radek = JSON.parse(radky[i]); } catch { continue; }
    const parsed = Radek.safeParse(radek);
    if (!parsed.success) continue;
    const z = parsed.data;
    if (filtr.od && z.cas < filtr.od) continue;
    if (filtr.do && z.cas > filtr.do) continue;
    if (filtr.uzivatel && z.uzivatel?.id !== filtr.uzivatel) continue;
    out.push({ ...z, popis: verejnyPopis(z) });
  }
  return out;
}

/** Některé tabulkové procesory při importu přeskočí mezery a neviditelné znaky.
 * Uvozovky, oddělovače a konce řádků řeší společná csvTabulka. */
function bezVzorce(hodnota: string | number) {
  return typeof hodnota === 'string' && /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(hodnota) ? `'${hodnota}` : hodnota;
}

/** CSV pro Excel: UTF-8 s BOM, středník, CRLF. */
export function cinnostiCsv(zaznamy: ZaznamCinnosti[]): string {
  return csvTabulka(
    ['Čas', 'Uživatel', 'Akce', 'Popis', 'Medvídek', 'Reakce (s)'],
    zaznamy.map((z) => [z.cas, z.uzivatel?.jmeno ?? '', z.akce, verejnyPopis(z), z.zarizeni ?? '', z.reakce_s ?? ''].map(bezVzorce)),
  );
}
