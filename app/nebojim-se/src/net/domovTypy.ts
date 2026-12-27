/** Rodičovská část app/src/shared/domov.ts. Telefon se sestavuje samostatně. */
export const PIN_DELKA = 6;

export interface PrihlaseniDomov {
  token: string;
  ucet: { id: string; jmeno: string; dite: string };
}

export interface JaRodic {
  id: string;
  jmeno: string;
  dite: string;
  neprectene: number;
}

export interface StavMedvidkaDomov {
  /** den je datum vrácení v Centru (YYYY-MM-DD). Starší Centrum posílalo jen oba okamžiky. */
  zapujcka: { do: string; od: string; den?: string };
  nazev: string;
  online: boolean;
  /** null = medvídek baterii nehlásí */
  baterie: number | null;
  mluvi: boolean;
  /** ISO čas posledního rozhovoru během této zápůjčky, null = zatím nic */
  posledni_rozhovor: string | null;
}

export interface ZmenaNastaveni {
  /** 0–100 */
  hlasitost: number;
  /** 0–100 % (medvídek dostane 0–255) */
  jas: number;
  /** '' = výchozí hlas nemocnice, jinak voice_id z nabídky */
  hlas: string;
  jazyk: 'cs' | 'uk' | 'en' | 'sk';
}

export interface NastaveniDomov extends ZmenaNastaveni {
  hlasy: { id: string; nazev: string }[];
  online: boolean;
}

export type TypPolozky = 'prosba' | 'upozorneni' | 'souhrn' | 'strach' | 'zapujcka';

export interface PolozkaDomov {
  id: string;
  typ: TypPolozky;
  cas: string;
  nadpis: string;
  text: string;
  nalehave: boolean;
  precteno: boolean;
  /** jen typ strach: před → po */
  strach?: { pred: number | null; po: number | null };
}

export type DomovUdalost =
  | { typ: 'stav'; medvidek: StavMedvidkaDomov | null }
  | { typ: 'upozorneni' | 'souhrn' | 'strach'; polozka: PolozkaDomov };

