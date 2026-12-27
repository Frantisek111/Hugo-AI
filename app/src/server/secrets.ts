import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'dotenv';
import {
  maskSecret, PEVNE_TAJNE, wifiPassEnvKey, type Settings, type StavTajne, type TajnaHodnota, type WifiProfil,
} from '../shared/schema.js';
import { wifiProExport } from '../shared/wifi.js';
import { ENV_FILE } from './paths.js';
import { proSluzby } from './podminky.js';
import { writeAtomic } from './storage/atomic.js';

function readEnv(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

export function readSecrets(file = ENV_FILE): Record<string, string | undefined> {
  return { ...process.env, ...parse(readEnv(file)) };
}

export function getSecret(key: string): string {
  return proSluzby(readSecrets())[key] ?? '';
}

export function profilyTajnych(settings: Settings): Map<string, WifiProfil | null> {
  const profily = new Map<string, WifiProfil | null>();
  for (const klic of PEVNE_TAJNE) profily.set(klic, null);
  for (const { nazev } of settings.wifi_profily) {
    const wifi = wifiProExport(nazev, settings.wifi_profily);
    if (wifi.stav === 'vybrany') profily.set(wifi.klic, wifi.profil);
  }
  return profily;
}

export function secretKeys(settings: Settings): string[] {
  return [...profilyTajnych(settings).keys()];
}

const klicRevize = randomBytes(32);

export function stavTajne(klic: string, hodnota: string | undefined, profil: WifiProfil | null): StavTajne {
  const revize = createHmac('sha256', klicRevize)
    .update(JSON.stringify([klic, hodnota ?? '', profil?.nazev, profil?.ssid]))
    .digest('hex');
  return { klic, nastaveno: !!hodnota, maska: hodnota ? '•••••' : '', revize, profil };
}

/** Zrušení profilu ponechá heslo na místě. Existující heslo nelze přiřadit nové síti ani vyřešením kolize. */
export function zachovanaHesla(pred: WifiProfil[], po: WifiProfil[], tajne: Record<string, string | undefined>): boolean {
  const vazby = (profily: WifiProfil[]) => {
    const podleKlice = new Map<string, string[]>();
    for (const { nazev, ssid } of profily) {
      const klic = wifiPassEnvKey(nazev);
      if (!tajne[klic]) continue;
      const site = podleKlice.get(klic) ?? [];
      site.push(JSON.stringify([nazev, ssid]));
      podleKlice.set(klic, site);
    }
    return podleKlice;
  };
  const puvodni = vazby(pred);
  for (const [klic, site] of vazby(po)) {
    if (!isDeepStrictEqual(puvodni.get(klic)?.sort(), site.sort())) return false;
  }
  return true;
}

export function describeSecret(klic: string, value: string | undefined): TajnaHodnota {
  let maska = '';
  if (value) {
    if (klic.endsWith('_API_KEY')) maska = maskSecret(value);
    else if (klic.endsWith('_PIN') || value.length < 5) maska = '•••••';
    else maska = '•••••' + value.slice(-2);
  }
  return { klic, nastaveno: Boolean(value), maska };
}

function encodeValue(value: string): string | undefined {
  if (/[\r\n\0]/.test(value) || Buffer.from(value, 'utf8').toString('utf8') !== value) return undefined;
  return ["'", '"', '`'].map((quote) => `${quote}${value}${quote}`).find((encoded) => parse(`VALUE=${encoded}`).VALUE === value);
}

export class ZmenaTajnych extends Error {}

export function writeSecret(key: string, value: string, file = ENV_FILE, overit?: (pred: string) => void): boolean {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) return false;
  const oldText = readEnv(file);
  const puvodni = parse(oldText);
  // Stejná přednost souboru před prostředím jako při čtení přehledu.
  const overitHodnotu = () => overit?.(puvodni[key] ?? process.env[key] ?? '');
  overitHodnotu();
  const encoded = encodeValue(value);
  if (encoded === undefined) return false;
  const newline = oldText.includes('\r\n') ? '\r\n' : '\n';
  // Stejný tvar přiřazení jako v dotenv, včetně export, uvozovek a komentářů.
  const assignment = /^([ \t]*(?:export[ \t]+)?([\w.-]+)(?:[ \t]*=[ \t]*|:[ \t]+))(?:(?:'(?:\\'|[^'])*'|"(?:\\"|[^"])*"|`(?:\\`|[^`])*`)|[^#\r\n]*?)([ \t]*(?:#[^\r\n]*)?)(?=\r?$)/gm;
  let replaced = false;
  let text = oldText.replace(assignment, (line, prefix: string, name: string, suffix: string) => {
    if (name !== key) return line;
    replaced = true;
    return `${prefix}${encoded}${suffix}`;
  });
  if (!replaced) {
    if (text && !text.endsWith('\n')) text += newline;
    text += `${key}=${encoded}${newline}`;
  }
  // Nejednoznačné uvozovky ani víceřádkový zápis nesmějí změnit jinou položku.
  if (!isDeepStrictEqual({ ...parse(text) }, { ...puvodni, [key]: value })) return false;
  if (text !== oldText) writeAtomic(file, text, () => {
    overitHodnotu();
    if (readEnv(file) !== oldText) throw new ZmenaTajnych('Soubor se mezitím změnil.');
  });
  if (file === ENV_FILE) process.env[key] = value;
  return true;
}
