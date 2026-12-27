import { z } from 'zod';
import { platnaPolozka, platnaVerze, textSablonou } from '@shared/rady';
import { LEKCE_MAX, MIN_ROZHOVORU, type StavUceni, type VerzeLekci } from '@shared/uceni';
import { ApiChyba, nacistLekce, potvrzenyZapis } from '../api';
import { revizePohledu } from '../ucty/pohled';

const Pocet = z.number().int().nonnegative().safe();
const Rozdil = z.number().min(-5).max(5).nullable();
const Lekce = z.object({
  id: z.string().regex(/^[a-f0-9]{12}$/), druh: z.enum(['fungovalo', 'nefungovalo', 'chyba']),
  skupina: z.enum(['odber', 'ekg', 'uzv', 'obecne']), text: z.string(),
  pocet_rozhovoru: Pocet.min(MIN_ROZHOVORU), zapnuto: z.boolean(),
  efekt: z.object({ s: Rozdil, bez: Rozdil }).strict(),
}).strict().refine(platnaPolozka);
const Zaznam = z.object({
  cislo: Pocet.positive(), cas: z.string().datetime(), kdo: z.string(), odvolano: z.literal(true).optional(),
}).strict();
const Text = z.string().max(LEKCE_MAX);
const Verze = Zaznam.extend({ text: Text });
const Stav = z.object({
  demo: z.boolean().optional(), vynechano: z.boolean(), revize: z.string().uuid(),
  hodnoceni: z.object({ celkem: Pocet, dulezite: Pocet, posledni: z.string().datetime().nullable() }).strict(),
  lekce: z.array(Lekce), navrh: Text, schvaleno: Verze.nullable(), historie: z.array(Zaznam),
}).strict();
const Ukazka = z.object({ pridano: Pocet }).strict();

type Hlavicka = Omit<VerzeLekci, 'text'>;

function stejnaVerze(a: Hlavicka, b: Hlavicka) {
  return a.cislo === b.cislo && a.cas === b.cas && a.kdo === b.kdo && a.odvolano === b.odvolano;
}

function odpovidaZaznamu(stav: StavUceni, zaznam: Hlavicka, v: VerzeLekci): boolean {
  if (!stejnaVerze(zaznam, v)) return false;
  if (v.odvolano) return v.text === '';
  return platnaVerze(v.text, stav.lekce)
    && (stav.schvaleno?.cislo !== v.cislo || stav.schvaleno.text === v.text);
}

function overitStav(odpoved: unknown): StavUceni | null {
  const pokus = Stav.safeParse(odpoved);
  if (!pokus.success) return null;
  const stav = pokus.data;
  const { hodnoceni: h, historie, lekce, schvaleno } = stav;
  if (h.dulezite > h.celkem || (h.celkem === 0) !== (h.posledni === null)
    || lekce.some(l => l.pocet_rozhovoru > h.celkem - h.dulezite)
    || new Set(lekce.map(l => l.id)).size !== lekce.length
    || new Set(lekce.map(l => [l.skupina, l.druh, l.text].join('|'))).size !== lekce.length
    || stav.navrh !== textSablonou(lekce)) return null;

  // Nejnovější verze je první. Odvolat lze jen existující schválení.
  if (historie.some((v, i) => v.cislo !== historie.length - i
    || (v.odvolano && (!historie[i + 1] || historie[i + 1].odvolano)))) return null;
  const posledni = historie[0];
  if (!posledni || posledni.odvolano) return schvaleno === null ? stav : null;
  return schvaleno && odpovidaZaznamu(stav, posledni, schvaleno) ? stav : null;
}

// Pouze stav převzatý v tomto přihlášení může otevřít historii nebo potvrdit změnu.
const pohledy = new WeakMap<StavUceni, { pohled: string; revize: string; navrh: string }>();
const ZMENA = 'Návrh se mezitím změnil. Obnovte seznam a znovu zkontrolujte rady.';
const NEJISTE = 'Centrum nepotvrdilo změnu. Obnovte návrh a zkontrolujte výběr i schválenou verzi.';

function aktualniPohled(stav?: StavUceni): string {
  const pohled = revizePohledu();
  const vydany = stav && pohledy.get(stav);
  if (!pohled || (vydany && vydany.pohled !== pohled)) {
    throw new ApiChyba(409, { chyba: 'Přihlášení se změnilo. Otevřete lekce znovu.' });
  }
  if (stav && (!vydany || vydany.revize !== stav.revize || vydany.navrh !== stav.navrh)) {
    throw new ApiChyba(409, { chyba: ZMENA });
  }
  return pohled;
}

function prevzit(stav: StavUceni, pohled: string): StavUceni {
  if (aktualniPohled() !== pohled) throw new ApiChyba(409, { chyba: ZMENA });
  pohledy.set(stav, { pohled, revize: stav.revize, navrh: stav.navrh });
  return stav;
}

