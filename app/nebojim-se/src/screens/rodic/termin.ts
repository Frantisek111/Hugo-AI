/** Termín i zprávy z návštěvy se řídí hodinami na oddělení, ať je telefon kdekoli. */
const pasmo = 'Europe/Prague';
export const casNedostupny = 'Čas v nemocnici nelze zobrazit';
let format: Intl.DateTimeFormat | undefined;

function naOddeleni(ms: number) {
  if (!Number.isFinite(ms)) return null;
  try {
    if (!format) {
      const hodiny = new Intl.DateTimeFormat('cs-CZ', {
        timeZone: pasmo, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
        day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
      });
      const nastaveni = hodiny.resolvedOptions();
      if (nastaveni.timeZone !== pasmo || nastaveni.hourCycle !== 'h23') return null;
      format = hodiny;
    }
    const casti = format.formatToParts(ms);
    const cislo = (typ: string) => Number(casti.find((c) => c.type === typ)?.value);
    const den = cislo('day'), mesic = cislo('month'), rok = cislo('year');
    const hodina = cislo('hour'), minuta = cislo('minute');
    if (!(den > 0 && mesic > 0 && rok > 0 && hodina >= 0 && hodina < 24 && minuta >= 0 && minuta < 60)) return null;
    const cas = String(hodina).padStart(2, '0') + ':' + String(minuta).padStart(2, '0');
    return { cas, termin: `${den}. ${mesic}. ${String(rok).padStart(4, '0')} v ${cas}` };
  } catch {
    // Starší telefon nemusí znát časové pásmo nebo podporovat formatToParts.
    return null;
  }
}

/** Ověříme i kalendářní den před odečtením posunu. Date jinak převede 31. duben na květen. */
function okamzik(iso: string) {
  const shoda = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::([0-5]\d)(?:\.\d+)?)?(?:Z|([+-])(\d{2}):?(\d{2}))$/.exec(iso);
  if (!shoda) return null;
  const [, rok, mesic, den, hodina, minuta, sekunda = '0', znamenko, h = '0', m = '0'] = shoda;
  if (+rok < 1 || +mesic < 1 || +mesic > 12 || +hodina > 23 || +minuta > 59 || +h > 23 || +m > 59) return null;
  const datum = new Date(0);
  datum.setUTCFullYear(+rok, +mesic - 1, +den);
  if (datum.getUTCDate() !== +den) return null;
  datum.setUTCHours(+hodina, +minuta, +sekunda);
  const posun = (znamenko === '-' ? -1 : 1) * (Number(h) * 60 + Number(m));
  return datum.getTime() - posun * 60_000;
}

export function hodinaNaOddeleni(ms: number): string {
  return naOddeleni(ms)?.cas ?? casNedostupny;
}

export function terminNavstevy(iso?: string): string | null {
  if (!iso) return null;
  if (/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(iso)) return iso;
  const ms = okamzik(iso);
  if (ms === null) return null;
  const termin = naOddeleni(ms)?.termin;
  if (!termin) return casNedostupny;

  // Stejný údaj na hodinách i o hodinu později či dříve odlišuje oba podzimní termíny.
  if (naOddeleni(ms + 3_600_000)?.termin === termin) return termin + ' (letní čas)';
  if (naOddeleni(ms - 3_600_000)?.termin === termin) return termin + ' (zimní čas)';
  return termin;
}
