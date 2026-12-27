/** Účty: první správce, přihlášení, zámek, hesla, PINy a správa uživatelů (kontrakt shared/ucty.ts). */
import { randomBytes, randomUUID } from 'node:crypto';
import { zapsatCinnost } from '../audit.js';
import {
  ROLE_POPIS, type NovyUzivatel, type PrvniSpravce, type RoleUctu, type SpravovanyUcet, type UcetSHeslem, type UcetStav, type UpravaUzivatele,
  type UzivatelVerejny, type ZaznamCinnosti,
} from '../../shared/ucty.js';
import { COST, docasneHeslo, hashovat, overitDelkuHesla, sedi } from './hesla.js';
import { MAX_POKUSU, Pokusy } from './pokusy.js';
import { SpravaRelaci, type Relace } from './relace.js';
import { ChybaUctu, klicLoginu, POSKOZENO, UlozisteUzivatelu, verejny, type Uzivatel } from './uloziste.js';

export const SPATNE_PRIHLASENI = 'Nesprávné osobní číslo nebo heslo.';
export const MOC_POKUSU = 'Příliš mnoho pokusů. Zkuste to za 5 minut.';
export const POSLEDNI_SPRAVCE = 'Musí zůstat aspoň jeden aktivní správce. Nejdřív přidejte nebo aktivujte dalšího.';
const BEZ_ODDELENI = 'Sestra musí mít aspoň jedno oddělení';
const NEPLATNE_ODDELENI = 'Vybrané oddělení není v aktuálním seznamu. Zkontrolujte přiřazení účtu.';
const ZMENA_UCTU = 'Účet se mezitím změnil. Před dalším pokusem zkontrolujte jeho stav.';
const KONTROLA_RELACI_MS = 5_000;

export type Zapis = (z: Omit<ZaznamCinnosti, 'cas'>) => unknown;

export interface VolbyUctu {
  soubor: string;
  /** Seznam platný v okamžiku zápisu. Samostatné testy účtů mohou běžet bez nastavení Centra. */
  oddeleni?: () => readonly string[];
  now?: () => number;
  /** jen testy; v aplikaci vždy 12 */
  cost?: number;
  zapsat?: Zapis;
}

/** přihlášení přinášející požadavek: token z cookie a jeho relace */
export interface Prihlaseny {
  token: string;
  relace: Relace;
  uzivatel: Uzivatel;
}

export interface NovePrihlaseni {
  token: string;
  stav: UcetStav;
}

export class ZmenaPohledu extends ChybaUctu {
  constructor() {
    super(409, 'Přihlášení nebo oprávnění se změnilo. Obnovte účet a zkuste to znovu.');
  }
}

/** Relace se mění na místě. Porovnáváme hodnoty z počátku požadavku i po zamčení a opětovném odemčení. */
export function zachytitPristup({ relace, uzivatel }: Prihlaseny) {
  const { id, revizePohledu, zamceno } = relace;
  const prava = (u: Uzivatel) => JSON.stringify([u.id, u.role, u.oddeleni, u.musi_zmenit_heslo]);
  const puvodni = prava(uzivatel);
  return (p: Prihlaseny | undefined): Prihlaseny => {
    if (!p) throw new ChybaUctu(401, 'Přihlaste se.');
    if (!zamceno && p.relace.zamceno) throw new ChybaUctu(423, 'Obrazovka je zamčená.');
    if (p.relace.id !== id || p.relace.revizePohledu !== revizePohledu || p.relace.zamceno !== zamceno
      || prava(p.uzivatel) !== puvodni) throw new ZmenaPohledu();
    return p;
  };
}

/** do záznamu jen id a jméno, nikdy celý objekt (hashe) */
const kdo = (u: Pick<Uzivatel, 'id' | 'jmeno'>) => ({ id: u.id, jmeno: u.jmeno });
const osoba = (u: Uzivatel) => `${u.jmeno} (${u.osobni_cislo})`;
const cistaOddeleni = (role: RoleUctu, oddeleni: string[]) =>
  (role === 'spravce' ? [] : [...new Set(oddeleni.map((o) => o.trim()).filter(Boolean))]);

export class SluzbaUctu {
  readonly uloziste: UlozisteUzivatelu;
  readonly relace: SpravaRelaci;
  private readonly pokusy: Pokusy;
  private readonly now: () => number;
  private readonly cost: number;
  private readonly zapis: Zapis;
  private readonly oddeleni: VolbyUctu['oddeleni'];
  /** i neznámé osobní číslo stojí jedno bcrypt porovnání, ať se existence nepozná z času */
  private readonly falesnyHash: Promise<string>;

