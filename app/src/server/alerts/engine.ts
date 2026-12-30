/**
 * Kniha upozornění: data/upozorneni.jsonl (UpozorneniZaznam), stav se skládá přehráním řádků.
 * Běžně se jen doplňuje; mazání (retence, „Nové dítě") soubor přepíše, aby slova dítěte zmizela i z disku.
 */
import { randomBytes } from 'node:crypto';
import {
  KRATCE_MAX, Upozorneni, UPOZORNENI_Z_DOMOVA, UROVEN_PORADI, vyssiUroven, type UpozorneniZaznam, type Uroven,
} from '../../shared/udalosti.js';
import { normalizujText } from '../ai/klasifikator.js';
import { jakoRadky, nactiRadky, pridejRadek, zapisAtomicky } from '../events/soubory.js';
import { kratceRychle, type Kratce } from './kratce.js';

// Revize patří jen odemčenému pohledu. Ani neplatná revize na disku nesmí skrýt volání.
const UlozeneUpozorneni = Upozorneni.omit({ revize_vyreseni: true });

/** značka medvídka a klasifikátor ke stejné větě v tomhle okně dají jedno upozornění */
export const OKNO_SPOJENI_MS = 2 * 60_000;
/** i uvnitř jednoho rozhovoru: po takhle dlouhé pauze už vznikne nové upozornění (pojistka při ztraceném konci) */
const TICHO_V_ROZHOVORU_MS = 10 * 60_000;

/** Věty se porovnávají podle začátku: citace od medvídka bývá zkrácená víc než uložená replika. */
export const klicVety = (veta: string) => normalizujText(veta).slice(0, 600);

/** FÁZE 8: okno, ve kterém se velmi podobné upozornění od stejného medvídka neukáže znovu */
export const OKNO_PODOBNE_MS = 3 * 60_000;

/** podobnost dvou popisů 0–1 (Dice nad dvojicemi písmen, bez diakritiky a interpunkce) */
export function podobnostPopisu(a: string, b: string): number {
  const norm = (t: string) => normalizujText(t).replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y || x.includes(y) || y.includes(x)) return 1;
  const dvojice = (t: string) => { const m = new Map<string, number>(); for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const dx = dvojice(x);
  const dy = dvojice(y);
  let spolecne = 0;
  for (const [k, n] of dx) spolecne += Math.min(n, dy.get(k) ?? 0);
  return (2 * spolecne) / Math.max(1, x.length - 1 + y.length - 1);
}
export const PRAH_PODOBNOSTI = 0.75;

export interface Hlaseni {
  zarizeni: string;
  /** Naléhavé hlášení ze zápůjčky domů, bez přepisu a vazby na dítě na oddělení. */
  domov?: boolean;
  /** Opožděná naléhavá zpráva z předchozí návštěvy. */
  predchozi?: boolean;
  /** Není bezpečně znám původní příjemce ani místo. */
  neurcene?: boolean;
  nazev_zarizeni: string;
  umisteni: string;
  cas: string;
  uroven: Uroven;
  popis: string;
  citace: string;
  replika_id?: string;
  zdroj: 'medvidek' | 'klasifikator';
  duvod?: string;
  /** začátek probíhajícího rozhovoru (ms); bez něj se spojuje jen podle věty */
  konverzaceOd?: number;
  /** FÁZE 4: medvídek přivolává sestru; chybí = výchozí podle úrovně (viz vychoziVolat) */
  volat?: boolean;
  /** FÁZE 6: prosba dítěte (deka, pití…) + vzkaz pro sestru */
  prosba?: boolean;
  vzkaz?: string;
  /** oddělení zařízení (filtr sester) */
  oddeleni?: string;
  /** FÁZE 11: křestní jméno dítěte (CHILD_NAME), jen aby se nedostalo do `kratce`; neukládá se */
  jmeno_ditete?: string;
}

/** FÁZE 11: lepší krátký text na pozadí (Claude); null = nechat, co je. Nesmí zdržet vznik upozornění. */
export type KratceNaPozadi = (u: Upozorneni, jmeno: string) => Promise<Kratce | null>;

