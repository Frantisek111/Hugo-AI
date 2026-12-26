import type { PacientFhir } from '@shared/iris';

const format = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function datumNarozeni(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const den = new Date(iso + 'T00:00:00Z');
  if (!Number.isFinite(den.getTime()) || den.toISOString().slice(0, 10) !== iso) return '';
  return 'nar. ' + format.format(den);
}

/** Vstup je vždy český kalendářní den, nezávislý na jazyku prohlížeče i pásmu telefonu. */
export function ceskeDatum(hodnota: string): string | undefined {
  const shoda = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(hodnota.trim());
  if (!shoda) return;
  const iso = [shoda[3], shoda[2].padStart(2, '0'), shoda[1].padStart(2, '0')].join('-');
  if (datumNarozeni(iso)) return iso;
}

export function jednotkaVeku(vek: number): string {
  return vek === 1 ? 'rok' : vek >= 2 && vek <= 4 ? 'roky' : 'let';
}

export function popisPacienta(p: Pick<PacientFhir, 'vek' | 'narozeni'>): string {
  const vek = p.vek != null ? p.vek + ' ' + jednotkaVeku(p.vek) : '';
  return [vek, datumNarozeni(p.narozeni)].filter(Boolean).join(' · ');
}

export function vysledkyProDotaz<T>(posledni: { dotaz: string; pacienti: T[] } | null, dotaz: string): T[] | null {
  return posledni && posledni.dotaz === dotaz ? posledni.pacienti : null;
}
