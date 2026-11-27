/**
 * Počítadlo a čas „Nové dítě" pro každé zařízení (data/zive.json, přežije restart).
 * Živý stav medvídků drží link/spravce.ts.
 */
import { nactiText, zapisAtomicky } from './soubory.js';

interface NoveDite {
  nove_dite_seq: number;
  nove_dite_cas: string;
  /** při „Nové dítě" běžel rozhovor: co z něj ještě přijde, patří předchozímu dítěti */
  dobiha?: boolean;
}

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

  /**
   * ms posledního „Nové dítě"; události starší než tohle patří předchozímu dítěti. Zaokrouhleno
   * dolů na celé sekundy: medvídek posílá čas v sekundách a po „Vydat" může začít mluvit hned.
   */
  casNovehoDitete(id: string): number {
    const cas = this.deti.get(id)?.nove_dite_cas;
    return cas ? Math.floor(Date.parse(cas) / 1000) * 1000 : 0;
  }

  dobiha(id: string): boolean {
    return this.deti.get(id)?.dobiha === true;
  }

  /** rozhovor předchozího dítěte skončil (nebo už začal nový) */
  dobehlo(id: string): void {
    const d = this.deti.get(id);
    if (!d?.dobiha) return;
    delete d.dobiha;
    this.ulozit();
  }

  noveDite(id: string, bezelRozhovor = false): void {
    this.deti.set(id, {
      nove_dite_seq: this.seq(id) + 1,
      nove_dite_cas: new Date(this.now()).toISOString(),
      ...(bezelRozhovor ? { dobiha: true } : {}),
    });
    this.ulozit();
  }

  private ulozit(): void {
    zapisAtomicky(this.soubor, `${JSON.stringify(Object.fromEntries(this.deti), null, 2)}\n`);
  }
}
