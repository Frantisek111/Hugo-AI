/**
 * Počítadlo a čas „Nové dítě" pro každé zařízení (data/zive.json, přežije restart).
 * Živý stav medvídků drží link/spravce.ts.
 */
import { nactiText, zapisAtomicky } from './soubory.js';

interface NoveDite { nove_dite_seq: number; nove_dite_cas: string }

export class Zive {
  private deti = new Map<string, NoveDite>();

  constructor(private readonly soubor: string, private readonly now: () => number) {
    try {
      const text = nactiText(soubor);
      if (text) this.deti = new Map(Object.entries(JSON.parse(text) as Record<string, NoveDite>));
    } catch {
      console.warn('Soubor data/zive.json je poškozený, počítadlo „Nové dítě" začíná znovu.');
    }
  }

  seq(id: string): number {
    return this.deti.get(id)?.nove_dite_seq ?? 0;
  }

  /** ms posledního „Nové dítě"; události starší než tohle patří předchozímu dítěti */
  casNovehoDitete(id: string): number {
    const cas = this.deti.get(id)?.nove_dite_cas;
    return cas ? Date.parse(cas) : 0;
  }

  noveDite(id: string): void {
    this.deti.set(id, { nove_dite_seq: this.seq(id) + 1, nove_dite_cas: new Date(this.now()).toISOString() });
    zapisAtomicky(this.soubor, `${JSON.stringify(Object.fromEntries(this.deti), null, 2)}
`);
  }
}
