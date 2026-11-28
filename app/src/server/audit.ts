/**
 * Záznam činností (FÁZE 4): data/audit.jsonl, jeden ZaznamCinnosti na řádek, jen append.
 * Zapisují: účty (přihlášení, uživatelé), vydat/vrátit, přivolání (Jdu tam, Vyřešeno), nastavení, párování, OTA.
 * Nikdy sem nepatří hesla, PINy, tokeny ani slova dítěte; jméno dítěte jen u vydat/vrátit (správce to potřebuje dohledat).
 */
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ZaznamCinnosti } from '../shared/ucty.js';
import { DATA_DIR } from './paths.js';

export const AUDIT_SOUBOR = path.join(DATA_DIR, 'audit.jsonl');

export function zapsatCinnost(z: Omit<ZaznamCinnosti, 'cas'>, soubor = AUDIT_SOUBOR): ZaznamCinnosti {
  const zaznam: ZaznamCinnosti = { cas: new Date().toISOString(), ...z };
  appendFileSync(soubor, `${JSON.stringify(zaznam)}\n`, { encoding: 'utf8', mode: 0o600 });
  return zaznam;
}

export interface FiltrCinnosti { od?: string; do?: string; uzivatel?: string }

/** Nejnovější první, max `limit`. Poškozené řádky se přeskočí. */
export function nacistCinnosti(filtr: FiltrCinnosti = {}, limit = 5000, soubor = AUDIT_SOUBOR): ZaznamCinnosti[] {
  let text = '';
  try { text = readFileSync(soubor, 'utf8'); } catch { return []; }
  const out: ZaznamCinnosti[] = [];
  const radky = text.split('\n');
  for (let i = radky.length - 1; i >= 0 && out.length < limit; i--) {
    if (!radky[i]) continue;
    let z: ZaznamCinnosti;
    try { z = JSON.parse(radky[i]); } catch { continue; }
    if (filtr.od && z.cas < filtr.od) continue;
    if (filtr.do && z.cas > filtr.do) continue;
    if (filtr.uzivatel && z.uzivatel?.id !== filtr.uzivatel) continue;
    out.push(z);
  }
  return out;
}

/** CSV pro Excel: UTF-8 s BOM, středník, CRLF. */
export function cinnostiCsv(zaznamy: ZaznamCinnosti[]): string {
  const q = (v: unknown) => {
    let s = v == null ? '' : String(v);
    // ochrana proti vložení vzorce v Excelu (=, +, -, @, tabulátor, CR na začátku buňky)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const hlavicka = ['Čas', 'Uživatel', 'Akce', 'Popis', 'Medvídek', 'Reakce (s)'];
  const radky = zaznamy.map((z) => [z.cas, z.uzivatel?.jmeno ?? '', z.akce, z.popis, z.zarizeni ?? '', z.reakce_s ?? ''].map(q).join(';'));
  return `﻿${[hlavicka.join(';'), ...radky].join('\r\n')}\r\n`;
}
