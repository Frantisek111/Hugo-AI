/** Termín patří k hodinám oddělení, ať má přístroj nastavené jakékoli pásmo. */
const PASMO = 'Europe/Prague';
const DEN_MS = 86_400_000;
let hodiny: Intl.DateTimeFormat | undefined;

type MoznostiTerminu =
  | { typ: 'bez' }
  | { typ: 'chyba'; pole: 'datum' | 'cas'; zprava: string }
  | { typ: 'jeden'; iso: string }
  | { typ: 'dva'; prvni: string; druhy: string };

// Kalendářní údaje ukládáme do polí UTC kvůli porovnávání dnů. Nejde ještě o okamžik návštěvy.
function kalendar(rok: number, mesic: number, den: number): Date | null {
  const d = new Date(0);
  d.setUTCFullYear(rok, mesic - 1, den);
  return rok > 0 && d.getUTCFullYear() === rok && d.getUTCMonth() === mesic - 1 && d.getUTCDate() === den ? d : null;
}

function prectiDatum(text: string): { datum: Date } | { zprava: string } {
  const den = text.trim();
  const d = /^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})$/.exec(den) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(den);
  if (!d) return { zprava: 'Zadejte den, měsíc a čtyřmístný rok, například 3. 4. 2026.' };
  const datum = kalendar(Number(d[3]), Number(d[2]), Number(d[1]));
  return datum ? { datum } : { zprava: 'Toto datum neexistuje. Zkontrolujte den, měsíc a rok.' };
}

/** Rozpracované datum nechá volající v poli. Jen platný den smí použít jako hranici období. */
export function isoDatum(text: string): string | null {
  const d = prectiDatum(text);
  return 'datum' in d ? d.datum.toISOString().slice(0, 10) : null;
}

function denZIso(iso?: string): Date | null {
  const d = iso && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return d ? kalendar(Number(d[1]), Number(d[2]), Number(d[3])) : null;
}

export function vyberData(text: string, dnes: string | undefined, min: string | undefined, ted: number) {
  const d = prectiDatum(text);
  const vybrany = 'datum' in d ? d.datum : null;
  const minimum = denZIso(min);
  const dnesni = denZIso(dnes) ?? vPraze(ted);
  dnesni?.setUTCHours(0, 0, 0, 0);
  const den = vybrany ?? dnesni;
  const zacatek = minimum && (!den || den < minimum) ? minimum : den;
  return { vybrany, dnesni, minimum, zacatek };
}

function delkaMesice(d: Date) {
  const konec = new Date(d);
  konec.setUTCMonth(d.getUTCMonth() + 1, 0);
  return konec.getUTCDate();
}

const odPondeli = (d: Date) => (d.getUTCDay() + 6) % 7;

/** Mimo daný měsíc zůstanou v prvním a posledním týdnu prázdná políčka. */
export function tydnyMesice(den: Date) {
  const prvni = new Date(den);
  prvni.setUTCDate(1);
  const zacatek = odPondeli(prvni);
  const pocet = delkaMesice(den);
  return Array.from({ length: Math.ceil((zacatek + pocet) / 7) }, (_, tyden) =>
    Array.from({ length: 7 }, (_, sloupec) => {
      const cislo = tyden * 7 + sloupec - zacatek + 1;
      if (cislo < 1 || cislo > pocet) return null;
      const d = new Date(prvni);
      d.setUTCDate(cislo);
      return d;
    }),
  );
}

/** Mění pouze fokus. Při změně měsíce nesmí 31. ledna přeskočit celý únor. */
export function posunDne(den: Date, klavesa: string, shift: boolean, minimum: Date | null): Date | null {
  const cil = new Date(den);
  const posun = (dny: number) => cil.setUTCDate(den.getUTCDate() + dny);
  switch (klavesa) {
    case 'ArrowLeft': posun(-1); break;
    case 'ArrowRight': posun(1); break;
    case 'ArrowUp': posun(-7); break;
    case 'ArrowDown': posun(7); break;
    case 'Home': posun(-odPondeli(den)); break;
    case 'End': posun(6 - odPondeli(den)); break;
    case 'PageUp':
    case 'PageDown': {
      const krok = (klavesa === 'PageUp' ? -1 : 1) * (shift ? 12 : 1);
      cil.setUTCMonth(den.getUTCMonth() + krok, 1);
      cil.setUTCDate(Math.min(den.getUTCDate(), delkaMesice(cil)));
      break;
    }
    default: return null;
  }
  if (minimum && cil < minimum) return minimum;
  if (cil.getUTCFullYear() < 1) return kalendar(1, 1, 1);
  if (cil.getUTCFullYear() > 9999) return kalendar(9999, 12, 31);
  return cil;
}