  constructor(volby: VolbyUctu) {
    this.now = volby.now ?? Date.now;
    this.cost = volby.cost ?? COST;
    this.oddeleni = volby.oddeleni;
    this.zapis = volby.zapsat ?? ((z) => zapsatCinnost(z));
    this.uloziste = new UlozisteUzivatelu(volby.soubor);
    this.pokusy = new Pokusy(this.now);
    this.relace = new SpravaRelaci(this.now, {
      zamceni: (r) => this.zaznamRelace(r, 'zamceni', 'Obrazovka zamčena po 15 min nečinnosti'),
      vyprseni: (r) => this.zaznamRelace(r, 'odhlaseni', 'Přihlášení vypršelo po 12 hodinách'),
    });
    this.falesnyHash = hashovat(randomBytes(24).toString('base64url'), this.cost);
  }

  /** zámek a vypršení se projeví do 5 s i na obrazovce, která nic neposílá; vrací zastavení */
  spustit(): () => void {
    const casovac = setInterval(() => {
      // výjimka v časovači by shodila celý server i s bránou pro medvídky
      try {
        this.relace.zkontrolovat();
      } catch (e) {
        console.error(`Kontrola přihlášení selhala (${(e as Error).name}).`);
      }
    }, KONTROLA_RELACI_MS);
    casovac.unref();
    return () => clearInterval(casovac);
  }

  /** záznam činnosti, který nesmí zastavit práci (plný disk nesmí zablokovat sestru) */
  zaznam(z: Omit<ZaznamCinnosti, 'cas'>): void {
    try {
      this.zapis(z);
    } catch (e) {
      console.error(`Záznam činností se nepodařilo zapsat (${(e as NodeJS.ErrnoException).code ?? 'chyba'}).`);
    }
  }

  /** záznam, bez kterého se akce nesmí stát (zobrazení přepisu) */
  zaznamPovinny(z: Omit<ZaznamCinnosti, 'cas'>): void {
    this.zapis(z);
  }

  private zaznamRelace(r: Relace, akce: ZaznamCinnosti['akce'], popis: string): void {
    const u = this.uloziste.podleId(r.uzivatelId);
    if (u) this.zaznam({ uzivatel: kdo(u), akce, popis });
  }

  /* ------------------------------------------------------------- relace */

  /** platná relace aktivního uživatele (i zamčená) */
  prihlaseny(token: string | undefined): Prihlaseny | undefined {
    const relace = this.relace.najit(token);
    const uzivatel = relace && this.uloziste.podleId(relace.uzivatelId);
    return relace && uzivatel?.aktivni ? { token: token!, relace, uzivatel } : undefined;
  }

  stav(token: string | undefined): UcetStav {
    const p = this.prihlaseny(token);
    return {
      prvniSpusteni: !this.uloziste.poskozeno && this.uloziste.pocet() === 0,
      uzivatel: p ? verejny(p.uzivatel) : null,
      zamceno: p?.relace.zamceno ?? false,
      ...(p && { revize_pohledu: p.relace.revizePohledu }),
    };
  }

  private novaRelace(u: Uzivatel, puvodniToken: string | undefined): NovePrihlaseni {
    if (puvodniToken) this.relace.ukoncit(puvodniToken); // „Přepnout uživatele“
    const prihlasen = this.uloziste.upravit(u.id, { posledni_prihlaseni: this.iso() });
    const { token } = this.relace.vytvorit(u.id);
    this.zaznam({ uzivatel: kdo(prihlasen), akce: 'prihlaseni', popis: `Přihlášení: ${osoba(prihlasen)}` });
    return { token, stav: this.stav(token) };
  }

  odhlasit(token: string | undefined): void {
    const p = this.prihlaseny(token);
    if (token) this.relace.ukoncit(token);
    if (p) this.zaznam({ uzivatel: kdo(p.uzivatel), akce: 'odhlaseni', popis: `Odhlášení: ${osoba(p.uzivatel)}` });
  }

  /* ---------------------------------------------------------- přihlášení */

