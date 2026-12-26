import type { SpriteId } from '../components/sprites';
import type { HraId } from '../content/procedures';

export type HraPoKrocich = Exclude<HraId, 'kdoSedi'>;
type KrokHry = { ikona: SpriteId; text: string; akce: string };

// Dítě ovládá obrázky. Nemusí napodobovat gesto ani přizpůsobovat dech.
export const kroky = {
  pest: [
    { ikona: 'ruka', text: 'Ruka na obrázku je otevřená.', akce: 'Sevřít ruku v pěst' },
    { ikona: 'pest', text: 'Teď je z ruky pěst.', akce: 'Otevřít dlaň' },
    { ikona: 'ruka', text: 'Prsty jsou zase volné.', akce: 'Zamávat Hugovi' },
  ],
  kapky: [
    { ikona: 'kapka', text: 'Na první kapku máš času dost.', akce: 'Chytit kapku' },
    { ikona: 'vlocka', text: 'Teď na tebe čeká vločka.', akce: 'Chytit vločku' },
    { ikona: 'kapka', text: 'Ještě jedna kapka pro Huga.', akce: 'Chytit poslední kapku' },
  ],
  balonek: [
    { ikona: 'medvidek', text: 'Hugo si chce hrát s balónkem.', akce: 'Dát Hugovi balónek' },
    { ikona: 'balonek', text: 'Hugo ho nafoukne. Dýchej po svém.', akce: 'Nafouknout balónek' },
    { ikona: 'balonek', text: 'Balónek je plný vzduchu.', akce: 'Vypustit vzduch' },
  ],
  naplast: [
    { ikona: 'naplast', text: 'Pomoz Hugovi s náplastí.', akce: 'Vzít náplast' },
    { ikona: 'ruka', text: 'Tady je místo pro náplast.', akce: 'Přilepit náplast' },
    { ikona: 'naplast', text: 'Náplast už je na ruce.', akce: 'Uhladit okraje' },
  ],
  nalepkyEkg: [
    { ikona: 'nalepka', text: 'Připrav nálepky pro postavičku.', akce: 'Vzít nálepky' },
    { ikona: 'dite', text: 'Začneme na hrudníku postavičky.', akce: 'Nalepit na hrudník' },
    { ikona: 'ruka', text: 'Zbývají ruce a nohy.', akce: 'Nalepit na ruce a nohy' },
  ],
  socha: [
    { ikona: 'medvidek', text: 'Na sochu si zahraje Hugo.', akce: 'Uložit Huga' },
    { ikona: 'lehatko', text: 'Hugo už leží. Co se objeví na obrazovce?', akce: 'Ukázat vlnku' },
    { ikona: 'vlnka', text: 'První vlnka je tu.', akce: 'Přidat další vlnku' },
  ],
  sundatNalepky: [
    { ikona: 'nalepka', text: 'Sundáme postavičce nálepky.', akce: 'Odlepit z hrudníku' },
    { ikona: 'ruka', text: 'Teď jsou na řadě ruce.', akce: 'Odlepit z rukou' },
    { ikona: 'dite', text: 'Zbývají nálepky na nohou.', akce: 'Odlepit z nohou' },
  ],
  gel: [
    { ikona: 'gel', text: 'Připrav gel pro Huga.', akce: 'Otevřít gel' },
    { ikona: 'bricho', text: 'Tady je Hugovo bříško.', akce: 'Přidat kapku gelu' },
    { ikona: 'kapka', text: 'První kapka je na místě.', akce: 'Přidat druhou kapku' },
  ],
  ultrazvuk: [
    { ikona: 'mys', text: 'Pomoz Hugovi najít schovaný obrázek.', akce: 'Vzít sondu' },
    { ikona: 'bricho', text: 'Ve hře prozkoumáme Hugovo bříško.', akce: 'Odkrýt obrázek' },
    { ikona: 'srdce', text: 'Tady se schovávalo srdíčko.', akce: 'Ukázat ho Hugovi' },
  ],
  utritGel: [
    { ikona: 'rucnik', text: 'Hugo má na bříšku gel.', akce: 'Vzít ručník' },
    { ikona: 'kapka', text: 'Setřeme gel z Hugova bříška.', akce: 'Setřít gel' },
    { ikona: 'bricho', text: 'Zbývá poslední kapka.', akce: 'Osušit bříško' },
  ],
} satisfies Record<HraPoKrocich, KrokHry[]>;

export type Rezim = 'kroky' | 'puvodni';
type Stav = { hra: HraId; rezim: Rezim | null; pokus: number; krok: number; hotovo: boolean };
type Akce =
  | { typ: 'predvolba'; omezit: boolean; ctecka: boolean }
  | { typ: 'zvolit'; rezim: Rezim }
  | { typ: 'tuk'; pokus: number; krok: number }
  | { typ: 'dohrano'; pokus: number };

export function zacatek(hra: HraId): Stav {
  // Před zjištěním předvoleb nesmí začít odpočet, čtení ani měření pohybu.
  return { hra, rezim: hra === 'kdoSedi' ? 'puvodni' : null, pokus: 0, krok: 0, hotovo: false };
}

export function prubeh(s: Stav, a: Akce): Stav {
  if (s.hotovo) return s;
  if (a.typ === 'predvolba') {
    if (s.rezim) return s;
    return { ...s, rezim: a.omezit || a.ctecka ? 'kroky' : 'puvodni' };
  }
  if (a.typ === 'zvolit') {
    if (s.hra === 'kdoSedi' || s.rezim === a.rezim) return s;
    return { ...s, rezim: a.rezim, krok: 0, pokus: s.pokus + 1 };
  }
  // Při návratu ke stejné hře už patří doběhlý časovač předchozímu pokusu.
  if (a.pokus !== s.pokus) return s;
  if (a.typ === 'dohrano') return s.rezim === 'puvodni' ? { ...s, hotovo: true } : s;
  if (s.rezim !== 'kroky' || s.hra === 'kdoSedi' || a.krok !== s.krok) return s;
  return s.krok + 1 === kroky[s.hra].length ? { ...s, hotovo: true } : { ...s, krok: s.krok + 1 };
}
