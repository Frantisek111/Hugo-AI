/** Starší uložené verze i přerušené zápisy čteme po jednotlivých polích. */
import { planOtazky, poradiVysetreni, postupy, predNavstevou, type Plan, type Vysetreni } from '../content/procedures';
import type { Navsteva, Stav } from './store';

export type CastLekce = 'co' | 'vjem' | 'hra' | 'otazka';
export type RozdelanaLekce = { krok: string; karta: CastLekce };
export type RozdelanyPlan = {
  krok: 'divat' | 'pomoc' | 'ruka' | 'shrnuti';
  divat?: Plan['divat'];
  pomoc: string[];
  ruka?: string;
};

/** Návštěva může být bez výkonu, s jiným výkonem nebo s kódem z novějšího Centra. */
export function nazevNavstevy(v: string): string {
  if (jeVysetreni(v)) return postupy[v].nazev;
  if (v === '') return 'Bez vyšetření';
  if (v === 'jine') return 'Jiné vyšetření';
  return 'Vyšetření neuvedeno';
}

export function jeVysetreni(v: unknown): v is Vysetreni {
  return v === 'odber' || v === 'ekg' || v === 'uzv';
}

export function jeObjekt(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const retezce = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [];

export function precistNavstevu(v: unknown): Navsteva | null {
  if (!jeObjekt(v) || typeof v.jmeno !== 'string' || typeof v.vysetreni !== 'string') return null;
  return {
    jmeno: v.jmeno,
    vysetreni: v.vysetreni,
    vek: typeof v.vek === 'string' || typeof v.vek === 'number' ? v.vek : undefined,
    cas: typeof v.cas === 'string' ? v.cas : undefined,
    stav: typeof v.stav === 'string' ? v.stav : undefined,
  };
}

function precistPlan(v: unknown): RozdelanyPlan | null {
  if (!jeObjekt(v)) return null;
  const divat = planOtazky.divat.moznosti.find((m) => m.id === v.divat)?.id;
  const pomoc = retezce(v.pomoc).filter((id) => planOtazky.pomoc.moznosti.some((m) => m.id === id)).slice(0, 2);
  const ruka = planOtazky.ruka.moznosti.find((m) => m.id === v.ruka)?.id;
  const krok = !divat || v.krok === 'divat' ? 'divat'
    : !pomoc.length || v.krok === 'pomoc' ? 'pomoc'
    : !ruka || v.krok === 'ruka' ? 'ruka' : 'shrnuti';
  return { divat, pomoc, ruka, krok };
}

export function obnovitStav(data: unknown, zaklad: Stav): Stav {
  if (!jeObjekt(data)) throw new Error('Neplatný uložený stav');
  const s = { ...zaklad, nacteno: true };
  if (data.domov === 'dite' || data.domov === 'rodic') s.domov = data.domov;
  if (jeVysetreni(data.vysetreni)) s.vysetreni = data.vysetreni;
  for (const v of poradiVysetreni) {
    const kroky = postupy[v].kroky.map((k) => k.id);
    for (const pole of ['hotovo', 'zNemocnice'] as const) {
      const hodnoty = data[pole];
      if (jeObjekt(hodnoty)) s[pole][v] = retezce(hodnoty[v]).filter((k) => kroky.includes(k));
    }
    const lekce = jeObjekt(data.rozdelano) && data.rozdelano[v];
    if (jeObjekt(lekce) && typeof lekce.krok === 'string' && kroky.includes(lekce.krok)) {
      const { krok, karta } = lekce;
      const pristupny = s.hotovo[v].includes(krok) || krok === kroky.find((k) => !s.hotovo[v].includes(k));
      if (pristupny && (karta === 'co' || karta === 'vjem' || karta === 'hra' || karta === 'otazka')) {
        s.rozdelano[v] = { krok, karta };
      }
    }
  }
  const p = precistPlan(data.plan);
  if (p?.divat && p.ruka && p.pomoc.length) s.plan = { divat: p.divat, pomoc: p.pomoc, ruka: p.ruka };
  s.rozdelanyPlan = precistPlan(data.rozdelanyPlan);
  s.nalepky = retezce(data.nalepky);
  s.hvezdy = typeof data.hvezdy === 'number' && Number.isSafeInteger(data.hvezdy) && data.hvezdy >= 0
    ? data.hvezdy : s.nalepky.length;
  s.ztlumeno = data.ztlumeno === true;
  const seznam = data.odskrtnuto;
  if (Array.isArray(seznam)) s.odskrtnuto = predNavstevou.flatMap((_, i) => seznam.includes(i) ? [i] : []);
  if (typeof data.server === 'string' && data.server) s.server = data.server;
  // Ukázka není skutečná návštěva. Nikdy z ní neobnovujeme účet ani frontu návštěvy.
  s.navsteva = data.demo ? null : precistNavstevu(data.navsteva);
  if (s.navsteva) {
    s.vazba = typeof data.vazba === 'string' && data.vazba ? data.vazba : null;
    s.sdileni = !!s.vazba && data.sdileni === true && jeVysetreni(s.navsteva.vysetreni);
    if (s.sdileni && jeObjekt(data.fronta) && jeVysetreni(s.navsteva.vysetreni)) {
      const kroky = s.hotovo[s.navsteva.vysetreni];
      s.fronta = {
        pripraveno: retezce(data.fronta.pripraveno).filter((k) => kroky.includes(k)),
        ...(typeof data.fronta.plan === 'string' ? { plan: data.fronta.plan.slice(0, 200) } : {}),
      };
    }
  }
  const d = data.hugoDoma;
  if (jeObjekt(d) && typeof d.ucet === 'string' && d.ucet && typeof d.server === 'string' && d.server) {
    s.hugoDoma = { ucet: d.ucet, server: d.server };
  }
  return s;
}