  async prvniSpravce(data: PrvniSpravce, puvodniToken?: string): Promise<NovePrihlaseni> {
    const overitPrazdno = () => {
      if (this.uloziste.poskozeno) throw new ChybaUctu(503, POSKOZENO);
      if (this.uloziste.pocet() > 0) throw new ChybaUctu(409, 'První správce už existuje. Přihlaste se.');
    };
    overitPrazdno();
    overitDelkuHesla(data.heslo, 'heslo');
    const heslo_hash = await hashovat(data.heslo, this.cost);
    overitPrazdno(); // souběžný požadavek mohl být rychlejší
    const u = this.zalozit({ jmeno: data.jmeno, osobni_cislo: data.osobni_cislo, role: 'spravce', oddeleni: [], heslo_hash, pin_hash: null, musi_zmenit_heslo: false });
    this.zaznam({ uzivatel: kdo(u), akce: 'uzivatel_vytvoren', popis: `Vytvořen první správce: ${osoba(u)}` });
    return this.novaRelace(u, puvodniToken);
  }

  async prihlasit(osobniCislo: string, heslo: string, puvodniToken?: string): Promise<NovePrihlaseni> {
    if (this.uloziste.poskozeno) throw new ChybaUctu(503, POSKOZENO);
    const klic = klicLoginu(osobniCislo);
    const pokus = this.pokusy.zacit(klic);
    if (!pokus.smi) throw new ChybaUctu(429, MOC_POKUSU);
    const u = this.uloziste.podleLoginu(osobniCislo);
    const shoda = await sedi(heslo, u?.heslo_hash ?? await this.falesnyHash);
    // během porovnávání mohl účet někdo deaktivovat nebo resetovat
    const nyni = u && this.uloziste.podleId(u.id);
    if (!shoda || !nyni?.aktivni || nyni.heslo_hash !== u!.heslo_hash) {
      // Před prvním správcem by samotný audit po restartu vypadal jako obnova bez účtů.
      if (!this.uloziste.pocet()) throw new ChybaUctu(401, SPATNE_PRIHLASENI);
      // zadaný text se nezapisuje, pokud nepatří účtu: do pole pro číslo se snadno napíše heslo
      const koho = u ? osoba(u) : 'neznámé osobní číslo';
      this.zaznam({ uzivatel: null, akce: 'prihlaseni_neuspesne', popis: `Neúspěšné přihlášení: ${koho}${pokus.posledni ? '; zablokováno na 5 minut' : ''}` });
      throw new ChybaUctu(401, SPATNE_PRIHLASENI);
    }
    this.pokusy.smazat(klic);
    return this.novaRelace(nyni, puvodniToken);
  }

  /** Ověří heslo nebo PIN a vrátí kontrolu pro okamžik zápisu po případném výpočtu nového hashe. */
  private async overitPrihlaseneho(p: Prihlaseny, zadane: string, hash: 'heslo_hash' | 'pin_hash', chyba: { zprava: string; pole: string; popis: string }) {
    const overit = zachytitPristup(p);
    const klic = klicLoginu(p.uzivatel.osobni_cislo);
    const pokus = this.pokusy.zacit(klic);
    if (!pokus.smi) throw new ChybaUctu(429, MOC_POKUSU);
    const puvodni = p.uzivatel[hash]!;
    const shoda = await sedi(zadane, puvodni);
    const nyni = overit(this.prihlaseny(p.token));
    if (!shoda || nyni.uzivatel[hash] !== puvodni) {
      if (hash === 'pin_hash') nyni.relace.spatnePiny++;
      this.zaznam({ uzivatel: kdo(nyni.uzivatel), akce: 'prihlaseni_neuspesne', popis: `${chyba.popis}: ${osoba(nyni.uzivatel)}${pokus.posledni ? '; zablokováno na 5 minut' : ''}` });
      // 400, ne 401: přihlášení platí dál, jen tenhle údaj je špatně
      throw new ChybaUctu(400, chyba.zprava, { [chyba.pole]: chyba.zprava });
    }
    this.pokusy.smazat(klic);
    return (iZamcena = false) => {
      const aktualni = overit(this.prihlaseny(p.token));
      if (aktualni.relace.zamceno && !iZamcena) throw new ChybaUctu(423, 'Obrazovka je zamčená.');
      if (aktualni.uzivatel.heslo_hash !== p.uzivatel.heslo_hash || aktualni.uzivatel.pin_hash !== p.uzivatel.pin_hash) {
        throw new ZmenaPohledu();
      }
      return aktualni;
    };
  }

  /** „Zamknout obrazovku“: sestra odchází od sdíleného počítače */
  zamknout(p: Prihlaseny): UcetStav {
    if (!p.relace.zamceno) {
      this.relace.zamknout(p.relace);
      this.zaznam({ uzivatel: kdo(p.uzivatel), akce: 'zamceni', popis: 'Obrazovka zamčena ručně' });
    }
    return this.stav(p.token);
  }

