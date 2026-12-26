/**
 * FÁZE 11: jeden krátký text a jedna ikona upozornění pro celé UI (karty, přivolání, seznamy, oznámení).
 * Text = kratce ?? vzkaz ?? popis, nejvýš 60 znaků. Plný popis a citace zůstávají v detailu (Upozornění, přepis).
 */
import {
  Bandage, BedDouble, Frown, GlassWater, HandHelping, Thermometer, Toilet, ToyBrick, Users, Utensils, type LucideIcon,
} from 'lucide-react';
import { KRATCE_MAX, UPOZORNENI_Z_DOMOVA, type IkonaUpozorneni, type Upozorneni } from '@shared/udalosti';

/** Lucide ikona ke každému druhu upozornění (žádné emoji) */
export const IKONA_UPOZORNENI: Record<IkonaUpozorneni, LucideIcon> = {
  deka: BedDouble,
  piti: GlassWater,
  jidlo: Utensils,
  zachod: Toilet,
  rodic: Users,
  bolest: Bandage,
  strach: Frown,
  nevolnost: Thermometer,
  hracka: ToyBrick,
  jine: HandHelping,
};

/** Zkrátí text na `max` znaků včetně výpustky „…“. */
export function zkratit(text: string, max = KRATCE_MAX): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Krátký text upozornění: kratce, jinak vzkaz, jinak popis; nejvýš 60 znaků. Prázdný popis (soukromí) = odkaz na Upozornění. */
export function textUpozorneni(u: Pick<Upozorneni, 'popis' | 'domov'> & Partial<Pick<Upozorneni, 'kratce' | 'vzkaz'>>): string {
  if (u.domov) return UPOZORNENI_Z_DOMOVA;
  const text = [u.kratce, u.vzkaz, u.popis].map((s) => s?.trim() ?? '').find(Boolean);
  return text ? zkratit(text) : 'Podrobnosti v Upozornění';
}

/** Ikona upozornění: z upozornění, u prosby bez ikony „jiné“, jinak null (použije se ikona závažnosti). */
export function ikonaUpozorneni(u: Partial<Pick<Upozorneni, 'ikona' | 'prosba'>>): IkonaUpozorneni | null {
  return u.ikona ?? (u.prosba ? 'jine' : null);
}

/** Lucide komponenta pro upozornění, nebo null (pak se ukáže ikona závažnosti) */
export function ikonaKomponenta(u: Partial<Pick<Upozorneni, 'ikona' | 'prosba'>>): LucideIcon | null {
  const k = ikonaUpozorneni(u);
  return k ? IKONA_UPOZORNENI[k] : null;
}
