import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { PacientFhir } from '../../shared/iris.js';
import { StorageError } from '../storage/index.js';
import type { IrisConfig } from './config.js';

const PLATNOST = 15 * 60_000;
const LIMIT = 4096;
const otisk = (...udaje: string[]) => createHash('sha256').update(JSON.stringify(udaje)).digest('hex');
const datum = z.string().date();
const tvarVazby = /^v1\.([a-f0-9]{32})\.([a-f0-9]{64})\.([a-f0-9]{64})$/;
const otiskDitete = (sul: string, d: PacientFhir) =>
  otisk('dite-v1', sul, d.id, d.jmeno.trim(), String(d.vek ?? ''), d.narozeni ?? '');
const shoda = (a: string, b: string) => timingSafeEqual(Buffer.from(a), Buffer.from(b));
type Nastaveni = Pick<IrisConfig, 'zapnuto' | 'oddeleni' | 'demo'> & Partial<Pick<IrisConfig, 'fhirUrl'>>;
const chyba = () => new StorageError(409, 'Údaje z nemocničního systému nelze ověřit. Vyberte dítě znovu na správném oddělení.');

/**
 * Nabídka z nemocničního systému je platná jen ve stejné relaci. Uchováváme krátce pouze otisky,
 * bez jmen, věku a identifikátorů. Změnu údajů u stejného pacienta zachytí druhý otisk.
 * Při předání již založené návštěvy se totožnost ověřuje proti knize návštěv.
 */
export class VyberPacienta {
  private readonly nabidky = new Map<string, { revize: string; totoznost: string; narozeni: string; vazba?: string; do: number }>();

  constructor(private readonly cfg: Nastaveni, private readonly ted = Date.now) {}

  private zdroj(id: string, ...udaje: string[]): string {
    return otisk('zdroj-v1', this.cfg.fhirUrl ?? '', this.cfg.demo ? 'demo' : 'bezny', this.cfg.oddeleni ?? '', id, ...udaje);
  }

  private klic(relace: string, id: string): string {
    return otisk(relace, this.zdroj(id));
  }

  /** Citlivý údaj pouze pro knihu návštěv. Nová sůl pro každou nabídku, i pro stejné dítě. */
  private vazba(d: PacientFhir): string | undefined {
    if (!this.cfg.fhirUrl || !d.narozeni) return;
    const sul = randomBytes(16).toString('hex');
    const dite = otiskDitete(sul, d);
    return ['v1', sul, dite, this.zdroj(d.id, sul, dite)].join('.');
  }

  /** Před čtením ověří zdroj a ID, po něm i totožnost. Nenahrazuje souhlas ani kontrolu přístupu. */
  souhlasi(vazba: string | undefined, id: string, dite?: PacientFhir): boolean {
    if (!this.cfg.zapnuto || !this.cfg.fhirUrl || !id || typeof vazba !== 'string') return false;
    const casti = tvarVazby.exec(vazba);
    if (!casti) return false;
    const [, sul, pacient, zdroj] = casti;
    if (!shoda(zdroj, this.zdroj(id, sul, pacient))) return false;
    if (dite === undefined) return true;
    return dite?.id === id && !!dite.narozeni && typeof dite.jmeno === 'string'
      && (dite.vek === null || Number.isInteger(dite.vek))
      && (!this.cfg.oddeleni || !dite.oddeleni || this.cfg.oddeleni === dite.oddeleni)
      && shoda(pacient, otiskDitete(sul, dite));
  }

  nabidnout(relace: string | undefined, deti: PacientFhir[]): PacientFhir[] {
    if (!relace || !this.cfg.zapnuto) return [];
    const ted = this.ted();
    // Po opakovaném načtení jde položka na konec. Nejstarší tak zůstávají na začátku.
    for (const [klic, nabidka] of this.nabidky) {
      if (nabidka.do > ted) break;
      this.nabidky.delete(klic);
    }
    const duplicity = new Set(deti.filter((d, i) => deti.findIndex((p) => p.id === d.id) !== i).map((d) => d.id));
    for (const d of deti) this.nabidky.delete(this.klic(relace, d.id));
    const platne = deti.filter((d) => d.id && !duplicity.has(d.id) && d.jmeno.trim()
      && (d.narozeni == null || datum.safeParse(d.narozeni).success)
      && (d.vek === null || (Number.isInteger(d.vek) && d.vek >= 0 && d.vek <= 18)));
    return platne.map((d) => {
      const klic = this.klic(relace, d.id);
      const revize = randomUUID();
      this.nabidky.set(klic, {
        revize, totoznost: otisk(klic, d.jmeno.trim(), String(d.vek ?? '')),
        narozeni: otisk(klic, d.narozeni ?? ''), vazba: this.vazba(d), do: ted + PLATNOST,
      });
      if (this.nabidky.size > LIMIT) this.nabidky.delete(this.nabidky.keys().next().value!);
      return { ...d, ...(this.cfg.oddeleni ? { oddeleni: this.cfg.oddeleni } : {}), fhir_vyber: revize };
    });
  }

  nabidnut(relace: string | undefined, id: string): boolean {
    return Boolean(this.cfg.zapnuto && relace && (this.nabidky.get(this.klic(relace, id))?.do ?? 0) > this.ted());
  }

  /** Stejné ID pacienta se mohlo v jiné kartě objevit s jiným datem narození. */
  platnyVyber(relace: string | undefined, id: string, revize: string | undefined): boolean {
    return !!relace && !!revize && this.nabidnut(relace, id) && this.nabidky.get(this.klic(relace, id))?.revize === revize;
  }

  /** Volá se těsně před zápisem nové návštěvy. Po úspěchu volající nabídku zneplatní. */
  vybrat(relace: string | undefined, id: string, revize: string | undefined, jmeno: string, vek: string, oddeleni: string): string {
    if (!this.platnyVyber(relace, id, revize)) throw chyba();
    const vazba = this.overit(relace, id, jmeno, vek, oddeleni);
    if (!vazba) throw chyba();
    return vazba;
  }

  zapomenout(relace: string | undefined, id: string): void {
    if (relace) this.nabidky.delete(this.klic(relace, id));
  }

  /** Ověření čerstvého čtení z nemocnice před sestavením profilu nebo historie. */
  overitCteni(relace: string | undefined, d: PacientFhir): void {
    if (!relace) throw chyba();
    const klic = this.klic(relace, d.id);
    try {
      this.overit(relace, d.id, d.jmeno, String(d.vek ?? ''), this.cfg.oddeleni ?? '');
      if (this.nabidky.get(klic)?.narozeni !== otisk(klic, d.narozeni ?? '')) throw chyba();
    } catch (e) {
      this.nabidky.delete(klic);
      throw e;
    }
  }

  overit(relace: string | undefined, id: string, jmeno: string, vek: string, oddeleni: string): string | undefined {
    if (!relace || !this.cfg.zapnuto || (this.cfg.oddeleni && this.cfg.oddeleni !== oddeleni)) throw chyba();
    const klic = this.klic(relace, id);
    const nabidka = this.nabidky.get(klic);
    if (!nabidka || nabidka.do <= this.ted() || nabidka.totoznost !== otisk(klic, jmeno.trim(), vek.trim())) throw chyba();
    return nabidka.vazba;
  }
}
