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
  private readonly nabidky = new Map<string, { totoznost: string; do: number }>();

  constructor(private readonly cfg: Pick<IrisConfig, 'zapnuto' | 'oddeleni'>, private readonly ted = Date.now) {}

  nabidnout(relace: string | undefined, deti: PacientFhir[]): PacientFhir[] {
    if (!relace || !this.cfg.zapnuto) return [];
    const ted = this.ted();
    // Po opakovaném načtení jde položka na konec. Nejstarší tak zůstávají na začátku.
    for (const [klic, nabidka] of this.nabidky) {
      if (nabidka.do > ted) break;
      this.nabidky.delete(klic);
    }
    const platne = deti.filter((d) => d.id && d.jmeno.trim() && (d.vek === null || (Number.isInteger(d.vek) && d.vek >= 0 && d.vek <= 18)));
    for (const d of platne) {
      const klic = otisk(relace, d.id);
      this.nabidky.delete(klic);
      this.nabidky.set(klic, { totoznost: otisk(klic, d.jmeno.trim(), String(d.vek ?? '')), do: ted + PLATNOST });
      if (this.nabidky.size > LIMIT) this.nabidky.delete(this.nabidky.keys().next().value!);
    }
    return this.cfg.oddeleni ? platne.map((d) => ({ ...d, oddeleni: this.cfg.oddeleni })) : platne;
  }

  nabidnut(relace: string | undefined, id: string): boolean {
    return Boolean(relace && (this.nabidky.get(otisk(relace, id))?.do ?? 0) > this.ted());
  }

  overit(relace: string | undefined, id: string, jmeno: string, vek: string, oddeleni: string): void {
    if (!relace || !this.cfg.zapnuto || (this.cfg.oddeleni && this.cfg.oddeleni !== oddeleni)) throw chyba();
    const klic = otisk(relace, id);
    const nabidka = this.nabidky.get(klic);
    if (!nabidka || nabidka.do <= this.ted() || nabidka.totoznost !== otisk(klic, jmeno.trim(), vek.trim())) throw chyba();
  }
}
