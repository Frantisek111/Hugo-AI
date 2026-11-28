/**
 * Překlad drátového protokolu (shared/protokol.ts) na tvar událostí, který ukládá a zobrazuje aplikace
 * (shared/udalosti.ts). Dlouhé texty se zkracují, nikdy kvůli nim nezahazujeme celou událost.
 */
import { createHash } from 'node:crypto';
import type { BearZprava } from '../../shared/protokol.js';
import type { FirmwareUdalost } from '../../shared/udalosti.js';

const zkrat = (s: string, max: number) => (s.length > max ? s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '') : s);

/** limity schémat v protokol.ts; delší text by jinak shodil celou zprávu (upozornění by se posílalo donekonečna) */
const LIMITY: Record<string, Record<string, number>> = {
  hello: { fw: 120, ip: 45, id: 40 },
  stav: { stav: 20, fw: 120, faze: 20, jazyk: 8 },
  replika: { text: 4000, preklad: 4000, preklad_dite: 4000 },
  faze: { faze: 20 },
  strach: { faze: 20 },
  souhrn: { text: 2000 },
  chyba: { faze: 20, zprava: 500 },
  pamet: { akce: 20, fakt: 400 },
  rozhovor_konec: { duvod: 30 },
  upozorneni: { popis: 300, citace: 2000 },
  ack: { zprava: 300 },
  ota: { zprava: 300 },
};

export function zkratitPole(zprava: unknown): unknown {
  if (!zprava || typeof zprava !== 'object') return zprava;
  const kopie = { ...(zprava as Record<string, unknown>) };
  const typ = String(kopie.typ);
  for (const [pole, max] of Object.entries(Object.hasOwn(LIMITY, typ) ? LIMITY[typ] : {})) {
    const hodnota = kopie[pole];
    if (typeof hodnota === 'string') kopie[pole] = zkrat(hodnota, max);
  }
  return kopie;
}

export interface Klic { boot: number; seq: number }

/** Stejné (mac, id) upozornění dá stejný klíč, takže opakované odeslání pozná i restartovaný server. */
export function klicUpozorneni(mac: string, id: string): Klic {
  const h = createHash('sha256').update(`${mac}|${id}`).digest();
  return { boot: h.readUInt32BE(0), seq: h.readUInt32BE(4) };
}

const DUVOD_KONCE = new Map([['ticho', 'ticho'], ['chyby', 'chyba']] as const);
const FAZE = new Map([['stt', 'stt'], ['soniox', 'stt'], ['claude', 'llm'], ['llm', 'llm'], ['tts', 'tts'], ['wifi', 'wifi'], ['audio', 'audio']] as const);
const ms = (n: number | undefined) => (n === undefined || n < 0 ? undefined : n);

/** null = zpráva, která do přepisu nepatří (stav, ack, ota, smazání paměti; vyšetření jde do knihy návštěv) */
export function naUdalost(z: BearZprava, klic: Klic): FirmwareUdalost | null {
  const ts = 'ts' in z && typeof z.ts === 'number' && z.ts > 0 ? z.ts * 1000 : 0;
  const zaklad = { ...klic, uptime_ms: 0, ts };
  switch (z.typ) {
    case 'rozhovor_start':
      return { ...zaklad, typ: 'rozhovor_start' };
    case 'rozhovor_konec':
      return {
        ...zaklad, typ: 'rozhovor_konec', delka_s: Math.max(0, z.delka_s), repliky: Math.max(0, z.kol),
        duvod: DUVOD_KONCE.get(z.duvod as 'ticho') ?? 'jine',
      };
    case 'replika':
      return {
        ...zaklad, typ: 'replika', kdo: z.kdo, text: zkrat(z.text, 2000),
        stt_ms: ms(z.stt_ms), claude_ms: ms(z.claude_ms), tts_first_ms: ms(z.tts_ms),
        // jen když přišly: přepis českého dítěte zůstane jako dřív
        ...(z.preklad ? { preklad: zkrat(z.preklad, 2000) } : {}),
        ...(z.preklad_dite ? { preklad_dite: zkrat(z.preklad_dite, 2000) } : {}),
      };
    case 'chyba':
      return { ...zaklad, typ: 'chyba', faze: FAZE.get(z.faze as 'stt') ?? 'jine', zprava: zkrat(z.zprava, 300) };
    case 'pamet':
      return z.akce === 'pridano' ? { ...zaklad, typ: 'pamet', fakt: zkrat(z.fakt, 300) } : null;
    case 'upozorneni':
      return {
        ...zaklad, typ: 'upozorneni', uroven: z.uroven, popis: zkrat(z.popis, 200), citace: zkrat(z.citace, 1000), volat: z.volat,
        ...(z.prosba ? { prosba: true, vzkaz: zkrat(z.vzkaz ?? '', 300) } : {}),
      };
    default:
      return null;
  }
}
