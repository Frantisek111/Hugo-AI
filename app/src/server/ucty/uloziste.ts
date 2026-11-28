/**
 * Úložiště uživatelů: data/uzivatele.json (atomický zápis, 0600). Čte se jen při startu, píše jen tento proces.
 * Poškozený soubor NENÍ „žádní uživatelé“: jinak by si kdokoli u počítače založil nového správce.
 * Uživatelé se nikdy nemažou (kvůli historii), jen deaktivují.
 */
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { RoleUctu, type UzivatelVerejny } from '../../shared/ucty.js';
import { zapisAtomicky } from '../events/soubory.js';

const Uzivatel = z.object({
  id: z.string().min(1),
  jmeno: z.string(),
  osobni_cislo: z.string().min(1),
  role: RoleUctu,
  oddeleni: z.array(z.string()),
  aktivni: z.boolean(),
  musi_zmenit_heslo: z.boolean(),
  vytvoreno: z.string(),
  posledni_prihlaseni: z.string().nullable(),
  heslo_hash: z.string().min(1),
  pin_hash: z.string().nullable(),
});
export type Uzivatel = z.infer<typeof Uzivatel>;

export class ChybaUctu extends Error {
  constructor(readonly statusCode: number, zprava: string, readonly pole?: Record<string, string>) {
    super(zprava);
  }
}

export const POSKOZENO = 'Soubor s účty je poškozený. Obraťte se na správce počítače.';

/** vše, co smí opustit server; hashe nikdy (výčtem, ať se nové pole neprozradí samo) */
export function verejny(u: Uzivatel): UzivatelVerejny {
  return {
    id: u.id, jmeno: u.jmeno, osobni_cislo: u.osobni_cislo, role: u.role, oddeleni: [...u.oddeleni],
    aktivni: u.aktivni, ma_pin: u.pin_hash !== null, musi_zmenit_heslo: u.musi_zmenit_heslo,
    vytvoreno: u.vytvoreno, posledni_prihlaseni: u.posledni_prihlaseni,
  };
}

/** přihlašovací jméno bez ohledu na velikost písmen */
export const klicLoginu = (osobniCislo: string) => osobniCislo.trim().toLowerCase();

export class UlozisteUzivatelu {
  private uzivatele: Uzivatel[] = [];
  readonly poskozeno: boolean = false;

  constructor(private readonly soubor: string) {
    if (!existsSync(soubor)) return;
    try {
      this.uzivatele = z.array(Uzivatel).parse(JSON.parse(readFileSync(soubor, 'utf8')));
    } catch {
      this.poskozeno = true;
      console.error('Soubor data/uzivatele.json se nepodařilo načíst. Přihlášení je vypnuté, dokud ho neopravíte.');
    }
  }

  pocet(): number {
    return this.uzivatele.length;
  }

  vsichni(): Uzivatel[] {
    return [...this.uzivatele];
  }

  podleId(id: string): Uzivatel | undefined {
    return this.uzivatele.find((u) => u.id === id);
  }

  podleLoginu(osobniCislo: string): Uzivatel | undefined {
    const klic = klicLoginu(osobniCislo);
    return this.uzivatele.find((u) => klicLoginu(u.osobni_cislo) === klic);
  }

  pridat(u: Uzivatel): void {
    this.ulozit([...this.uzivatele, u]);
  }

  upravit(id: string, zmena: Partial<Omit<Uzivatel, 'id'>>): Uzivatel {
    const puvodni = this.podleId(id);
    if (!puvodni) throw new ChybaUctu(404, 'Uživatel nebyl nalezen.');
    const novy = { ...puvodni, ...zmena };
    this.ulozit(this.uzivatele.map((u) => (u.id === id ? novy : u)));
    return novy;
  }

  /** paměť se změní až po úspěšném zápisu */
  private ulozit(dalsi: Uzivatel[]): void {
    if (this.poskozeno) throw new ChybaUctu(503, POSKOZENO);
    zapisAtomicky(this.soubor, `${JSON.stringify(dalsi, null, 2)}\n`);
    this.uzivatele = dalsi;
  }
}
