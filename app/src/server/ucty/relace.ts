/**
 * Relace přihlášených (jen v paměti, restart serveru všechny odhlásí).
 * Zámek po 15 min nečinnosti je trvalý, dokud ho neodemkne PIN nebo heslo; nejvýš 12 h celkem.
 */
import { randomBytes, randomUUID } from 'node:crypto';

export const ZAMEK_MS = 15 * 60_000;
export const MAX_RELACE_MS = 12 * 3_600_000;

/** otevřené SSE spojení relace */
export interface Odberatel {
  /** něco se u relace změnilo (zámek, role, oddělení): poslat nový pohled, nebo skončit */
  obnovit(): void;
  zavrit(): void;
}

export interface Relace {
  /** Neveřejný klíč pro požadavky v jednom odemčení. Přihlašovací cookie má vlastní token. */
  id: string;
  /** Veřejná revize pro porovnání účtu na stránce s účtem v cookie. Sama nic neopravňuje. */
  revizePohledu: string;
  readonly uzivatelId: string;
  readonly vytvoreno: number;
  posledniAktivita: number;
  zamceno: boolean;
  /** špatné PINy od posledního odemčení; po pěti už jen heslo */
  spatnePiny: number;
  odberatele: Set<Odberatel>;
}

export class SpravaRelaci {
  private relace = new Map<string, Relace>();

  constructor(
    private readonly now: () => number,
    private readonly udalosti: { zamceni(r: Relace): void; vyprseni(r: Relace): void },
  ) {}

  vytvorit(uzivatelId: string): { token: string; relace: Relace } {
    const token = randomBytes(32).toString('base64url');
    const ted = this.now();
    const relace: Relace = {
      id: randomBytes(9).toString('base64url'), uzivatelId, vytvoreno: ted, posledniAktivita: ted,
      revizePohledu: randomUUID(), zamceno: false, spatnePiny: 0, odberatele: new Set(),
    };
    this.relace.set(token, relace);
    return { token, relace };
  }

  /** platná relace s aktuálním stavem zámku, nebo undefined */
  najit(token: string | undefined): Relace | undefined {
    const r = token ? this.relace.get(token) : undefined;
    if (!r) return undefined;
    const ted = this.now();
    if (ted - r.vytvoreno >= MAX_RELACE_MS) {
      this.ukoncit(token!);
      this.udalosti.vyprseni(r);
      return undefined;
    }
    if (!r.zamceno && ted - r.posledniAktivita >= ZAMEK_MS) {
      this.zamknout(r);
      this.udalosti.zamceni(r);
    }
    return r;
  }

  /** po nečinnosti i na přání; otevřené obrazovce hned pošle zamčený pohled */
  zamknout(r: Relace): void {
    r.zamceno = true; // nejdřív příznak: obnovit() se vrací do najit()
    this.obnovit(r);
  }

  aktivita(r: Relace): void {
    if (!r.zamceno) r.posledniAktivita = this.now();
  }

  odemknout(r: Relace): void {
    // Starý výběr dítěte ani rozpracovaná žádost o aktualizaci po odemčení nepokračují.
    if (r.zamceno) r.id = randomBytes(9).toString('base64url');
    r.zamceno = false;
    r.spatnePiny = 0;
    r.posledniAktivita = this.now();
    this.obnovit(r);
  }

  obnovit(r: Relace): void {
    for (const o of [...r.odberatele]) o.obnovit();
  }

  obnovitUzivatele(uzivatelId: string): void {
    for (const r of this.relace.values()) {
      if (r.uzivatelId !== uzivatelId) continue;
      r.revizePohledu = randomUUID();
      this.obnovit(r);
    }
  }

  ukoncit(token: string): void {
    const r = this.relace.get(token);
    if (!r) return;
    this.relace.delete(token);
    for (const o of [...r.odberatele]) o.zavrit();
    r.odberatele.clear();
  }

  /** deaktivace, reset hesla (vše) nebo změna hesla (vše kromě té, ze které přišla) */
  ukoncitUzivatele(uzivatelId: string, krome?: Relace): void {
    for (const [token, r] of this.relace) if (r.uzivatelId === uzivatelId && r !== krome) this.ukoncit(token);
  }

  /** časovač: zamčené a prošlé relace se projeví i bez jakéhokoli požadavku */
  zkontrolovat(): void {
    for (const token of [...this.relace.keys()]) this.najit(token);
  }
}
