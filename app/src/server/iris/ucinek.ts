import { HUGO_CS, type UcinekHuga } from '../../shared/iris.js';
import { PROCEDURY } from '../../shared/schema.js';
import type { Zdroj } from './fhir.js';

const objekt = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const idFhir = (x: unknown): x is string => typeof x === 'string' && /^(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(x);

function odkaz(x: unknown, typ: 'Patient' | 'Encounter'): string | undefined {
  if (!objekt(x) || typeof x.reference !== 'string' || (x.type !== undefined && x.type !== typ)) return;
  const zacatek = typ + '/';
  if (x.reference.startsWith(zacatek) && idFhir(x.reference.slice(zacatek.length))) return x.reference;
}

/** Cizí číselníky mohou doplnit překlad. Dva kódy Huga už neurčují jediný význam. */
function jedinyKodHugo(pojmy: unknown): string | undefined {
  if (!Array.isArray(pojmy)) return;
  let kod: string | undefined;
  for (const pojem of pojmy) {
    if (!objekt(pojem) || !Array.isArray(pojem.coding)) return;
    for (const k of pojem.coding) {
      if (!objekt(k)) return;
      if (k.system !== HUGO_CS) continue;
      if (kod !== undefined || typeof k.code !== 'string') return;
      kod = k.code;
    }
  }
  return kod;
}

/** Zápis i ukázková data umějí zcela anonymní návštěvy. Vadný odkaz se za anonymní nepovažuje. */
function vazba(z: Zdroj): string | undefined {
  if (Object.hasOwn(z, 'subject')) return odkaz(z.subject, 'Patient');
  if (!objekt(z.meta)) return;
  const tag = jedinyKodHugo([{ coding: z.meta.tag }]);
  if (tag === 'hugo' || tag === 'demo') return tag;
}

function stupen(o: Zdroj): o is Zdroj & { valueInteger: number } {
  const x = o.valueInteger;
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 5
    && !Object.hasOwn(o, 'dataAbsentReason')
    && !Object.keys(o).some((k) => k.startsWith('value') && k !== 'valueInteger');
}

interface Skupina { vysetreni: string; pocet: number; pred: number; po: number }
interface Par { vazba: string; skupina: Skupina; pred?: number; po?: number }

/** Každé dokončené vyšetření se započítá nejvýše jednou, i při opakovaných návštěvách téhož dítěte. */
export function ucinekZFhir(vse: readonly Zdroj[], vyreseneProsby: number): UcinekHuga {
  const skupiny: Skupina[] = PROCEDURY.filter(Boolean).map((vysetreni) => ({ vysetreni, pocet: 0, pred: 0, po: 0 }));
  // null vyřadí nejednoznačnou návštěvu natrvalo, bez ohledu na pořadí výsledků FHIR.
  const navstevy = new Map<string, Par | null>();
  const poctyMereni = new Map<string, number>();
  const odkazyCentra = new Map<string, string>();
  for (const z of vse) {
    if (z?.resourceType === 'Observation' && idFhir(z.id)) {
      poctyMereni.set(z.id, (poctyMereni.get(z.id) ?? 0) + 1);
    }
    if (z?.resourceType !== 'Encounter' || !idFhir(z.id)) continue;
    const klic = 'Encounter/' + z.id;
    // Po opakovaném odeslání může IRIS vrátit dvě různá ID pro jedinou návštěvu Centra.
    const vlastni = Array.isArray(z.identifier)
      ? z.identifier.filter((i) => objekt(i) && i.system === HUGO_CS + '/navsteva') : [];
    if (vlastni.length > 1) navstevy.set(klic, null);
    for (const { value } of vlastni) {
      if (typeof value !== 'string' || !value.trim()) {
        navstevy.set(klic, null);
        continue;
      }
      const drive = odkazyCentra.get(value);
      if (drive) {
        navstevy.set(drive, null);
        navstevy.set(klic, null);
      }
      odkazyCentra.set(value, klic);
    }
    const pacient = vazba(z);
    const kod = jedinyKodHugo(z.type);
    const skupina = skupiny.find((s) => s.vysetreni === kod);
    if (navstevy.has(klic) || z.status !== 'finished' || !pacient || !skupina) navstevy.set(klic, null);
    else navstevy.set(klic, { vazba: pacient, skupina });
  }

  for (const o of vse) {
    if (o?.resourceType !== 'Observation' || o.status !== 'final') continue;
    const klic = odkaz(o.encounter, 'Encounter');
    if (!klic) continue;
    const par = navstevy.get(klic);
    if (!par) continue;
    const kod = jedinyKodHugo([o.code]);
    if (kod !== 'fear-before' && kod !== 'fear-after') continue;
    const kdy = kod === 'fear-before' ? 'pred' : 'po';
    if ((o.id !== undefined && poctyMereni.get(o.id) !== 1)
      || par[kdy] !== undefined || vazba(o) !== par.vazba || !stupen(o)) {
      navstevy.set(klic, null);
      continue;
    }
    par[kdy] = o.valueInteger;
  }

  let deti = 0;
  for (const par of navstevy.values()) {
    if (!par || par.pred === undefined || par.po === undefined) continue;
    deti++;
    par.skupina.pocet++;
    par.skupina.pred += par.pred;
    par.skupina.po += par.po;
  }
  // Klient váží průměry počtem návštěv a zaokrouhluje až výsledek.
  return {
    zdroj: 'fhir', deti, vyresene_prosby: vyreseneProsby,
    podle_vysetreni: skupiny.filter((s) => s.pocet > 0).map(({ vysetreni, pocet, pred, po }) => ({
      vysetreni, pocet, prumer_pred: pred / pocet, prumer_po: po / pocet,
    })),
  };
}
