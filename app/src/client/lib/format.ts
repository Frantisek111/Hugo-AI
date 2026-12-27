/** České formátování času a čísel pro UI. */
import { datumText, datumUdalosti } from './termin';

const rtf = new Intl.RelativeTimeFormat('cs-CZ', { numeric: 'auto' });

/** "před 3 minutami", "včera", "právě teď". Prázdný čas = "nikdy". */
export function relativniCas(iso: string, now: number = Date.now()): string {
  if (!iso) return 'Zatím nikdy';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'Neznámý čas';
  const s = Math.round((t - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return 'Právě teď';
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86400), 'day');
}

function hodiny(d: Date): string {
  return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

function datumSHodinami(iso: string, seSekundami: boolean): string {
  const d = datumUdalosti(iso);
  if (!d) return '';
  const datum = datumText(d, true);
  if (iso.length === 10) return datum;
  return datum + ' ' + hodiny(d).slice(0, seSekundami ? 8 : 5);
}

export function datumCas(iso: string): string {
  return datumSHodinami(iso, true) || 'Neznámý čas';
}

export function datumCasKratce(iso: string): string {
  return datumSHodinami(iso, false) || '—';
}

export function jenCas(iso: string): string {
  const d = datumUdalosti(iso);
  return d && iso.length > 10 ? hodiny(d) : '';
}

let dlouhe: Intl.DateTimeFormat | undefined;

/** "pátek 27. listopadu 2026" */
export function dlouheDatum(iso: string): string {
  const d = datumUdalosti(iso);
  if (!d) return 'Neznámé datum';
  try {
    if (!dlouhe) {
      // V polích UTC už je pražské datum. Další posun by mohl změnit den.
      const format = new Intl.DateTimeFormat('cs-CZ', {
        timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
      });
      const { timeZone, locale } = format.resolvedOptions();
      if (timeZone !== 'UTC' || !locale.startsWith('cs')) return datumText(d, true);
      dlouhe = format;
    }
    return dlouhe.format(d);
  } catch {
    return datumText(d, true);
  }
}

/** Klíč dne pro seskupení na oddělení. */
export function denKlic(iso: string): string {
  return datumUdalosti(iso)?.toISOString().slice(0, 10) ?? '';
}

/** Záznam FHIR může uvádět jen rok nebo měsíc. Chybějící den nedoplňujeme. */
export function datumHistorie(iso: string): string {
  if (typeof iso !== 'string') return '';
  const cast = /^(\d{4})(?:-(0[1-9]|1[0-2]))?$/.exec(iso);
  if (cast && cast[1] !== '0000') return cast[2] ? Number(cast[2]) + '/' + cast[1] : cast[1];
  const d = datumUdalosti(iso);
  return d ? datumText(d, true) : '';
}

/** Slovo podle počtu: sklonuj(1,'dítě','děti','dětí') */
export function sklonuj(n: number, jedna: string, dve: string, pet: string): string {
  if (n === 1) return jedna;
  if (n >= 2 && n <= 4) return dve;
  return pet;
}
