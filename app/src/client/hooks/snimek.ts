import { Upozorneni } from '@shared/udalosti';
import type { Snapshot } from '@shared/schema';

function objekt(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function platneHlaseni(v: unknown) {
  const u = Upozorneni.safeParse(v);
  // Neznámý čas u staršího záznamu schová délku čekání, samotné přivolání musí zůstat vidět.
  return u.success && u.data.id.trim() !== '' && u.data.zarizeni.trim() !== '';
}

function jedinecnaId(seznam: unknown[], platny: (v: Record<string, unknown>) => boolean) {
  const videna = new Set<string>();
  for (const v of seznam) {
    if (!objekt(v) || typeof v.id !== 'string' || !v.id.trim() || videna.has(v.id) || !platny(v)) return false;
    videna.add(v.id);
  }
  return true;
}

/** Bezpečné minimum pro spuštění přivolání a výběr oddělení. Neúplný seznam není prázdné oddělení. */
export function platnySnimek(v: unknown): v is Snapshot {
  return objekt(v)
    && (v.zamceno === undefined || typeof v.zamceno === 'boolean')
    && objekt(v.nastaveni) && Array.isArray(v.nastaveni.oddeleni) && v.nastaveni.oddeleni.every((o) => typeof o === 'string')
    && Array.isArray(v.zarizeni) && jedinecnaId(v.zarizeni, (d) =>
      typeof d.nazev === 'string' && typeof d.oddeleni === 'string' && typeof d.umisteni === 'string'
      && (d.CHILD_NAME === undefined || typeof d.CHILD_NAME === 'string')
      && (d.CHILD_AGE === undefined || typeof d.CHILD_AGE === 'string'))
    && (v.spojeni === undefined || (objekt(v.spojeni) && Object.values(v.spojeni).every((s) =>
      objekt(s) && typeof s.pripojeno === 'boolean' && (s.v_rozhovoru === undefined || typeof s.v_rozhovoru === 'boolean'))))
    && (v.navstevy === undefined || (objekt(v.navstevy) && Object.entries(v.navstevy).every(([id, n]) =>
      objekt(n) && n.zarizeni === id && typeof n.id === 'string' && n.id.trim() !== '')))
    && Array.isArray(v.upozorneni) && jedinecnaId(v.upozorneni, platneHlaseni);
}

/** I neúplný snímek může oznamovat zamčení. Ke zpřístupnění dat nestačí žádný snímek sám o sobě. */
export function hlasiZamek(v: unknown): boolean {
  return objekt(v) && 'zamceno' in v && v.zamceno !== false;
}

export function platnaZmena(nazev: string, v: unknown): boolean {
  if (!objekt(v)) return false;
  if (nazev === 'upozorneni') return (v.akce === 'nove' || v.akce === 'zmena') && platneHlaseni(v.upozorneni);
  return nazev === 'rozhovor' && typeof v.zarizeni === 'string' && v.zarizeni.trim() !== '';
}
