/**
 * Kniha upozornění: data/upozorneni.jsonl (UpozorneniZaznam), stav se skládá přehráním řádků.
 * Běžně se jen doplňuje; mazání (retence, „Nové dítě") soubor přepíše, aby slova dítěte zmizela i z disku.
 */
import { randomBytes } from 'node:crypto';
import {
  Upozorneni, UROVEN_PORADI, vyssiUroven, type UpozorneniZaznam, type Uroven,
} from '../../shared/udalosti.js';
import { normalizujText } from '../ai/klasifikator.js';
import { jakoRadky, nactiRadky, pridejRadek, zapisAtomicky } from '../events/soubory.js';

/** značka medvídka a klasifikátor ke stejné větě v tomhle okně dají jedno upozornění */
export const OKNO_SPOJENI_MS = 2 * 60_000;

/** Věty se porovnávají podle začátku: citace od medvídka bývá zkrácená víc než uložená replika. */
export const klicVety = (veta: string) => normalizujText(veta).slice(0, 600);

export interface Hlaseni {
  zarizeni: string;
  nazev_zarizeni: string;
  umisteni: string;
  cas: string;
  uroven: Uroven;
  popis: string;
  citace: string;
  replika_id?: string;
  zdroj: 'medvidek' | 'klasifikator';
  duvod?: string;
}

export type Akce = 'nove' | 'zmena';

/** nevyřízená nahoře, pak naléhavost, pak nejnovější */
export function seradit(seznam: Upozorneni[]): Upozorneni[] {
  return seznam.sort((a, b) =>
    Number(a.stav !== 'nove') - Number(b.stav !== 'nove')
    || UROVEN_PORADI[b.uroven] - UROVEN_PORADI[a.uroven]
    || b.cas.localeCompare(a.cas));
}

/** Nevyřízené naléhavé a „ponechat pro hlášení" se nemažou nikdy. */
export const jeChranene = (u: Upozorneni) => u.ponechat || (u.uroven === 'nalehave' && u.stav === 'nove');

function pouzitZmenu(u: Upozorneni, zmena: Partial<Upozorneni>): Upozorneni {
  const nove = { ...u, ...zmena };
  // znovuotevřené upozornění nemá, kdo by ho převzal (undefined v JSON zmizí, proto to řeší přehrání)
  if (zmena.stav === 'nove') {
    delete nove.prevzal;
    delete nove.prevzato_cas;
  }
  return nove;
}

export class KnihaUpozorneni {
  private mapa = new Map<string, Upozorneni>();

  constructor(
    private readonly soubor: string,
    private readonly now: () => number,
    private readonly naZmenu: (akce: Akce, u: Upozorneni) => void,
  ) {
    let vadne = 0;
    for (const radek of nactiRadky(soubor) as UpozorneniZaznam[]) {
      if (radek?.typ === 'nove') {
        const u = Upozorneni.safeParse(radek.upozorneni);
        if (u.success) this.mapa.set(u.data.id, u.data);
        else vadne++;
      } else if (radek?.typ === 'zmena') {
        const u = this.mapa.get(radek.id);
        if (u) this.mapa.set(u.id, pouzitZmenu(u, radek.zmena));
      } else if (radek?.typ === 'smazano') {
        this.mapa.delete(radek.id);
      }
    }
    if (vadne) console.warn(`upozorneni.jsonl: ${vadne} neplatných záznamů přeskočeno.`);
  }

  vse(): Upozorneni[] {
    return seradit([...this.mapa.values()].map((u) => ({ ...u })));
  }

  ziskej(id: string): Upozorneni | undefined {
    const u = this.mapa.get(id);
    return u && { ...u };
  }

