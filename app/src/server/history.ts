import { appendFileSync, readFileSync } from 'node:fs';
import type { HistoryEntry } from '../shared/schema.js';
import { HISTORIE_LOG } from './paths.js';

type Change = Omit<HistoryEntry, 'cas' | 'stara' | 'nova'> & { stara: unknown; nova: unknown };

const privateFields = new Set(['CHILD_NAME', 'CHILD_AGE', 'pamet']);
const escapeValue = (value: unknown) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? '';
  return text.replace(/[\\|→\r\n]/g, (char) => ({ '\\': '\\\\', '|': '\\p', '→': '\\a', '\r': '\\r', '\n': '\\n' })[char]!);
};
const unescapeValue = (value: string) =>
  value.replace(/\\([\\parn])/g, (_, char: string) => ({ '\\': '\\', p: '|', a: '→', r: '\r', n: '\n' })[char]!);

export function appendHistory(changes: Change[], file = HISTORIE_LOG): void {
  if (!changes.length) return;
  const cas = new Date().toISOString();
  const lines = changes.map(({ zarizeni, pole, stara, nova }) => {
    if (privateFields.has(pole.split('.').at(-1)!)) stara = nova = '***';
    return `${cas} | ${escapeValue(zarizeni)} | ${escapeValue(pole)} | ${escapeValue(stara)} → ${escapeValue(nova)}\n`;
  });
  appendFileSync(file, lines.join(''), { encoding: 'utf8', mode: 0o600 });
}

export function readHistory(onlyDevice?: string, file = HISTORIE_LOG, smi?: (zarizeni: string) => boolean): HistoryEntry[] {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  const entries: HistoryEntry[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0 && entries.length < 500; i--) {
    const match = /^([^|]+?) \| (.*?) \| (.*?) \| (.*?) → (.*)$/.exec(lines[i]);
    if (!match) continue;
    const [, cas, zarizeni, pole, stara, nova] = match.map(unescapeValue);
    if ((!onlyDevice || zarizeni === onlyDevice) && (!smi || smi(zarizeni))) entries.push({ cas, zarizeni, pole, stara, nova });
  }
  return entries;
}