/** FÁZE 4: eskalace přivolání bez „Jdu tam“ */
export const ESKALACE_VOLANI_S: Record<Uroven, number> = { info: 60, dulezite: 60, nalehave: 20 };

/** Chybí-li volat (starší firmware, nebo jen klasifikátor): naléhavé vždy volá, ostatní ne. */
export const vychoziVolat = (h: Pick<Hlaseni, 'volat' | 'uroven'> & { prosba?: boolean }) => h.volat ?? (h.uroven === 'nalehave' || h.prosba === true);

/** nevyřízené = čeká na „Jdu tam“ (nove) nebo už někdo jde (jde); 'prevzato' je stará hodnota = jde */
export const jeNevyrizene = (u: Pick<Upozorneni, 'stav'>) => u.stav === 'nove' || u.stav === 'jde' || u.stav === 'prevzato';

export type Akce = 'nove' | 'zmena';

/** nevyřízená nahoře, pak naléhavost, pak nejnovější */
export function seradit(seznam: Upozorneni[]): Upozorneni[] {
  return seznam.sort((a, b) =>
    Number(a.stav !== 'nove') - Number(b.stav !== 'nove')
    || Number(!jeNevyrizene(a)) - Number(!jeNevyrizene(b))
    || Number(!a.volat) - Number(!b.volat)
    || UROVEN_PORADI[b.uroven] - UROVEN_PORADI[a.uroven]
    || b.cas.localeCompare(a.cas));
}

/** Starší klient potvrzoval i tiché poznámky. Do vyřešení chráníme jen převzaté naléhavé volání. */
export const jePrevzateNalehaveVolani = (u: Upozorneni) =>
  u.stav === 'prevzato' && u.uroven === 'nalehave' && vychoziVolat(u);

/** Nevyřízené naléhavé a „ponechat pro hlášení" se nemažou nikdy. */
export const jeChranene = (u: Upozorneni) =>
  u.ponechat || (u.uroven === 'nalehave' && (u.stav === 'nove' || u.stav === 'jde')) || jePrevzateNalehaveVolani(u);

function pouzitZmenu(u: Upozorneni, zmena: Partial<Upozorneni>): Upozorneni {
  const nove = { ...u, ...zmena };
  // znovuotevřené upozornění nemá, kdo by ho převzal (undefined v JSON zmizí, proto to řeší přehrání)
  if (zmena.stav === 'nove') {
    delete nove.prevzal;
    delete nove.prevzato_cas;
    delete nove.jde_kdo;
    delete nove.jde_cas;
    delete nove.vyreseno_kdo;
    delete nove.vyreseno_cas;
    delete nove.poznamka;
    delete nove.eskalovano_cas;
  }
  return nove;
}

// Opakování vrací dobu původní reakce. Starší záznamy mohou postrádat její čas.
function dobaReakce(u: Upozorneni, odpoved: string | undefined): number {
  const ms = odpoved ? Date.parse(odpoved) - Date.parse(u.cas) : 0;
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0;
}

export class KnihaUpozorneni {
  private mapa = new Map<string, Upozorneni>();
  /** Jen pro server. Opakování po ztrátě potvrzení musí poznat i po smazání přepisu a restartu. */
  private prijate = new Map<string, Set<string>>();
  /** které věty už upozornění obsahuje a kdy přišla poslední (jen v paměti, po restartu stačí citace) */
  private spojene = new Map<string, { vety: Set<string>; posledni: number }>();
  /** rozběhnuté dotazy na krátký text (testy a vypnutí na ně počkají) */
  private naPozadi = new Set<Promise<void>>();

