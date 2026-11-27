import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { Uroven, type PasOddeleni, type UlozenaUdalost, type Upozorneni } from '../shared/udalosti.js';
import { DATA_DIR } from './paths.js';
import { writeAtomic } from './storage/atomic.js';

const daily = z.object({
  celkovy_cas_s: z.number().nonnegative(),
  soucet_odezvy_ms: z.number().nonnegative(),
  vzorky_odezvy: z.number().nonnegative(),
  navstevy: z.record(z.literal(true)),
  upozorneni: z.record(Uroven),
});
type Daily = z.infer<typeof daily>;

export function denUdalosti(cas = new Date().toISOString()): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(cas)) return cas;
  const time = new Date(cas);
  if (!Number.isFinite(time.getTime())) throw new RangeError('Neplatný čas události.');
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export class Statistiky {
  constructor(private readonly folder = path.join(DATA_DIR, 'statistiky')) {}

  private file(den: string) {
    return path.join(this.folder, `${denUdalosti(den)}.json`);
  }

  private read(den: string): Daily {
    try {
      return daily.parse(JSON.parse(readFileSync(this.file(den), 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return { celkovy_cas_s: 0, soucet_odezvy_ms: 0, vzorky_odezvy: 0, navstevy: {}, upozorneni: {} };
    }
  }

  private save(den: string, state: Daily): void {
    mkdirSync(this.folder, { recursive: true });
    writeAtomic(this.file(den), JSON.stringify(state) + '\n');
  }

  zaznamenej(event: UlozenaUdalost, noveDiteSeq = 0): void {
    if (event.typ !== 'rozhovor_start' && event.typ !== 'rozhovor_konec'
      && !(event.typ === 'replika' && event.kdo === 'hugo')) return;

    const den = denUdalosti(event.cas);
    const state = this.read(den);
    if (event.typ === 'rozhovor_start') {
      const visit = digest(`${den}/${event.zarizeni}/${noveDiteSeq}`);
      if (state.navstevy[visit]) return;
      state.navstevy[visit] = true;
    } else if (event.typ === 'rozhovor_konec') {
      state.celkovy_cas_s += event.delka_s;
    } else {
      const measurements = [event.stt_ms, event.claude_ms, event.tts_first_ms];
      if (measurements.every((value) => value === undefined)) return;
      state.soucet_odezvy_ms += (event.stt_ms ?? 0) + (event.claude_ms ?? 0) + (event.tts_first_ms ?? 0);
      state.vzorky_odezvy++;
    }
    this.save(den, state);
  }

  upozorneni(alert: Pick<Upozorneni, 'id' | 'cas' | 'uroven'>): void {
    const den = denUdalosti(alert.cas);
    const state = this.read(den);
    const id = digest(alert.id);
    if (state.upozorneni[id] === alert.uroven) return;
    state.upozorneni[id] = alert.uroven;
    this.save(den, state);
  }

  pas(den: string): PasOddeleni {
    const state = this.read(den);
    const upozorneni = { info: 0, dulezite: 0, nalehave: 0 };
    for (const level of Object.values(state.upozorneni)) upozorneni[level]++;
    return {
      deti: Object.keys(state.navstevy).length,
      celkovy_cas_s: state.celkovy_cas_s,
      upozorneni,
      prumerna_odezva_ms: state.vzorky_odezvy ? Math.round(state.soucet_odezvy_ms / state.vzorky_odezvy) : null,
    };
  }
}

export const statistiky = new Statistiky();
export const zaznamenej = (event: UlozenaUdalost, noveDiteSeq?: number) => statistiky.zaznamenej(event, noveDiteSeq);
export const zaznamenejUpozorneni = (alert: Pick<Upozorneni, 'id' | 'cas' | 'uroven'>) => statistiky.upozorneni(alert);