  async odemknout(p: Prihlaseny, udaje: { pin?: string; heslo?: string }): Promise<UcetStav> {
    // Po uspání nebo výpadku sítě může být zamčená zatím jen obrazovka klienta.
    // I tehdy musí každé odemčení prokázat znalost PINu nebo hesla.
    let predZapisem: (iZamcena: boolean) => Prihlaseny;
    if (udaje.pin !== undefined) {
      if (!p.uzivatel.pin_hash) throw new ChybaUctu(400, 'PIN nemáte nastavený. Zadejte heslo.');
      // čtyři číslice se nesmí dát hádat dál ani po vypršení pauzy
      if (p.relace.spatnePiny >= MAX_POKUSU) throw new ChybaUctu(429, 'PIN je po 5 špatných pokusech vypnutý. Zadejte heslo.');
      predZapisem = await this.overitPrihlaseneho(p, udaje.pin, 'pin_hash', { zprava: 'Nesprávný PIN.', pole: 'pin', popis: 'Neúspěšné odemčení PINem' });
    } else {
      predZapisem = await this.overitPrihlaseneho(p, udaje.heslo ?? '', 'heslo_hash', { zprava: 'Nesprávné heslo.', pole: 'heslo', popis: 'Neúspěšné odemčení heslem' });
    }
    const overeny = predZapisem(true);
    this.relace.odemknout(overeny.relace);
    this.zaznam({ uzivatel: kdo(overeny.uzivatel), akce: 'odemceni', popis: `Odemčení obrazovky ${udaje.pin !== undefined ? 'PINem' : 'heslem'}` });
    return this.stav(overeny.token);
  }

  async zmenitHeslo(p: Prihlaseny, stare: string, nove: string): Promise<UcetStav> {
    overitDelkuHesla(nove, 'nove');
    if (stare === nove) {
      const zprava = 'Nové heslo se musí lišit od starého.';
      throw new ChybaUctu(400, zprava, { nove: zprava });
    }
    const predZapisem = await this.overitPrihlaseneho(p, stare, 'heslo_hash', { zprava: 'Staré heslo nesouhlasí.', pole: 'stare', popis: 'Neúspěšná změna hesla' });
    const heslo_hash = await hashovat(nove, this.cost);
    const nyni = predZapisem();
    const u = this.uloziste.upravit(nyni.uzivatel.id, { heslo_hash, musi_zmenit_heslo: false });
    this.relace.ukoncitUzivatele(u.id, nyni.relace); // kdo znal staré heslo, je venku
    this.relace.obnovit(nyni.relace);
    this.zaznam({ uzivatel: kdo(u), akce: 'heslo_zmeneno', popis: 'Změna vlastního hesla' });
    return this.stav(p.token);
  }

  async nastavitPin(p: Prihlaseny, pin: string | null, heslo: string): Promise<UcetStav> {
    const predZapisem = await this.overitPrihlaseneho(p, heslo, 'heslo_hash', { zprava: 'Nesprávné heslo.', pole: 'heslo', popis: 'Neúspěšná změna PINu' });
    const pin_hash = pin === null ? null : await hashovat(pin, this.cost);
    const nyni = predZapisem();
    const u = this.uloziste.upravit(nyni.uzivatel.id, { pin_hash });
    nyni.relace.spatnePiny = 0;
    this.zaznam({ uzivatel: kdo(u), akce: 'pin_zmenen', popis: pin === null ? 'Zrušení PINu' : 'Nastavení PINu' });
    return this.stav(p.token);
  }

  /* ----------------------------------------------------- správa (správce) */

  // Úložiště po úspěšném zápisu nahradí právě změněný objekt. Revize se do něj nikdy nezapisuje.
  private readonly revizeUctu = new WeakMap<Uzivatel, string>();

  private revize(u: Uzivatel): string {
    let hodnota = this.revizeUctu.get(u);
    if (!hodnota) {
      hodnota = randomUUID();
      this.revizeUctu.set(u, hodnota);
    }
    return hodnota;
  }

  private spravovany(u: Uzivatel): SpravovanyUcet {
    return { ...verejny(u), revize_uctu: this.revize(u) };
  }

  private vysledekZmeny(u: Uzivatel, revize: string | undefined) {
    return revize === undefined ? verejny(u) : this.spravovany(u);
  }

