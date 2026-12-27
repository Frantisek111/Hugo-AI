import { z } from 'zod';
import type { AktivaceRodice, NovyUcetRodice, PrehledDomova, UcetRodiceSestra, Zapujcka } from '@shared/domov';
import { Device } from '@shared/schema';
import { UdajeKodu } from './kodRodice';

const Cas = z.string().datetime({ offset: true });
const Ucet = z.object({
  id: z.string().uuid(), revize: z.string().uuid(), vytvoreno: Cas,
  jmeno: z.string().min(1), dite: z.string().min(1), oddeleni: z.string(),
  pripojen: z.boolean(), zamceno_do: Cas.optional(), aktivace_do: Cas.nullable(), zarizeni: Device.shape.id.nullable(),
}).strict().refine((u) => !(u.pripojen && u.aktivace_do));

const Pujceny = z.object({
  ucet: z.string().uuid(), jmeno: z.string().min(1), dite: z.string().min(1), oddeleni: z.string(),
  nazev: z.string().min(1), online: z.boolean(), pripraven: z.boolean(), vyprsela: z.boolean(),
  den: z.string().date(), od: Cas, do: Cas,
}).strict();

const platiZapujcka = (z: Zapujcka) => (!z.pripraven || z.online) && Date.parse(z.od) < Date.parse(z.do);
const patri = (z: Zapujcka, u: UcetRodiceSestra) =>
  z.ucet === u.id && z.jmeno === u.jmeno && z.dite === u.dite && z.oddeleni === u.oddeleni;

const Prehled = z.object({
  pristup: z.enum(['vypnuto', 'odpojeno', 'pripojeno', 'zkouska']),
  dnes: z.string().date(), vychoziDo: z.string().date(),
  ucty: z.array(Ucet), zapujcky: z.record(Device.shape.id, Pujceny.refine(platiZapujcka)),
}).strict();

/** Sestra může vidět účet bez detailu zápůjčky mimo své oddělení. Ten účet zůstane obsazený. */
export function prehledDomova(raw: unknown): PrehledDomova | null {
  const r = Prehled.safeParse(raw);
  if (!r.success || r.data.vychoziDo < r.data.dnes) return null;
  const ucty = new Map(r.data.ucty.map((u) => [u.id, u]));
  const zarizeni = r.data.ucty.flatMap((u) => u.zarizeni ? [u.zarizeni] : []);
  if (ucty.size !== r.data.ucty.length || new Set(zarizeni).size !== zarizeni.length) return null;
  for (const [id, z] of Object.entries(r.data.zapujcky)) {
    const u = ucty.get(z.ucet);
    if (!u || u.zarizeni !== id || !patri(z, u)) return null;
  }
  return r.data;
}

export function zalozenyUcet(raw: unknown, novy: NovyUcetRodice): UcetRodiceSestra | null {
  const r = Ucet.safeParse(raw);
  if (!r.success) return null;
  const u = r.data;
  return u.jmeno === novy.jmeno.trim() && u.dite === novy.dite.trim() && u.oddeleni === novy.oddeleni
    && !u.pripojen && !u.zamceno_do && u.aktivace_do === null && u.zarizeni === null ? u : null;
}

const Aktivace = UdajeKodu.extend({
  ucet: z.string().uuid(),
  qr: UdajeKodu.shape.qr.extend({ typ: z.literal('domov') }),
});

export function aktivaceRodice(raw: unknown, puvodni: UcetRodiceSestra): AktivaceRodice | null {
  const r = Aktivace.safeParse(raw);
  if (!r.success) return null;
  const { ucet, ...a } = r.data;
  return ucet === puvodni.id && a.revize !== puvodni.revize && a.kod === a.qr.kod ? a : null;
}

const Predani = Pujceny.extend({ zarizeni: Device.shape.id }).refine(platiZapujcka);

/** Datum posuzuje Centrum podle svého kalendáře. Pásmo tabletu ani telefonu ho nemění. */
export function potvrzenaZapujcka(raw: unknown, cil: Pick<Device, 'id' | 'nazev'>, ucet: UcetRodiceSestra, den: string): Zapujcka | null {
  const r = Predani.safeParse(raw);
  if (!r.success) return null;
  const { zarizeni, ...z } = r.data;
  return cil.id === zarizeni && z.nazev === cil.nazev && patri(z, ucet) && z.den === den && !z.vyprsela ? z : null;
}
