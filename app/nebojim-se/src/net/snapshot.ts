/** Rozhraní rodiče dle app/src/shared/rodic.ts. Stará ukázka má plán a kroky jako řetězce. */
import { postupy } from '../content/procedures';
import { jeObjekt, jeVysetreni } from '../store/obnova';

type Hugo = { online: boolean; cinnost: 'povida' | 'dycha' | 'ceka' };
type Zprava =
  | { typ: 'krok'; krok: string }
  | { typ: 'strach'; hodnota: number; kdy: 'pred' | 'po' | 'behem' }
  | { typ: 'pruvodce'; krok: string; jak: 'vysvetleno' | 'zkouska' }
  | { typ: 'plan'; text: string }
  | ({ typ: 'max' } & Hugo)
  | { typ: 'prosba'; text: string; vyrizeno: boolean }
  | { typ: 'hotovo'; text: string };
export type Udalost = Zprava & { ts?: number };

export interface Pohled {
  stav: 'ceka' | 'probiha' | 'hotovo';
  krok: string | null;
  strachPred: number | null;
  strachPo: number | null;
  plan: string | null;
  pripraveno: string[];
  udalosti: Udalost[];
  max: Hugo | null;
  prosby: { text: string; vyrizeno: boolean; ts?: number }[];
  hotovo: { text: string; ts?: number } | null;
}

export const prazdnyPohled = (): Pohled => ({
  stav: 'ceka', krok: null, strachPred: null, strachPo: null, plan: null,
  pripraveno: [], udalosti: [], max: null, prosby: [], hotovo: null,
});

function krokPro(v: string, krok: unknown): krok is string {
  return typeof krok === 'string' && (jeVysetreni(v) ? postupy[v].kroky.some((k) => k.id === krok)
    : v === 'jine' && ['priprava', 'zakrok', 'hotovo'].includes(krok));
}

function strach(h: unknown) {
  return typeof h === 'number' && Number.isInteger(h) && h >= 0 && h <= 5 ? h : null;
}

function hugo(m: unknown): Hugo | null {
  if (!jeObjekt(m) || typeof m.online !== 'boolean') return null;
  return { online: m.online, cinnost: m.cinnost === 'povida' || m.cinnost === 'dycha' ? m.cinnost : 'ceka' };
}

function plan(p: unknown) {
  const text = jeObjekt(p) ? p.text : p;
  return typeof text === 'string' ? text.trim().slice(0, 200) || null : null;
}

/** Do paměti pustíme jen známá pole povolených událostí. Nepřebíráme celý objekt od serveru. */
export function precistUdalost(u: unknown, v: string): Udalost | null {
  if (!jeObjekt(u)) return null;
  const ts = typeof u.ts === 'number' && Number.isFinite(u.ts) && u.ts > 0 ? u.ts : undefined;
  const { typ, krok, kdy } = u;
  switch (typ) {
    case 'krok':
      return krokPro(v, krok) ? { typ, krok, ts } : null;
    case 'pruvodce':
      if (!krokPro(v, krok) || (u.vysetreni !== undefined && u.vysetreni !== v)) return null;
      return { typ, krok, jak: u.jak === 'zkouska' ? 'zkouska' : 'vysvetleno', ts };
    case 'strach': {
      const hodnota = strach(u.hodnota);
      if (hodnota === null || (kdy !== 'pred' && kdy !== 'po' && kdy !== 'behem')) return null;
      return { typ, kdy, hodnota, ts };
    }
    case 'plan': {
      const text = plan(u.text);
      return text ? { typ, text, ts } : null;
    }
    case 'max': {
      const stav = hugo(u);
      return stav ? { typ, ...stav, ts } : null;
    }
    case 'prosba':
      return typeof u.text === 'string' ? { typ, text: u.text, vyrizeno: u.vyrizeno === true, ts } : null;
    case 'hotovo':
      return { typ, text: typeof u.text === 'string' ? u.text : '', ts };
    default:
      return null;
  }
}

export function poUdalosti(p: Pohled, u: Udalost): Pohled {
  const z = { ...p, udalosti: [...p.udalosti, u].slice(-50) };
  switch (u.typ) {
    case 'krok':
      z.krok = u.krok;
      z.stav = u.krok === 'hotovo' ? 'hotovo' : 'probiha';
      break;
    case 'strach':
      if (u.kdy === 'po') z.strachPo = u.hodnota;
      if (u.kdy === 'pred') z.strachPred = u.hodnota;
      break;
    case 'pruvodce':
      z.pripraveno = [...new Set([...z.pripraveno, u.krok])];
      break;
    case 'plan':
      z.plan = u.text;
      break;
    case 'max':
      z.max = { online: u.online, cinnost: u.cinnost };
      break;
    case 'prosba': {
      const index = z.prosby.findIndex((x) => x.text === u.text && !x.vyrizeno);
      const prosba = { text: u.text, vyrizeno: u.vyrizeno, ts: u.ts };
      z.prosby = index >= 0 ? z.prosby.map((x, i) => i === index ? prosba : x) : [...z.prosby, prosba].slice(-50);
      break;
    }
    case 'hotovo':
      z.stav = 'hotovo';
      z.krok = 'hotovo';
      z.hotovo = { text: u.text, ts: u.ts };
      break;
  }
  return z;
}

export function precistSnimek(s: unknown, v: string): Pohled | null {
  if (!jeObjekt(s) || (s.vysetreni !== undefined && s.vysetreni !== v)) return null;
  if (!['stav', 'krok', 'plan', 'pripraveno', 'udalosti', 'max'].some((k) => k in s)) return null;
  let z = prazdnyPohled();
  for (const data of Array.isArray(s.udalosti) ? s.udalosti.slice(-50) : []) {
    const u = precistUdalost(data, v);
    if (u) z = poUdalosti(z, u);
  }
  // Aktuální hodnoty snímku mají přednost před historií, i když jde o null nebo nulu.
  if (s.stav === 'ceka' || s.stav === 'probiha' || s.stav === 'hotovo') z.stav = s.stav;
  if (z.stav !== 'hotovo') z.hotovo = null;
  if ('krok' in s) z.krok = krokPro(v, s.krok) ? s.krok : null;
  if ('strach_pred' in s) z.strachPred = strach(s.strach_pred);
  if ('strach_po' in s) z.strachPo = strach(s.strach_po);
  if ('plan' in s) z.plan = plan(s.plan);
  if ('max' in s) z.max = hugo(s.max);
  if ('pripraveno' in s) {
    const hodnoty = typeof s.pripraveno === 'string' ? s.pripraveno.split(',').map((x) => x.trim()) : s.pripraveno;
    const kroky = Array.isArray(hodnoty) ? hodnoty.map((x: unknown) => jeObjekt(x) ? x.krok : x) : [];
    z.pripraveno = [...new Set(kroky.filter((k): k is string => krokPro(v, k)))];
  }
  return z;
}
