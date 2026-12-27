import { z } from 'zod';
import type { NovaNavsteva, PozvankaRodice } from '@shared/rodic';
import { JAZYKY, KROK_POPIS, jeKrokPro, type Krok } from '@shared/protokol';
import { Procedura } from '@shared/schema';
import type { Navsteva } from '@shared/vysetreni';
import { UdajeKodu } from './kodRodice';

// Jen nově přijatá návštěva. Na existující návštěvě už může být příprava, pozvánka nebo medvídek.
const Prijata = z.object({
  id: z.string().uuid(), stav: z.literal('ceka'), oddeleni: z.string().min(1),
  dite_jmeno: z.string().min(1), dite_vek: z.string(), vysetreni: Procedura, jazyk: z.literal('cs'),
  zarizeni: z.literal(''), nazev_zarizeni: z.literal(''), umisteni: z.literal(''),
  zacatek: z.string().datetime(), konec: z.null(), planovano: z.string().datetime({ offset: true }).nullable(),
  faze_aktualni: z.null(), casova_osa: z.tuple([]), priprava: z.tuple([]), plan: z.null(),
  strach: z.object({ pred: z.null(), po: z.null(), behem: z.tuple([]) }).strict(),
  souhrn: z.null(), anonymizovano: z.literal(false), fhir_patient: z.string().optional(),
}).strict();

const Cas = z.string().datetime({ offset: true });
const Cekajici = Prijata.extend({
  jazyk: z.enum(JAZYKY),
  planovano: Cas.nullable().optional(),
  plan: z.object({ text: z.string().max(200), zdroj: z.enum(['max', 'domov']), cas: Cas }).nullable().optional(),
  priprava: z.array(z.object({
    krok: z.custom<Krok>((k) => typeof k === 'string' && Object.hasOwn(KROK_POPIS, k)),
    jak: z.enum(['vysvetleno', 'zkouska']), cas: Cas,
  })).max(20).optional(),
  rodic: z.object({
    pozvan: z.boolean(), pripojen: z.boolean(), vyprsi: Cas, revize: z.string().uuid(),
  }).strict().optional(),
}).refine((n) => !n.priprava || n.priprava.every((p) => jeKrokPro(n.vysetreni, p.krok)));

// Již vydané a uzavřené záznamy se nemohou vrátit mezi čekající. Nejednoznačný seznam není prázdná čekárna.
export function cekajiciNavstevy(raw: unknown): Navsteva[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = new Set<string>();
  const navstevy: Navsteva[] = [];
  for (const n of raw) {
    if (!n || typeof n.id !== 'string' || ids.has(n.id)) return null;
    ids.add(n.id);
    if (n.stav === 'uzavreno' || n.stav === 'probiha' || n.stav === 'hotovo') continue;
    const r = Cekajici.safeParse(n);
    if (!r.success) return null;
    navstevy.push(r.data);
  }
  return navstevy;
}

export function zalozenaNavsteva(raw: unknown, nova: NovaNavsteva): Navsteva | null {
  const r = Prijata.safeParse(raw);
  if (!r.success) return null;
  const n = r.data;
  return n.oddeleni === nova.oddeleni && n.dite_jmeno === nova.jmeno && n.dite_vek === nova.vek
    && n.vysetreni === nova.vysetreni && n.planovano === (nova.cas ?? null) && n.fhir_patient === nova.fhir_patient ? n : null;
}

const Uzavrena = z.object({
  id: z.string().uuid(), stav: z.literal('uzavreno'), zarizeni: z.literal(''), konec: z.string().datetime(),
  anonymizovano: z.literal(false),
});

export function uzavrenaNavsteva(raw: unknown, id: string) {
  const r = Uzavrena.safeParse(raw);
  return r.success && r.data.id === id ? true : null;
}

const Pozvanka = UdajeKodu.extend({ navsteva: z.string().uuid() });

export function pozvankaRodice(raw: unknown, id: string, puvodni: string | null): PozvankaRodice | null {
  const r = Pozvanka.safeParse(raw);
  if (!r.success) return null;
  const { navsteva, ...p } = r.data;
  return navsteva === id && p.revize !== puvodni && p.qr.kod === p.kod ? p : null;
}