  constructor(
    private readonly soubor: string,
    private readonly now: () => number,
    private readonly naZmenu: (akce: Akce, u: Upozorneni) => void,
    private readonly kratceNaPozadi?: KratceNaPozadi,
    private readonly predani: (id: string) => number = () => 0,
  ) {
    let vadne = 0;
    for (const radek of nactiRadky(soubor) as UpozorneniZaznam[]) {
      if (radek?.typ === 'nove') {
        const u = UlozeneUpozorneni.safeParse(radek.upozorneni);
        if (!u.success) { vadne++; continue; }
        const zaznam = u.data;
        if (Array.isArray(radek.prijate)) {
          for (const klic of radek.prijate) this.zapamatovat(zaznam.id, klic);
        }
        // Původní verze zápůjček psala tuto přesnou šablonu bez příznaku. Samotné místo nestačí.
        if (zaznam.domov == null && zaznam.umisteni === 'Doma' && zaznam.uroven === 'nalehave'
          && vychoziVolat(zaznam) && zaznam.zdroj === 'medvidek' && zaznam.citace === ''
          && zaznam.popis === 'Naléhavé upozornění ze zápůjčky domů') zaznam.domov = true;
        // Zápis zive.json může předběhnout úklid upozorneni.jsonl. Staré záznamy bez čísla nelze
        // po předání bezpečně přiřadit podle času, zvlášť když obě děti mluvily ve stejné sekundě.
        if (!zaznam.domov && (zaznam.predchozi || (radek.predani ?? 0) !== this.predani(zaznam.zarizeni))) {
          zaznam.predchozi = true;
          delete zaznam.replika_id;
        }
        this.mapa.set(zaznam.id, zaznam);
      } else if (radek?.typ === 'zmena') {
        const u = this.mapa.get(radek.id);
        if (u) {
          this.zapamatovat(u.id, radek.prijata);
          const dalsi = pouzitZmenu(u, radek.zmena);
          delete dalsi.revize_vyreseni;
          if (u.predchozi) delete dalsi.replika_id;
          this.mapa.set(u.id, dalsi);
        }
      } else if (radek?.typ === 'smazano') {
        this.mapa.delete(radek.id);
        this.prijate.delete(radek.id);
      }
    }
    // Starý formát volat neznal. Až po přehrání změn známe konečnou úroveň i případné výslovné false.
    for (const u of this.mapa.values()) u.volat ??= vychoziVolat(u);
    if (vadne) console.warn(`upozorneni.jsonl: ${vadne} neplatných záznamů přeskočeno.`);
  }

  private zapamatovat(id: string, klic?: string): void {
    if (typeof klic !== 'string' || !/^\d{1,20}-\d{1,20}$/.test(klic)) return;
    const zpravy = this.prijate.get(id) ?? new Set<string>();
    zpravy.add(klic);
    this.prijate.set(id, zpravy);
  }

  uzPrijato(zarizeni: string, klic: string): boolean {
    for (const [id, zpravy] of this.prijate) {
      if (zpravy.has(klic) && this.mapa.get(id)?.zarizeni === zarizeni) return true;
    }
    return false;
  }

  vse(): Upozorneni[] {
    return seradit([...this.mapa.values()].map((u) => ({ ...u })));
  }

  ziskej(id: string): Upozorneni | undefined {
    const u = this.mapa.get(id);
    return u && { ...u };
  }