function vPraze(ms: number): Date | null {
  if (!Number.isFinite(ms)) return null;
  try {
    if (!hodiny) {
      const format = new Intl.DateTimeFormat('cs-CZ', {
        timeZone: PASMO, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
      if (format.resolvedOptions().timeZone !== PASMO) return null;
      hodiny = format;
    }
    const casti = hodiny.formatToParts(ms);
    const cislo = (typ: Intl.DateTimeFormatPartTypes) => Number(casti.find((c) => c.type === typ)?.value);
    const d = kalendar(cislo('year'), cislo('month'), cislo('day'));
    const h = cislo('hour'), m = cislo('minute'), s = cislo('second');
    if (!d || !(h >= 0 && h < 24 && m >= 0 && m < 60 && s >= 0 && s < 60)) return null;
    d.setUTCHours(h, m, s);
    return d;
  } catch {
    // Starý WebView nemusí znát časové pásmo nebo podporovat formatToParts.
    return null;
  }
}

/** Posuny před a po změně času mohou být různé. Každý návrh musí dát přesně původní údaj. */
function okamziky(mistni: Date): number[] | null {
  const cas = mistni.getTime();
  const navrhy = new Set<number>();
  for (const vzorek of [cas - DEN_MS, cas + DEN_MS]) {
    const praha = vPraze(vzorek);
    if (!praha) return null;
    navrhy.add(cas - (praha.getTime() - vzorek));
  }
  const shody: number[] = [];
  for (const navrh of navrhy) {
    const zpet = vPraze(navrh);
    if (!zpet) return null;
    if (zpet.getTime() === cas) shody.push(navrh);
  }
  return shody.sort((a, b) => a - b);
}

export function moznostiTerminu(datum: string, cas: string): MoznostiTerminu {
  const den = datum.trim(), hodina = cas.trim();
  if (!den && !hodina) return { typ: 'bez' };
  if (!den) return { typ: 'chyba', pole: 'datum', zprava: 'Doplňte datum návštěvy.' };
  const d = prectiDatum(den);
  if ('zprava' in d) return { typ: 'chyba', pole: 'datum', zprava: d.zprava };
  const mistni = d.datum;
  if (!hodina) return { typ: 'chyba', pole: 'cas', zprava: 'Doplňte čas návštěvy.' };
  const t = /^(\d{1,2}):?(\d{2})$/.exec(hodina);
  if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) {
    return { typ: 'chyba', pole: 'cas', zprava: 'Zadejte čas od 0:00 do 23:59, například 9:05.' };
  }
  mistni.setUTCHours(Number(t[1]), Number(t[2]));
  const shody = okamziky(mistni);
  if (!shody) return { typ: 'chyba', pole: 'cas', zprava: 'Čas v Praze nelze ověřit. Zkuste jiné zařízení.' };
  if (!shody.length) {
    return { typ: 'chyba', pole: 'cas', zprava: 'Tento čas při přechodu na letní čas neexistuje. Zadejte jiný čas.' };
  }
  const prvni = new Date(shody[0]).toISOString();
  return shody.length === 1 ? { typ: 'jeden', iso: prvni } : { typ: 'dva', prvni, druhy: new Date(shody[1]).toISOString() };
}

export function datumText(d: Date, rok: boolean) {
  const kratce = `${d.getUTCDate()}. ${d.getUTCMonth() + 1}.`;
  return rok ? `${kratce} ${String(d.getUTCFullYear()).padStart(4, '0')}` : kratce;
}

export function datumOddeleni(ted: number, posun: 0 | 1 = 0): string {
  const d = vPraze(ted);
  if (!d) return '';
  d.setUTCDate(d.getUTCDate() + posun);
  return datumText(d, true);
}

/** Pro řazení i zobrazení přijímáme jen okamžiky s uvedeným pásmem. */
export function okamzikNavstevy(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.exec(iso);
  if (!d || !kalendar(Number(d[1]), Number(d[2]), Number(d[3]))) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** Pouze pro zobrazení. Pole UTC nesou kalendář a hodiny oddělení, nikoli čas pro výpočet trvání. */
export function datumUdalosti(iso: string): Date | null {
  if (typeof iso !== 'string' || !iso) return null;
  if (iso.length === 10) return denZIso(iso);
  const ms = okamzikNavstevy(iso);
  if (ms !== null) {
    const d = vPraze(ms);
    return d && d.getUTCFullYear() <= 9999 ? d : null;
  }
  // Starší záznam bez pásma už obsahuje místní hodiny. Přípona Z jen zachová čísla v polích UTC.
  const mistni = okamzikNavstevy(iso + 'Z');
  return mistni === null ? null : new Date(mistni);
}

// Dělíme kalendářní souřadnici, nikoli délku uplynulého dne v Praze.
const cisloDne = (d: Date) => Math.floor(d.getTime() / DEN_MS);

export function denOddeleni(ms: number): number | null {
  const d = vPraze(ms);
  return d && cisloDne(d);
}

export function popisTerminu(iso: string | null | undefined, ted: number) {
  const ms = okamzikNavstevy(iso);
  if (ms === null) return null;
  const d = vPraze(ms), dnes = vPraze(ted);
  if (!d || !dnes) return null;
  const shody = okamziky(d);
  if (!shody?.length) return null;
  const rozdil = cisloDne(d) - cisloDne(dnes);
  const den = rozdil === 0 ? 'Dnes' : rozdil === 1 ? 'Zítra' : rozdil === -1 ? 'Včera' : datumText(d, true);
  const kratkeDatum = rozdil === 0 ? '' : datumText(d, d.getUTCFullYear() !== dnes.getUTCFullYear());
  const cas = [d.getUTCHours(), d.getUTCMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  const pasmo = shody.length === 2 ? (ms < shody[1] ? 'letní čas' : 'zimní čas') : undefined;
  return { den, kratkeDatum, cas, pasmo };
}
