/** Všechny věty, které Hugo dítěti čte nahlas. id = název souboru v assets/audio (bez .mp3). */
import { planOtazky, postupy, poradiVysetreni, type Krok, type Vysetreni } from '../content/procedures';
import { cs } from '../i18n/cs';

export const idKroku = (v: Vysetreni, k: string, cast: 'co' | 'vjem' | 'hra' | 'otazka') => `${v}.${k}.${cast}`;

export const vjemText = (k: Krok) =>
  `${cs.lekce.vidis}: ${k.dite.vidis}. ${cs.lekce.slysis}: ${k.dite.slysis}. ${cs.lekce.citis}: ${k.dite.citis}.`;

export function hlasoveTexty(): Record<string, string> {
  const t: Record<string, string> = {
    'uvod.max': cs.uvod.max,
    'volba.max': cs.volba.max,
    'mapa.hotovo': cs.mapa.maxHotovo,
    'mapa.plan': cs.mapa.maxPlan,
    'mapa.zamceno': cs.mapa.zamceno,
    'lekce.spravne': cs.lekce.spravne,
    'lekce.spatne': cs.lekce.spatne,
    'lekce.hraHotova': cs.lekce.hraHotova,
    'lekce.novaNalepka': cs.lekce.novaNalepka,
    'plan.max': cs.plan.max,
    'plan.hotovo': cs.plan.hotovo,
    'plan.ulozeny': cs.plan.ulozeny,
    'plan.divat': planOtazky.divat.text,
    'plan.pomoc': planOtazky.pomoc.text,
    'plan.ruka': planOtazky.ruka.text,
  };
  for (const osoba of cs.hry.doprovod) t[`hra.kdo.${osoba.id}`] = osoba.veta;
  for (const v of poradiVysetreni) {
    const p = postupy[v];
    t[`mapa.uvod.${v}`] = cs.mapa.maxUvod(p.kratce);
    t[`mapa.navazat.${v}.plan`] = cs.mapa.navazat('Můj plán');
    t[`volba.${v}`] = `${p.nazev}. ${p.popisDite}`;
    for (const k of p.kroky) {
      t[`mapa.navazat.${v}.${k.id}`] = cs.mapa.navazat(k.nazev);
      t[idKroku(v, k.id, 'co')] = k.dite.co;
      t[idKroku(v, k.id, 'vjem')] = vjemText(k);
      t[idKroku(v, k.id, 'hra')] = k.dite.hraUvod;
      t[idKroku(v, k.id, 'otazka')] = k.otazka.text;
    }
  }
  return t;
}