  /**
   * Založí nové upozornění, nebo hlášení přidá k existujícímu: ke stejné větě (značka medvídka
   * a klasifikátor), nebo k nevyřízenému ze stejného rozhovoru. Platí vyšší úroveň. Když ji hlášení
   * zvýší, ohlásí se znovu jako 'nove' (jen to v UI pípne) a ukáže se věta, která ji zvýšila.
   */
  nahlasit(h: Hlaseni, klic?: string): Upozorneni {
    // Opakované zprávy ze zápůjčky rozlišuje služba Domov podle ID události.
    // Šablona i medvídek mohou být stejné i pro různé rodiny. Nepoužívat přepis ani klasifikátor.
    if (h.domov) {
      return this.zalozit({
        zarizeni: h.zarizeni, nazev_zarizeni: h.nazev_zarizeni, oddeleni: h.oddeleni ?? '',
        domov: true, umisteni: 'Doma', cas: h.cas, uroven: 'nalehave', volat: true,
        popis: UPOZORNENI_Z_DOMOVA, citace: '', zdroj: 'medvidek',
      });
    }
    if (h.neurcene) {
      // Slova dítěte, název, oddělení ani pokoj nelze převzít z dnešního nastavení.
      return this.zalozit({
        zarizeni: h.zarizeni, nazev_zarizeni: h.zarizeni, oddeleni: '', umisteni: '',
        predchozi: true, neurcene: true, cas: h.cas, uroven: h.uroven, volat: vychoziVolat(h),
        popis: 'Ověřte, odkud upozornění přišlo. Medvídek už může být jinde.', citace: '', zdroj: h.zdroj,
      }, klic);
    }
    if (h.predchozi) {
      // Známe původní místo. Nevytváříme vazbu ani na přepis, ani na nový pokoj.
      return this.zalozit({
        zarizeni: h.zarizeni, nazev_zarizeni: h.nazev_zarizeni, oddeleni: h.oddeleni ?? '',
        predchozi: true, umisteni: h.umisteni, cas: h.cas, uroven: h.uroven, volat: vychoziVolat(h),
        // Přímé varování z medvídka má vlastní znění. Pozdní klasifikace už nesmí vracet slova ani zdůvodnění.
        popis: h.zdroj === 'medvidek' && h.popis ? h.popis : 'Naléhavé upozornění z předchozího rozhovoru.',
        citace: h.zdroj === 'medvidek' ? h.citace : '', zdroj: h.zdroj,
      }, klic);
    }
    const veta = klicVety(h.citace);
    const kdy = Date.parse(h.cas);
    // prosba je samostatná žádost (deka, pití…): nespojuje se s jiným upozorněním z rozhovoru, jen se stejnou větou
    const vyzadujeNevyrizene = h.prosba === true || vychoziVolat(h);
    const stare = this.najdiKVete(h, veta, kdy, vyzadujeNevyrizene)
      ?? (h.prosba ? undefined : this.najdiVRozhovoru(h, kdy, vyzadujeNevyrizene))
      ?? this.najdiPodobny(h, kdy, vyzadujeNevyrizene);
    const jmeno = h.jmeno_ditete ?? '';
    if (!stare) {
      const { konverzaceOd: _od, prosba, vzkaz, jmeno_ditete: _jmeno, ...udaje } = h;
      const zaklad = {
        ...udaje, volat: vychoziVolat(h), oddeleni: h.oddeleni ?? '',
        ...(prosba ? { prosba: true, vzkaz: (vzkaz ?? '').trim().slice(0, 300) } : {}),
      };
      // krátký text hned (pravidla, jinak zkrácený popis): upozornění se kvůli němu nikdy nezdrží
      const { zPravidel, ...kratce } = kratceRychle(zaklad, jmeno);
      const u = this.zalozit({ ...zaklad, ...kratce }, klic);
      if (!zPravidel) this.vylepsitKratce(u, jmeno);
      return u;
    }

    const zmena: Partial<Upozorneni> = {};
    const stejnaVeta = klicVety(stare.citace) === veta;
    const uroven = vyssiUroven(stare.uroven, h.uroven);
    const zvyseni = uroven !== stare.uroven;
    if (zvyseni) {
      zmena.uroven = uroven;
      // personál převzal / vyřešil něco méně vážného: musí to uvidět znovu (kdo už jde, jde dál)
      if (stare.stav === 'prevzato' || stare.stav === 'vyreseno') Object.assign(zmena, { stav: 'nove', eskalovano: false });
    }
    // medvídek teď přivolává sestru, i když předtím jen poznamenal: z tichého upozornění je volání
    const volatNove = vychoziVolat(h) && !stare.volat;
    if (volatNove) {
      zmena.volat = true;
      if (stare.stav !== 'jde') Object.assign(zmena, { stav: 'nove', eskalovano: false });
    }
    if (h.prosba && !stare.prosba) {
      Object.assign(zmena, { prosba: true, vzkaz: (h.vzkaz ?? '').trim().slice(0, 300) });
      if (stare.stav === 'vyreseno' || stare.stav === 'prevzato') Object.assign(zmena, { stav: 'nove', eskalovano: false });
    }
    const podobne = podobnostPopisu(stare.popis, h.popis) >= PRAH_PODOBNOSTI;
    if (podobne) zmena.opakovani = (stare.opakovani ?? 1) + 1;
    if (stare.zdroj !== 'oba' && stare.zdroj !== h.zdroj) zmena.zdroj = 'oba';
    if (stejnaVeta) {
      // krátký popis od medvídka má přednost před zdůvodněním klasifikátoru
      if (h.zdroj === 'medvidek' && stare.zdroj === 'klasifikator' && h.popis) zmena.popis = h.popis;
      if (!stare.duvod && h.duvod) zmena.duvod = h.duvod;
      if (!stare.replika_id && h.replika_id) zmena.replika_id = h.replika_id;
    } else if (zvyseni && veta) {
      // naléhavý pruh nesmí citovat mírnou větu, která přišla dřív
      Object.assign(zmena, { citace: h.citace, popis: h.popis, duvod: h.duvod ?? '', replika_id: h.replika_id ?? '' });
    }
    // FÁZE 11: sloučený duplikát si nechá svoje kratce; nový text jen když se změnil popis (zvýšení), nebo chybí (stará data)
    let vylepsit = false;
    if (zmena.popis !== undefined || !stare.kratce) {
      const { zPravidel, ...kratce } = kratceRychle({ ...stare, ...zmena }, jmeno);
      if (kratce.kratce !== stare.kratce || kratce.ikona !== stare.ikona) Object.assign(zmena, kratce);
      vylepsit = !zPravidel;
    }

    const obsah = this.obsah(stare);
    obsah.vety.add(veta);
    obsah.posledni = Math.max(obsah.posledni, kdy);
    const prosbaNova = zmena.prosba === true;
    if (!klic && !Object.keys(zmena).length) return { ...stare };
    const nove = this.zmenit(stare.id, zmena, zvyseni || volatNove || prosbaNova ? 'nove' : 'zmena', klic);
    if (vylepsit) this.vylepsitKratce(nove, jmeno);
    return nove;
  }