  private sHeslem(u: Uzivatel, docasne_heslo: string): UcetSHeslem {
    return { uzivatel: this.spravovany(u), docasne_heslo };
  }

  seznam(sRevizi = false): UzivatelVerejny[] {
    return this.uloziste.vsichni().map((u) => sRevizi ? this.spravovany(u) : verejny(u))
      .sort((a, b) => a.jmeno.localeCompare(b.jmeno, 'cs'));
  }

  private overitOddeleni(role: RoleUctu, oddeleni: string[]): void {
    if (role === 'spravce') return;
    if (!oddeleni.length) throw new ChybaUctu(400, BEZ_ODDELENI, { oddeleni: BEZ_ODDELENI });
    const platna = this.oddeleni?.();
    if (platna && oddeleni.some((nazev) => !platna.includes(nazev))) {
      throw new ChybaUctu(400, NEPLATNE_ODDELENI, { oddeleni: NEPLATNE_ODDELENI });
    }
  }

  /** HTTP vždy předává celou relaci. I při přímém volání služby znovu přečteme práva správce. */
  private kontrolaSpravce(spravce: Prihlaseny | UzivatelVerejny) {
    let cist: () => Uzivatel;
    if ('relace' in spravce) {
      const overit = zachytitPristup(spravce);
      cist = () => {
        const p = overit(this.prihlaseny(spravce.token));
        if (p.relace.zamceno) throw new ChybaUctu(423, 'Obrazovka je zamčená.');
        return p.uzivatel;
      };
    } else {
      cist = () => this.najit(spravce.id);
    }
    return () => {
      const u = cist();
      if (!u.aktivni || u.role !== 'spravce' || u.musi_zmenit_heslo) throw new ZmenaPohledu();
      return u;
    };
  }

  async vytvorit(spravce: Prihlaseny | UzivatelVerejny, data: NovyUzivatel, sRevizi = false) {
    const predZapisem = this.kontrolaSpravce(spravce);
    const volne = () => {
      if (this.uloziste.podleLoginu(data.osobni_cislo)) {
        const zprava = 'Uživatel s tímto osobním číslem už existuje.';
        throw new ChybaUctu(409, zprava, { osobni_cislo: zprava });
      }
    };
    const oddeleni = cistaOddeleni(data.role, data.oddeleni);
    this.overitOddeleni(data.role, oddeleni);
    volne();
    const docasne_heslo = docasneHeslo();
    const heslo_hash = await hashovat(docasne_heslo, this.cost);
    const pin_hash = data.pin ? await hashovat(data.pin, this.cost) : null;
    // Během výpočtu mohl jiný správce odebrat oddělení nebo obsadit osobní číslo.
    const autor = predZapisem();
    this.overitOddeleni(data.role, oddeleni);
    volne();
    const u = this.zalozit({ jmeno: data.jmeno, osobni_cislo: data.osobni_cislo, role: data.role, oddeleni, heslo_hash, pin_hash, musi_zmenit_heslo: true });
    this.zaznam({ uzivatel: kdo(autor), akce: 'uzivatel_vytvoren', popis: `Vytvořen účet ${osoba(u)}: ${this.popisRole(u)}` });
    return sRevizi ? this.sHeslem(u, docasne_heslo) : { uzivatel: verejny(u), docasne_heslo };
  }

  upravit(spravce: UzivatelVerejny, id: string, data: UpravaUzivatele, revize?: string): UzivatelVerejny {
    const puvodni = this.najit(id, revize);
    const role = data.role ?? puvodni.role;
    const oddeleni = cistaOddeleni(role, data.oddeleni ?? puvodni.oddeleni);
    this.overitOddeleni(role, oddeleni);
    if (role !== 'spravce') this.hlidatPoslednihoSpravce(puvodni);
    const u = this.uloziste.upravit(id, { jmeno: data.jmeno ?? puvodni.jmeno, role, oddeleni });
    this.relace.obnovitUzivatele(id); // otevřené obrazovky hned uvidí jen to, co smí teď
    const zmeny = [
      u.jmeno !== puvodni.jmeno ? `jméno ${puvodni.jmeno} → ${u.jmeno}` : '',
      this.popisRole(u) !== this.popisRole(puvodni) ? `${this.popisRole(puvodni)} → ${this.popisRole(u)}` : '',
    ].filter(Boolean);
    if (zmeny.length) this.zaznam({ uzivatel: kdo(spravce), akce: 'uzivatel_upraven', popis: `Upraven účet ${osoba(u)}: ${zmeny.join('; ')}` });
    return this.vysledekZmeny(u, revize);
  }

