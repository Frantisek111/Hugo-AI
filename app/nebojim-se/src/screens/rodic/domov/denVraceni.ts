import type { StavMedvidkaDomov } from '../../../net/domovTypy';

/** Domluvený den patří oddělení. Z okamžiku konce zápůjčky ho telefon nemůže odvodit. */
export function denVraceni(z: StavMedvidkaDomov['zapujcka']): string | null {
  const datum = z.den === undefined ? z.do : z.den;
  if (typeof datum !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(datum)) return null;

  const [rok, mesic, den] = datum.split('-').map(Number);
  if (rok < 1 || mesic < 1 || mesic > 12 || den < 1) return null;
  const prestupny = rok % 4 === 0 && (rok % 100 !== 0 || rok % 400 === 0);
  const dny = [31, prestupny ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (den > dny[mesic - 1]) return null;
  return `${den}. ${mesic}. ${datum.slice(0, 4)}`;
}