  /**
   * FÁZE 11: pravidla nesedí → na pozadí lepší krátký text (Claude) a běžná změna 'zmena' (klienti ji dostanou živě).
   * Když mezitím přišel jiný text (zvýšení, smazání), odpověď se zahodí. Chyba nic nerozbije, zůstane zkrácený popis.
   */
  private vylepsitKratce(u: Upozorneni, jmeno: string): void {
    if (!this.kratceNaPozadi) return;
    const puvodni = u.kratce;
    const prace = Promise.resolve()
      .then(() => {
        const ted = this.mapa.get(u.id);
        return ted && !ted.predchozi && ted.kratce === puvodni ? this.kratceNaPozadi!({ ...u }, jmeno) : null;
      })
      .then((r) => {
        const ted = this.mapa.get(u.id);
        if (!r || !ted || ted.predchozi || ted.kratce !== puvodni || r.kratce.length > KRATCE_MAX) return;
        if (r.kratce === ted.kratce && r.ikona === ted.ikona) return;
        this.zmenit(u.id, { kratce: r.kratce, ikona: r.ikona });
      })
      .catch((e: unknown) => console.warn(`Krátký text upozornění: zůstává zkrácený popis (${e instanceof Error ? e.name : 'chyba'}).`))
      .finally(() => { this.naPozadi.delete(prace); });
    this.naPozadi.add(prace);
  }

  /** počká na rozběhnuté dotazy na krátký text */
  async dokoncit(): Promise<void> {
    while (this.naPozadi.size) await Promise.all(this.naPozadi);
  }

  private zalozit(udaje: Omit<Upozorneni, 'id' | 'stav' | 'eskalovano' | 'ponechat'>, klic?: string): Upozorneni {
    const u = UlozeneUpozorneni.parse({
      ...udaje, id: `u-${randomBytes(8).toString('hex')}`, stav: 'nove', eskalovano: false, ponechat: false,
    });
    this.zapsat(this.zaznam(u, klic));
    this.zapamatovat(u.id, klic);
    this.mapa.set(u.id, u);
    this.naZmenu('nove', { ...u });
    return { ...u };
  }

