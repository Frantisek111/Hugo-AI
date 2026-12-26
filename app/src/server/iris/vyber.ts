import { createHash } from 'node:crypto';
import type { PacientFhir } from '../../shared/iris.js';
import { StorageError } from '../storage/index.js';
import type { IrisConfig } from './config.js';

const PLATNOST = 15 * 60_000;
const LIMIT = 4096;
const otisk = (...udaje: string[]) => createHash('sha256').update(JSON.stringify(udaje)).digest('hex');
const chyba = () => new StorageError(409, 'Údaje z nemocničního systému nelze ověřit. Vyberte dítě znovu na správném oddělení.');

/**
 * Nabídka z nemocničního systému je platná jen ve stejné relaci. Uchováváme krátce pouze otisky,
 * bez jmen, věku a identifikátorů. Změnu údajů u stejného pacienta zachytí druhý otisk.
 * Při předání již založené návštěvy se totožnost ověřuje proti knize návštěv.
 */
export class VyberPacienta {
  private readonly nabidky = new Map<string, { totoznost: string; narozeni: string; do: number }>();

  constructor(private readonly cfg: Pick<IrisConfig, 'zapnuto' | 'oddeleni'>, private readonly ted = Date.now) {}

  nabidnout(relace: string | undefined, deti: PacientFhir[]): PacientFhir[] {
    if (!relace || !this.cfg.zapnuto) return [];
    const ted = this.ted();
    // Po opakovaném načtení jde položka na konec. Nejstarší tak zůstávají na začátku.
    for (const [klic, nabidka] of this.nabidky) {
      if (nabidka.do > ted) break;
      this.nabidky.delete(klic);
    }
    const duplicity = new Set(deti.filter((d, i) => deti.findIndex((p) => p.id === d.id) !== i).map((d) => d.id));
    for (const id of duplicity) this.nabidky.delete(otisk(relace, id));
    const platne = deti.filter((d) => d.id && !duplicity.has(d.id) && d.jmeno.trim()
      && (d.vek === null || (Number.isInteger(d.vek) && d.vek >= 0 && d.vek <= 18)));
    for (const d of platne) {
      const klic = otisk(relace, d.id);
      this.nabidky.delete(klic);
      this.nabidky.set(klic, {
        totoznost: otisk(klic, d.jmeno.trim(), String(d.vek ?? '')),
        narozeni: otisk(klic, d.narozeni ?? ''), do: ted + PLATNOST,
      });
      if (this.nabidky.size > LIMIT) this.nabidky.delete(this.nabidky.keys().next().value!);
    }
    return this.cfg.oddeleni ? platne.map((d) => ({ ...d, oddeleni: this.cfg.oddeleni })) : platne;
  }

  nabidnut(relace: string | undefined, id: string): boolean {
    return Boolean(relace && (this.nabidky.get(otisk(relace, id))?.do ?? 0) > this.ted());
  }

  zapomenout(relace: string | undefined, id: string): void {
    if (relace) this.nabidky.delete(otisk(relace, id));
  }

  /** Ověření čerstvého čtení z nemocnice před sestavením profilu nebo historie. */
  overitCteni(relace: string | undefined, d: PacientFhir): void {
    if (!relace) throw chyba();
    const klic = otisk(relace, d.id);
    try {
      this.overit(relace, d.id, d.jmeno, String(d.vek ?? ''), this.cfg.oddeleni ?? '');
      if (this.nabidky.get(klic)?.narozeni !== otisk(klic, d.narozeni ?? '')) throw chyba();
    } catch (e) {
      this.nabidky.delete(klic);
      throw e;
    }
  }

  overit(relace: string | undefined, id: string, jmeno: string, vek: string, oddeleni: string): void {
    if (!relace || !this.cfg.zapnuto || (this.cfg.oddeleni && this.cfg.oddeleni !== oddeleni)) throw chyba();
    const klic = otisk(relace, id);
    const nabidka = this.nabidky.get(klic);
    if (!nabidka || nabidka.do <= this.ted() || nabidka.totoznost !== otisk(klic, jmeno.trim(), vek.trim())) throw chyba();
  }
}