  /** Založí nové upozornění, nebo ho spojí s existujícím ke stejné větě. Platí vyšší úroveň. */
  nahlasit(h: Hlaseni): Upozorneni {
    const stare = this.najdiKeSpojeni(h);
    if (!stare) {
      const { zdroj, ...zbytek } = h;
      const u = Upozorneni.parse({ ...zbytek, zdroj, id: `u-${randomBytes(8).toString('hex')}`, stav: 'nove', eskalovano: false, ponechat: false });
      this.zapsat({ typ: 'nove', upozorneni: u });
      this.mapa.set(u.id, u);
      this.naZmenu('nove', { ...u });
      return { ...u };
    }

    const zmena: Partial<Upozorneni> = {};
    const uroven = vyssiUroven(stare.uroven, h.uroven);
    if (uroven !== stare.uroven) {
      zmena.uroven = uroven;
      // personál převzal něco méně vážného: musí to uvidět znovu
      if (stare.stav === 'prevzato') Object.assign(zmena, { stav: 'nove', eskalovano: false });
    }
    if (stare.zdroj !== 'oba' && stare.zdroj !== h.zdroj) zmena.zdroj = 'oba';
    // krátký popis od medvídka má přednost před zdůvodněním klasifikátoru
    if (h.zdroj === 'medvidek' && stare.zdroj === 'klasifikator' && h.popis) zmena.popis = h.popis;
    if (!stare.duvod && h.duvod) zmena.duvod = h.duvod;
    if (!stare.replika_id && h.replika_id) zmena.replika_id = h.replika_id;
    return Object.keys(zmena).length ? this.zmenit(stare.id, zmena) : { ...stare };
  }

  private najdiKeSpojeni(h: Hlaseni): Upozorneni | undefined {
    const veta = klicVety(h.citace);
    const kdy = Date.parse(h.cas);
    return [...this.mapa.values()].reverse().find((u) =>
      u.zarizeni === h.zarizeni
      && Math.abs(Date.parse(u.cas) - kdy) <= OKNO_SPOJENI_MS
      && klicVety(u.citace) === veta
      // bez citace spojíme jen opravdu totéž
      && (veta !== '' || u.popis === h.popis));
  }

  prevzit(id: string, jmeno: string): Upozorneni | undefined {
    const u = this.mapa.get(id);
    if (!u) return undefined;
    if (u.stav === 'prevzato') return { ...u };
    return this.zmenit(id, { stav: 'prevzato', prevzal: jmeno, prevzato_cas: new Date(this.now()).toISOString() });
  }

  ponechat(id: string, ponechat: boolean): Upozorneni | undefined {
    const u = this.mapa.get(id);
    if (!u) return undefined;
    return u.ponechat === ponechat ? { ...u } : this.zmenit(id, { ponechat });
  }

  /** označí naléhavá, která nikdo nepřevzal déle než limit; vrátí nově eskalovaná */
  eskalovat(limitS: number): Upozorneni[] {
    return [...this.mapa.values()]
      .filter((u) => u.uroven === 'nalehave' && u.stav === 'nove' && !u.eskalovano && this.now() - Date.parse(u.cas) >= limitS * 1000)
      .map((u) => this.zmenit(u.id, { eskalovano: true }));
  }

  /** smaže vybraná upozornění; chráněná nikdy, ani když je filtr vybere */
  smazat(filtr: (u: Upozorneni) => boolean): number {
    const pryc = [...this.mapa.values()].filter((u) => !jeChranene(u) && filtr(u));
    if (!pryc.length) return 0;
    const zustanou = [...this.mapa.values()].filter((u) => !pryc.includes(u));
    zapisAtomicky(this.soubor, jakoRadky(zustanou.map((u): UpozorneniZaznam => ({ typ: 'nove', upozorneni: u }))));
    for (const u of pryc) this.mapa.delete(u.id);
    return pryc.length;
  }

  private zmenit(id: string, zmena: Partial<Upozorneni>): Upozorneni {
    const nove = pouzitZmenu(this.mapa.get(id)!, zmena);
    this.zapsat({ typ: 'zmena', id, cas: new Date(this.now()).toISOString(), zmena });
    this.mapa.set(id, nove);
    this.naZmenu('zmena', { ...nove });
    return { ...nove };
  }

  private zapsat(zaznam: UpozorneniZaznam): void {
    pridejRadek(this.soubor, zaznam);
  }
}