  private obsah(u: Upozorneni) {
    let o = this.spojene.get(u.id);
    if (!o) {
      o = { vety: new Set([klicVety(u.citace)]), posledni: Date.parse(u.cas) };
      this.spojene.set(u.id, o);
    }
    return o;
  }

  private najdiKVete(h: Hlaseni, veta: string, kdy: number, jenNevyrizene = false): Upozorneni | undefined {
    return [...this.mapa.values()].reverse().find((u) =>
      !u.domov && !u.predchozi && u.zarizeni === h.zarizeni
      && (!jenNevyrizene || jeNevyrizene(u))
      && Math.min(Math.abs(Date.parse(u.cas) - kdy), Math.abs(this.obsah(u).posledni - kdy)) <= OKNO_SPOJENI_MS
      && this.obsah(u).vety.has(veta)
      // bez citace spojíme jen opravdu totéž
      && (veta !== '' || u.popis === h.popis));
  }

  /** Podobné upozornění od stejného medvídka se do tří minut připojí k původnímu. */
  private najdiPodobny(h: Hlaseni, kdy: number, jenNevyrizene = false): Upozorneni | undefined {
    if (!h.popis.trim()) return undefined;
    return [...this.mapa.values()].reverse().find((u) =>
      !u.domov && !u.predchozi && u.zarizeni === h.zarizeni
      // prosba se slučuje jen s prosbou: jinak by vzkaz pro rodiče/kartu převzal cizí (důvěrný) popis
      && Boolean(u.prosba) === Boolean(h.prosba)
      && (!jenNevyrizene || jeNevyrizene(u))
      && Math.abs(Math.max(Date.parse(u.cas), this.obsah(u).posledni) - kdy) <= OKNO_PODOBNE_MS
      && podobnostPopisu(u.popis, h.popis) >= PRAH_PODOBNOSTI);
  }

  /** nejzávažnější nevyřízené upozornění, ke kterému v tomto rozhovoru už něco přišlo */
  private najdiVRozhovoru(h: Hlaseni, kdy: number, jenNevyrizene = false): Upozorneni | undefined {
    const od = h.konverzaceOd;
    if (od === undefined) return undefined;
    return seradit([...this.mapa.values()].filter((u) =>
      !u.domov && !u.predchozi && u.zarizeni === h.zarizeni && (jenNevyrizene ? jeNevyrizene(u) : u.stav === 'nove')
      && this.obsah(u).posledni >= od
      && Math.abs(kdy - this.obsah(u).posledni) <= TICHO_V_ROZHOVORU_MS))[0];
  }

  prevzit(id: string, jmeno: string): Upozorneni | undefined {
    const u = this.mapa.get(id);
    if (!u) return undefined;
    // Starší klient nesmí přepsat odpověď z nového klienta ani odvolat ochranu aktivního přivolání.
    if (u.stav !== 'nove') return { ...u };
    return this.zmenit(id, { stav: 'prevzato', prevzal: jmeno, prevzato_cas: new Date(this.now()).toISOString() });
  }

  /** „Jdu tam“: jen u přivolání, které ještě nikdo nevzal. Vrací i reakční dobu v sekundách. */
  jdu(id: string, kdo: string): { u: Upozorneni; reakce_s: number; uz: boolean } | undefined {
    const u = this.mapa.get(id);
    if (!u) return undefined;
    if (u.stav !== 'nove') {
      return { u: { ...u }, reakce_s: dobaReakce(u, u.jde_cas ?? u.prevzato_cas ?? u.vyreseno_cas), uz: true };
    }
    const kdy = new Date(this.now()).toISOString();
    const nove = this.zmenit(id, { stav: 'jde', jde_kdo: kdo, jde_cas: kdy });
    return { u: nove, reakce_s: dobaReakce(u, kdy), uz: false };
  }

