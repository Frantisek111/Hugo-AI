import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import { maskSecret, PEVNE_TAJNE, wifiPassEnvKey, type Settings, type TajnaHodnota } from '../shared/schema.js';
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

export function secretKeys(settings: Settings): string[] {
  return [...new Set([...PEVNE_TAJNE, ...settings.wifi_profily.map((profile) => wifiPassEnvKey(profile.nazev))])];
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
  if (/[\r\n\0]/.test(value)) return undefined;
  return ["'", '"', '`'].map((quote) => `${quote}${value}${quote}`).find((encoded) => parse(`VALUE=${encoded}`).VALUE === value);
}

export function writeSecret(key: string, value: string, file = ENV_FILE): boolean {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) return false;
  const encoded = encodeValue(value);
  if (encoded === undefined) return false;
  const oldText = readEnv(file);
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
  if (text !== oldText) writeAtomic(file, text, () => {
    if (readEnv(file) !== oldText) throw new Error('Soubor .env se mezitím změnil.');
  });
  if (file === ENV_FILE) process.env[key] = value;
  return true;
}