function poZmene(puvodni: StavUceni, data: unknown, prepnuti?: { id: string; zapnuto: boolean }): StavUceni | null {
  const dalsi = overitStav(data);
  if (!dalsi || dalsi.revize === puvodni.revize || dalsi.demo !== puvodni.demo || dalsi.vynechano !== puvodni.vynechano) return null;
  const a = puvodni.hodnoceni, b = dalsi.hodnoceni;
  if (a.celkem !== b.celkem || a.dulezite !== b.dulezite || a.posledni !== b.posledni) return null;
  if (dalsi.lekce.length !== puvodni.lekce.length || puvodni.lekce.some((l, i) => {
    const n = dalsi.lekce[i];
    return n.id !== l.id || n.druh !== l.druh || n.skupina !== l.skupina || n.text !== l.text
      || n.pocet_rozhovoru !== l.pocet_rozhovoru || n.efekt.s !== l.efekt.s || n.efekt.bez !== l.efekt.bez
      || n.zapnuto !== (prepnuti?.id === l.id ? prepnuti.zapnuto : l.zapnuto);
  })) return null;

  // Přepínač smí měnit jen návrh. Schválení i odvolání přidává právě jednu verzi.
  const posun = prepnuti ? 0 : 1;
  if (dalsi.historie.length !== puvodni.historie.length + posun
    || puvodni.historie.some((v, i) => !stejnaVerze(v, dalsi.historie[i + posun]))) return null;
  if (prepnuti) return dalsi.schvaleno?.text === puvodni.schvaleno?.text ? dalsi : null;
  if (!dalsi.historie[0].kdo.trim()) return null;
  if (puvodni.navrh) return dalsi.schvaleno?.text === puvodni.navrh ? dalsi : null;
  return dalsi.historie[0].odvolano && dalsi.schvaleno === null ? dalsi : null;
}

async function precist(cislo: number | undefined, signal?: AbortSignal): Promise<unknown> {
  const chyba = cislo === undefined ? 'Lekce se nepodařilo načíst. Obnovte seznam.' : 'Verzi se nepodařilo načíst. Obnovte seznam.';
  try {
    const data = await nacistLekce(cislo, signal);
    if (!signal?.aborted) return data;
  } catch {
    // Stav účtu zpracuje společný klient. Do přehledu nepatří text prostředníka.
  }
  throw new ApiChyba(0, { chyba });
}

async function zapsat<T>(
  metoda: 'POST' | 'PUT', cesta: string, telo: unknown, overit: (odpoved: unknown) => T | null,
  chyba = NEJISTE,
): Promise<T> {
  try {
    return await potvrzenyZapis(metoda, cesta, telo, 12_000, chyba, overit);
  } catch (e) {
    if (e instanceof ApiChyba && e.status === 403) throw new ApiChyba(403, { chyba: 'Tuto změnu smí udělat jen správce.' });
    if (e instanceof ApiChyba && e.status === 409) throw new ApiChyba(409, { chyba: ZMENA });
    throw new ApiChyba(0, { chyba });
  }
}

async function zmenit(stav: StavUceni, prepnuti?: { id: string; zapnuto: boolean }): Promise<StavUceni> {
  const pohled = aktualniPohled(stav);
  const { revize, navrh } = stav;
  if (prepnuti) {
    const lekce = stav.lekce.find(l => l.id === prepnuti.id);
    if (!lekce || lekce.zapnuto === prepnuti.zapnuto) throw new ApiChyba(409, { chyba: ZMENA });
  } else if (navrh === stav.schvaleno?.text || (!navrh && (!stav.schvaleno || stav.lekce.some(l => l.zapnuto)))) {
    throw new ApiChyba(409, { chyba: ZMENA });
  }
  // Po prvním odeslání již tutéž kontrolu nelze použít, ani když se odpověď ztratí.
  pohledy.delete(stav);
  const overit = (data: unknown) => poZmene(stav, data, prepnuti);
  const dalsi = prepnuti
    ? await zapsat('PUT', '/api/uceni/lekce/' + encodeURIComponent(prepnuti.id), { zapnuto: prepnuti.zapnuto, revize }, overit)
    : await zapsat('POST', '/api/uceni/schvalit', { text: navrh, revize }, overit);
  return prevzit(dalsi, pohled);
}

export const apiUceni = {
  async stav(signal?: AbortSignal): Promise<StavUceni> {
    const pohled = aktualniPohled();
    const stav = overitStav(await precist(undefined, signal));
    if (!stav || signal?.aborted) throw new ApiChyba(0, { chyba: 'Obsah návrhu nelze ověřit. Obnovte seznam.' });
    return prevzit(stav, pohled);
  },
  upravitLekci: (stav: StavUceni, id: string, zapnuto: boolean) => zmenit(stav, { id, zapnuto }),
  schvalit: (stav: StavUceni) => zmenit(stav),
  async verze(stav: StavUceni, cislo: number, signal?: AbortSignal): Promise<VerzeLekci> {
    aktualniPohled(stav);
    const zaznam = stav.historie.find(v => v.cislo === cislo);
    if (!zaznam) throw new ApiChyba(409, { chyba: ZMENA });
    const v = Verze.safeParse(await precist(cislo, signal));
    aktualniPohled(stav);
    if (!v.success || signal?.aborted || !odpovidaZaznamu(stav, zaznam, v.data)) {
      throw new ApiChyba(0, { chyba: 'Verzi nelze ověřit. Obnovte seznam.' });
    }
    return v.data;
  },
  demo: () => zapsat('POST', '/api/uceni/demo', undefined, data => {
    const vysledek = Ukazka.safeParse(data);
    return vysledek.success ? vysledek.data : null;
  }, 'Centrum nepotvrdilo přidání ukázkových hodnocení. Obnovte seznam.'),
};
