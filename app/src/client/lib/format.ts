/** České formátování času a čísel pro UI. */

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

export function datumCas(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function jenCas(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** "pátek 27. listopadu 2026" */
export function dlouheDatum(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** Klíč dne pro seskupení: "2026-11-27" v místním čase. */
export function denKlic(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Slovo podle počtu: sklonuj(1,'dítě','děti','dětí') */
export function sklonuj(n: number, jedna: string, dve: string, pet: string): string {
  if (n === 1) return jedna;
  if (n >= 2 && n <= 4) return dve;
  return pet;
}