  async resetHesla(spravce: Prihlaseny, id: string, revize?: string): Promise<{ docasne_heslo: string } | UcetSHeslem> {
    const predZapisem = this.kontrolaSpravce(spravce);
    const puvodni = this.najit(id, revize);
    if (revize !== undefined && !puvodni.aktivni) {
      throw new ChybaUctu(409, 'Deaktivovanému účtu nelze vystavit dočasné heslo.');
    }
    // jinak by se jediný správce mohl odhlásit dřív, než si nové heslo opíše
    if (id === spravce.uzivatel.id) throw new ChybaUctu(409, 'Své heslo změníte v nabídce Změnit heslo.');
    const docasne_heslo = docasneHeslo();
    const heslo_hash = await hashovat(docasne_heslo, this.cost);
    const autor = predZapisem();
    // Úložiště při zápisu nahradí právě měněný záznam. Nepřepsat mezitím dokončený reset ani jinou úpravu účtu.
    if (this.uloziste.podleId(id) !== puvodni) throw new ChybaUctu(409, ZMENA_UCTU);
    const u = this.uloziste.upravit(id, { heslo_hash, pin_hash: null, musi_zmenit_heslo: true });
    this.relace.ukoncitUzivatele(id);
    this.pokusy.smazat(klicLoginu(u.osobni_cislo));
    this.zaznam({ uzivatel: kdo(autor), akce: 'heslo_reset', popis: `Reset hesla: ${osoba(u)}` });
    return revize === undefined ? { docasne_heslo } : this.sHeslem(u, docasne_heslo);
  }

  deaktivovat(spravce: UzivatelVerejny, id: string, revize?: string): UzivatelVerejny {
    const puvodni = this.najit(id, revize);
    if (!puvodni.aktivni) return this.vysledekZmeny(puvodni, revize);
    this.hlidatPoslednihoSpravce(puvodni);
    const u = this.uloziste.upravit(id, { aktivni: false });
    this.relace.ukoncitUzivatele(id);
    this.zaznam({ uzivatel: kdo(spravce), akce: 'uzivatel_deaktivovan', popis: `Deaktivován účet ${osoba(u)}` });
    return this.vysledekZmeny(u, revize);
  }

  aktivovat(spravce: UzivatelVerejny, id: string, revize?: string): UzivatelVerejny {
    const puvodni = this.najit(id, revize);
    if (puvodni.aktivni) return this.vysledekZmeny(puvodni, revize);
    this.overitOddeleni(puvodni.role, puvodni.oddeleni);
    const u = this.uloziste.upravit(id, { aktivni: true });
    this.pokusy.smazat(klicLoginu(u.osobni_cislo));
    this.zaznam({ uzivatel: kdo(spravce), akce: 'uzivatel_aktivovan', popis: `Aktivován účet ${osoba(u)}` });
    return this.vysledekZmeny(u, revize);
  }

  private najit(id: string, revize?: string): Uzivatel {
    const u = this.uloziste.podleId(id);
    if (revize !== undefined && (!u || this.revize(u) !== revize)) throw new ChybaUctu(409, ZMENA_UCTU);
    if (!u) throw new ChybaUctu(404, 'Uživatel nebyl nalezen.');
    return u;
  }

  /** `u` přijde o roli nebo o aktivitu: nesmí to být poslední aktivní správce */
  private hlidatPoslednihoSpravce(u: Uzivatel): void {
    if (u.role !== 'spravce' || !u.aktivni) return;
    if (this.uloziste.vsichni().some((j) => j.id !== u.id && j.aktivni && j.role === 'spravce')) return;
    throw new ChybaUctu(409, POSLEDNI_SPRAVCE);
  }

  private popisRole(u: Uzivatel): string {
    return u.role === 'spravce' ? ROLE_POPIS.spravce : `${ROLE_POPIS.sestra} (${u.oddeleni.join(', ')})`;
  }

  private zalozit(zaklad: Omit<Uzivatel, 'id' | 'aktivni' | 'vytvoreno' | 'posledni_prihlaseni'>): Uzivatel {
    const u: Uzivatel = { ...zaklad, id: `uz-${randomBytes(8).toString('hex')}`, aktivni: true, vytvoreno: this.iso(), posledni_prihlaseni: null };
    this.uloziste.pridat(u);
    return u;
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }
}
