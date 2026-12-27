/** Pomůcky pro testy fáze 2: falešné jádro (storage, SSE, historie, tajemství) v dočasné složce. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Device, nextDeviceId, Settings } from '../../shared/schema.js';
import type { FirmwareUdalost, Klasifikace } from '../../shared/udalosti.js';
import { heuristika, type Klasifikator } from '../ai/klasifikator.js';
import type { KratceNaPozadi } from '../alerts/engine.js';
import type { Jadro, KlicTajemstvi } from './jadro.js';
import { vytvorFazi2 } from './faze2.js';

export const START = Date.parse('2026-11-27T10:00:00.000Z');

const VYCHOZI = {
  CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: 'odber', VOICE_ID: 'hlas', TTS_MODEL: 'eleven_flash_v2_5', VOICE_SPEED: 0.95,
  LLM_MODEL: 'claude-haiku-5-5', STT_MODEL: 'scribe_v2', DEFAULT_VOLUME: 75, MIC_GAIN_DB: 36, PA_ACTIVE_LEVEL: 1,
  MIC_USE_3_4: 0, LED_BRIGHTNESS: 70, AUTO_START: 1, NUDGE_AFTER_MS: 7000, MAX_NUDGES: 5, NO_SPEECH_TIMEOUT_MS: 8000,
  SILENCE_END_MS: 1600, MAX_RECORD_SEC: 20, SHORT_UTT_EXTRA_MS: 700, BARGE_IN: 1, BARGE_FACTOR: 2.2, BARGE_MIN_RMS: 700,
  BARGE_MS: 260, SONIOX_MODEL: 'stt-rt-v6', SONIOX_SENSITIVITY: -0.3, SONIOX_MAX_END_MS: 2000,
} as const;

export function testovaciZarizeni(id: string, navic: Partial<Device> = {}): Device {
  return Device.parse({
    ...VYCHOZI, id, nazev: 'Medvídek Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 12', poznamka: '', stav: 'offline',
    aktivita: 'klid', baterie: 50, firmware_verze: '', posledni_aktivita: '', wifi_profil: '', pamet: [],
    CHILD_NAME: 'Ema', CHILD_AGE: '6', ...navic,
  });
}

export function testovaciFaze2(volby: {
  klasifikator?: Klasifikator; tajne?: Partial<Record<KlicTajemstvi, string>>; dir?: string; kratceNaPozadi?: KratceNaPozadi;
} = {}) {
  const dir = volby.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-faze2-'));
  const hodiny = { ted: START };
  const zarizeni = new Map([['hugo-01', testovaciZarizeni('hugo-01')], ['hugo-02', testovaciZarizeni('hugo-02', { nazev: 'Medvídek Fanda' })]]);
  const nastaveni = Settings.parse({
    oddeleni: [], wifi_profily: [], hlasy: [], vychozi: VYCHOZI, firmware_slozka: 'x',
  });
  const tajne: Partial<Record<KlicTajemstvi, string>> = { ...volby.tajne };
  const posluchaci = new Set<() => void>();
  const sse: { event: string; data: any }[] = [];
  const historie: { zarizeni: string; pole: string; stara: unknown; nova: unknown }[] = [];
  const fakta: [string, string][] = [];
  const zmeny = { pocet: 0 };
  const push: { url: string; telo: string; hlavicky: Record<string, string> }[] = [];
  const sit = { odpoved: 200 };

  const jadro: Jadro = {
    getDevice: (id) => zarizeni.get(id),
    getSettings: () => nastaveni,
    pridatFakt: (id, fakt) => { fakta.push([id, fakt]); },
    notifyChange: () => { zmeny.pocet++; posluchaci.forEach((f) => f()); },
    onChange: (f) => { posluchaci.add(f); return () => { posluchaci.delete(f); }; },
    seznamZarizeni: () => [...zarizeni.values()],
    pridejZarizeni: (z) => {
      const d = testovaciZarizeni(nextDeviceId([...zarizeni.keys()]), { ...z, CHILD_NAME: '', CHILD_AGE: '' });
      zarizeni.set(d.id, d);
      jadro.notifyChange();
      return d;
    },
    upravZarizeni: (id, zmena) => {
      const pred = zarizeni.get(id)!;
      const d = Device.parse({ ...pred, ...(typeof zmena === 'function' ? zmena(pred) : zmena) });
      zarizeni.set(id, d);
      jadro.notifyChange();
      return d;
    },
    smazatPamet: (id) => { jadro.upravZarizeni(id, { pamet: [] }); },
    publishSse: (event, data) => { sse.push({ event, data: structuredClone(data) }); },
    appendHistory: (c) => { historie.push(...c); },
    getSecret: (k) => tajne[k] ?? '',
  };
  const klasifikator: Klasifikator = volby.klasifikator ?? (async (v): Promise<Klasifikace> => heuristika(v));
  const fetchPush = (async (url: unknown, init?: RequestInit) => {
    push.push({ url: String(url), telo: String(init?.body), hlavicky: { ...(init?.headers as Record<string, string>) } });
    return new Response('', { status: sit.odpoved });
  }) as unknown as typeof fetch;
  const f2 = vytvorFazi2({ dataDir: dir, jadro, klasifikator, now: () => hodiny.ted, fetch: fetchPush, kratceNaPozadi: volby.kratceNaPozadi });
  return { f2, dir, hodiny, zarizeni, nastaveni, tajne, sse, historie, fakta, zmeny, push, sit, jadro };
}

export type TestovaciFaze2 = ReturnType<typeof testovaciFaze2>;

let dalsiSeq = 0;
type Telo<T = FirmwareUdalost> = T extends FirmwareUdalost ? Omit<T, 'seq' | 'boot' | 'uptime_ms' | 'ts'> : never;

/** Událost, jak ji pošle medvídek; ts = čas testovacích hodin, pokud neřekneš jinak. */
export function udalost(telo: Telo, ted: number, navic: Partial<{ seq: number; boot: number; uptime_ms: number; ts: number }> = {}) {
  return { seq: dalsiSeq++, boot: 4242, uptime_ms: 1000, ts: ted, ...navic, ...telo };
}

export const davka = (...udalosti: unknown[]) => ({ odeslano_uptime_ms: 5000, udalosti });

/** Projde všechny soubory v datové složce a vrátí jejich obsah (pro kontrolu, co zůstalo na disku). */
export function obsahDisku(dir: string): string {
  if (!fs.existsSync(dir)) return '';
  return fs.readdirSync(dir, { withFileTypes: true })
    .map((e) => (e.isDirectory() ? obsahDisku(path.join(dir, e.name)) : fs.readFileSync(path.join(dir, e.name), 'utf8')))
    .join('\n');
}
