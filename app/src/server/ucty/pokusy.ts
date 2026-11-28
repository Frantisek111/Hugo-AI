/**
 * Zámek proti hádání: 5 špatných pokusů na jedno osobní číslo → 5 min pauza (přihlášení, odemčení i ověření hesla).
 * Pokus se započítá PŘED ověřením (to je asynchronní), jinak by 100 souběžných požadavků limit obešlo.
 */
export const MAX_POKUSU = 5;
export const PAUZA_MS = 5 * 60_000;
const MAX_ZAZNAMU = 10_000;

export class Pokusy {
  private zaznamy = new Map<string, { pocet: number; blokovanoDo: number }>();

  constructor(private readonly now: () => number) {}

  /** false = teď se zkoušet nesmí. `posledni` = tímto pokusem začala pauza (platí, pokud nevyjde). */
  zacit(klic: string): { smi: boolean; posledni: boolean } {
    const ted = this.now();
    let z = this.zaznamy.get(klic);
    if (z?.blokovanoDo && z.blokovanoDo <= ted) z = undefined;
    if (z?.blokovanoDo) return { smi: false, posledni: false };
    z ??= { pocet: 0, blokovanoDo: 0 };
    z.pocet++;
    if (z.pocet >= MAX_POKUSU) z.blokovanoDo = ted + PAUZA_MS;
    this.zaznamy.delete(klic);
    this.zaznamy.set(klic, z);
    // smyšlená osobní čísla nesmí zaplnit paměť: zahodí se nejdéle nezkoušené
    if (this.zaznamy.size > MAX_ZAZNAMU) this.zaznamy.delete(this.zaznamy.keys().next().value!);
    return { smi: true, posledni: z.blokovanoDo > 0 };
  }

  /** po správném heslu nebo po resetu hesla správcem */
  smazat(klic: string): void {
    this.zaznamy.delete(klic);
  }
}