  /** „Vyřešeno“ (+ volitelná poznámka). Funguje i bez „Jdu tam“ (tichá upozornění). */
  vyreseno(id: string, kdo: string, poznamka?: string): { u: Upozorneni; reakce_s: number; uz: boolean } | undefined {
    const u = this.mapa.get(id);
    if (!u) return undefined;
    if (u.stav === 'vyreseno') return { u: { ...u }, reakce_s: dobaReakce(u, u.vyreseno_cas), uz: true };
    const kdy = new Date(this.now()).toISOString();
    const zmena: Partial<Upozorneni> = { stav: 'vyreseno', vyreseno_kdo: kdo, vyreseno_cas: kdy };
    if (poznamka?.trim()) zmena.poznamka = poznamka.trim().slice(0, 300);
    return { u: this.zmenit(id, zmena), reakce_s: dobaReakce(u, kdy), uz: false };
  }

  /** FÁZE 4: přivolání bez „Jdu tam“ déle než ESKALACE_VOLANI_S → eskalace (vidí všichni). Vrací nově eskalovaná. */
  eskalovatVolani(): Upozorneni[] {
    return [...this.mapa.values()]
      .filter((u) => u.volat && u.stav === 'nove' && !u.eskalovano_cas
        && this.now() - Date.parse(u.cas) >= ESKALACE_VOLANI_S[u.uroven] * 1000)
      .map((u) => this.zmenit(u.id, { eskalovano: true, eskalovano_cas: new Date(this.now()).toISOString() }));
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

  private zaznam(u: Upozorneni, klic?: string): UpozorneniZaznam {
    // Pořadí zůstává na serveru. Do klientů patří pouze příznak dřívějšího hlášení.
    const prijate = klic ? [klic] : [...(this.prijate.get(u.id) ?? [])];
    return {
      typ: 'nove', upozorneni: u, ...(!u.domov && !u.predchozi ? { predani: this.predani(u.zarizeni) } : {}),
      ...(prijate.length ? { prijate } : {}),
    };
  }

  /** Všechny výzvy od předaného medvídka odpojíme od živé karty, i kdyby se úklid souboru nezdařil. */
  poPredani(id: string): void {
    let zmeneno = false;
    for (const u of this.mapa.values()) {
      if (u.zarizeni !== id || u.domov || u.predchozi) continue;
      const oddelene = { ...u, predchozi: true };
      delete oddelene.replika_id;
      this.mapa.set(u.id, oddelene);
      this.spojene.delete(u.id);
      zmeneno = true;
    }
    this.smazat((u) => u.zarizeni === id, zmeneno);
  }

  /** Smaže vybraná upozornění. Chráněná zůstanou včetně času pro eskalaci. */
  smazat(filtr: (u: Upozorneni) => boolean, prepsat = false): number {
    const pryc = new Set([...this.mapa.values()].filter((u) => !jeChranene(u) && filtr(u)));
    if (!pryc.size && !prepsat) return 0;
    const zustanou = [...this.mapa.values()].filter((u) => !pryc.has(u));
    zapisAtomicky(this.soubor, jakoRadky(zustanou.map((u) => this.zaznam(u))));
    for (const u of pryc) {
      this.mapa.delete(u.id);
      this.prijate.delete(u.id);
      this.spojene.delete(u.id);
    }
    return pryc.size;
  }

  private zmenit(id: string, zmena: Partial<Upozorneni>, akce: Akce = 'zmena', klic?: string): Upozorneni {
    const nove = pouzitZmenu(this.mapa.get(id)!, zmena);
    this.zapsat({ typ: 'zmena', id, cas: new Date(this.now()).toISOString(), zmena, ...(klic ? { prijata: klic } : {}) });
    this.zapamatovat(id, klic);
    this.mapa.set(id, nove);
    if (Object.keys(zmena).length) this.naZmenu(akce, { ...nove });
    return { ...nove };
  }

  private zapsat(zaznam: UpozorneniZaznam): void {
    pridejRadek(this.soubor, zaznam);
  }
}
