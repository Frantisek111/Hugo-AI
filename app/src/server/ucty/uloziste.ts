/**
 * Úložiště uživatelů: data/uzivatele.json (atomický zápis, 0600). Čte se jen při startu, píše jen tento proces.
 * Poškozený soubor NENÍ „žádní uživatelé“: jinak by si kdokoli u počítače založil nového správce.
 * Uživatelé se nikdy nemažou (kvůli historii), jen deaktivují.
 */
import { lstatSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { PrihlasovaciCislo, RoleUctu, type UzivatelVerejny } from '../../shared/ucty.js';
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

export const POSKOZENO = 'Účty nelze bezpečně načíst. Přihlášení je vypnuté. Požádejte správce počítače o kontrolu dat a obnovu z ověřené zálohy.';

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

/** První zápis už obsahuje správce. Při obnově nesmíme vybrat první ze dvou
 * shodných účtů ani načíst jen část seznamu. Deaktivované účty si ponechávají číslo. */
function platnySeznam(ucty: Uzivatel[]): boolean {
  const ids = new Set<string>();
  const loginy = new Set<string>();
  let maSpravce = false;
  for (const u of ucty) {
    const login = klicLoginu(u.osobni_cislo);
    if (!u.id.trim() || !login || ids.has(u.id) || loginy.has(login)) return false;
    ids.add(u.id);
    loginy.add(login);
    // Starší osobní číslo stačí přijmout při přihlášení. Pravidla pro založení nového účtu jsou přísnější.
    if (u.aktivni && u.role === 'spravce' && PrihlasovaciCislo.safeParse(u.osobni_cislo).success && u.heslo_hash.trim()) maSpravce = true;
  }
  return maSpravce;
}

export class UlozisteUzivatelu {
  private uzivatele: Uzivatel[] = [];
  private chybaSouboru = false;

  constructor(private readonly soubor: string) {
    try {
      const stav = lstatSync(soubor, { throwIfNoEntry: false });
      if (!stav) return;
      if (!stav.isFile()) throw new Error();
      const ucty = z.array(Uzivatel).parse(JSON.parse(readFileSync(soubor, 'utf8')));
      if (!platnySeznam(ucty)) throw new Error();
      this.uzivatele = ucty;
    } catch {
      this.zastavitPrihlaseni();
    }
  }

  private zastavitPrihlaseni(): void {
    this.chybaSouboru = true;
    console.error(POSKOZENO + ' Postup najdete v docs/KONTROLA.md.');
  }

  get poskozeno(): boolean {
    // Během průvodce se mohl na disku objevit obnovený soubor. Nepřepisujeme ho.
    if (!this.chybaSouboru && !this.uzivatele.length) {
      try {
        if (lstatSync(this.soubor, { throwIfNoEntry: false })) this.zastavitPrihlaseni();
      } catch {
        this.zastavitPrihlaseni();
      }
    }
    return this.chybaSouboru;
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
