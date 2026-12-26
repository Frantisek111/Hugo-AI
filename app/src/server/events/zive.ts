/**
 * Počítadlo a čas „Nové dítě" pro každé zařízení (data/zive.json, přežije restart).
 * Živý stav medvídků drží link/spravce.ts.
 */
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { DeviceMeta } from '../../shared/schema.js';
import { ChybaProvozu } from '../podminky.js';
import { nactiText, zapisAtomicky } from './soubory.js';

const Predani = z.object({
  nove_dite_seq: z.number().int().safe().positive(),
  nove_dite_cas: z.string().datetime({ offset: true }),
  /** Při „Nové dítě“ běžel rozhovor. Jeho konec ještě patří předchozímu dítěti. */
  dobiha: z.boolean().optional(),
});
const Soubor = z.record(DeviceMeta.shape.id, Predani);
type NoveDite = z.infer<typeof Predani>;

export class Zive {
  private deti = new Map<string, NoveDite>();

  constructor(private readonly soubor: string, private readonly now: () => number) {
    try {
      const text = nactiText(soubor);
      if (text || existsSync(soubor)) this.deti = new Map(Object.entries(Soubor.parse(JSON.parse(text))));
    } catch {
      // Při ztrátě hranice by opožděné zprávy mohly připadnout dalšímu dítěti.
      throw new ChybaProvozu('Předání medvídků nelze načíst. Před spuštěním zkontrolujte data/zive.json a zálohu.');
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
