/**
 * Kniha návštěv (FÁZE 5, kontrakt shared/vysetreni.ts): jedna návštěva = jedno dítě u jednoho medvídka.
 * data/navstevy.jsonl se jen doplňuje a stav se skládá přehráním. Jediná výjimka je anonymizace: ta soubor
 * přepíše celý, jinak by jméno a souhrn zůstaly na disku ve starších řádcích.
 */
import { randomUUID } from 'node:crypto';
import { jeKrokPro, type Jazyk, type Krok } from '../../shared/protokol.js';
import type { NovaNavsteva, PripravaKrok, StavNavstevy } from '../../shared/rodic.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { jakoRadky, nactiRadky, pridejRadek, zapisAtomicky } from '../events/soubory.js';

/** o kolik smí být zpráva „starší" než vydání a pořád patřit jemu (medvídek posílá celé sekundy) */
const TOLERANCE_MS = 1_000;
/** jak dlouho po vrácení ještě doplní souhrn a strach „po" právě ukončenou návštěvu */
const DOBIHANI_MS = 2 * 60_000;
/** návštěva bez vydání nemá „Vrátit": uzavře se sama po tomto tichu (jinak by se její souhrn nikdy neanonymizoval) */
export const NECINNOST_BEZ_VYDANI_MS = 60 * 60_000;
/** pojistka proti vadnému medvídkovi, ať soubor neroste donekonečna */
const MAX_ZAZNAMU = 200;

/** co o medvídkovi potřebuje návštěva vědět (z jeho aktuálního nastavení) */
export type ZarizeniNavstevy = Pick<Navsteva, 'zarizeni' | 'nazev_zarizeni' | 'oddeleni' | 'umisteni' | 'vysetreni' | 'jazyk'>;
export type VydaniNavstevy = ZarizeniNavstevy & Pick<Navsteva, 'dite_jmeno' | 'dite_vek'> & { fhir_patient?: string };
export type UpravaNavstevy = Partial<Pick<Navsteva, 'nazev_zarizeni' | 'umisteni' | 'vysetreni' | 'dite_jmeno' | 'dite_vek'> & { jazyk: Jazyk }>;

type MistoVolani = Pick<Navsteva, 'nazev_zarizeni' | 'oddeleni' | 'umisteni'>;

interface Zaznam {
  navsteva: Navsteva;
  /** Citlivá vazba na původní nabídku FHIR. Nikdy není součástí výstupu Navsteva. */
  vazba?: string;
  bezVydani: boolean;
  /** kdy se v návštěvě naposledy něco stalo (ms) */
  posledni: number;
}

type Radek =
  | { typ: 'nova'; navsteva: Navsteva; vazba?: string; bez_vydani?: boolean; posledni?: string }
  | { typ: 'zmena'; id: string; cas: string; zmena: Partial<Navsteva> };

const iso = (ms: number) => new Date(ms).toISOString();
const zacatek = (z: Zaznam) => Date.parse(z.navsteva.zacatek);
const naRadek = (z: Zaznam): Radek => ({
  typ: 'nova', navsteva: z.navsteva, ...(z.bezVydani ? { bez_vydani: true } : {}), posledni: iso(z.posledni),
  ...(z.vazba && z.navsteva.fhir_patient && !z.navsteva.anonymizovano ? { vazba: z.vazba } : {}),
});
// anonymní statistika zůstává: vyšetření, strach, počet připravených kroků, jestli byl plán (bez jeho textu)
const doRetence = (n: Navsteva): Navsteva => {
  const { fhir_patient, fhir_stav, posledni_hugo, rodic, planovano, ...statistika } = n;
  return {
    ...statistika, dite_jmeno: '', dite_vek: '', umisteni: '', souhrn: null, anonymizovano: true,
    ...(n.plan ? { plan: { ...n.plan, text: '' } } : {}),
  };
};

/** Zkontrolovat ještě před přepsáním údajů medvídka. Přípravu ani pozvánku nelze převést na jiné dítě. */
export function chybaPrirazeni(n: Navsteva | undefined, u: VydaniNavstevy): string | undefined {
  if (!n || n.zarizeni || n.konec !== null || n.anonymizovano) return 'Návštěva už není volná. Obnovte seznam návštěv.';
  if (u.oddeleni !== n.oddeleni) return 'Vyberte medvídka ze stejného oddělení jako návštěva.';
  if (u.dite_jmeno !== n.dite_jmeno || u.dite_vek !== n.dite_vek || u.vysetreni !== n.vysetreni
      || (u.fhir_patient !== undefined && u.fhir_patient !== n.fhir_patient)) {
    return 'Údaje dítěte se neshodují s návštěvou. Znovu vyberte správnou návštěvu.';
  }
}

/** FÁZE 9: stav návštěvy (shared/rodic.ts) z jejích údajů */
export function stavNavstevy(n: Pick<Navsteva, 'konec' | 'zarizeni' | 'faze_aktualni' | 'strach' | 'dokonceno'>): StavNavstevy {
  if (n.konec) return 'uzavreno';
  if (!n.zarizeni) return 'ceka';
  if (n.dokonceno || n.faze_aktualni === 'hotovo' || n.strach.po !== null) return 'hotovo';
  return 'probiha';
}

export class KnihaNavstev {
  /** Starší či importované řádky s neoprávněnou vazbou přepíšeme při nejbližší údržbě. */
  private docistitVazby = false;
  /** v pořadí vzniku */
  private readonly zaznamy = new Map<string, Zaznam>();
  /** id zařízení → id jeho probíhající návštěvy */
  private readonly probihajici = new Map<string, string>();
  /** FÁZE 7: stav zápisu do FHIR podle id návštěvy (doplní modul IRIS; bez něj nic) */
  private stavFhir: (id: string, oddeleni: string, zacatek: string) => Navsteva['fhir_stav'] | undefined = () => undefined;

  nastavStavFhir(f: (id: string, oddeleni: string, zacatek: string) => Navsteva['fhir_stav'] | undefined): void {
    this.stavFhir = f;
  }

  /** FÁZE 9: údaje o pozvánce rodiče (doplní modul rodic; kód nikdy) */
  private infoRodic: (id: string) => Navsteva['rodic'] | undefined = () => undefined;

  nastavInfoRodic(f: (id: string) => Navsteva['rodic'] | undefined): void {
    this.infoRodic = f;
  }

  /** výstup ven: kopie + odvozený stav + doplňky (FHIR, rodič, poslední věta Huga) */
  private vystup(z: Zaznam): Navsteva {
    const n = structuredClone(z.navsteva);
    // Starší Centrum přijalo i kroky jiného výkonu. Původní záznam na disku neměníme.
    if (!jeKrokPro(n.vysetreni, n.faze_aktualni)) n.faze_aktualni = null;
    n.casova_osa = (n.casova_osa ?? []).filter((bod) => jeKrokPro(n.vysetreni, bod.krok));
    if (n.priprava) n.priprava = n.priprava.filter((bod) => jeKrokPro(n.vysetreni, bod.krok));
    n.stav = stavNavstevy(n);
    const fhir = n.zarizeni && !n.anonymizovano ? this.stavFhir(n.id, n.oddeleni, n.zacatek) : undefined;
    if (fhir) n.fhir_stav = fhir;
    else delete n.fhir_stav;
    const rodic = !n.konec && !n.anonymizovano ? this.infoRodic(n.id) : undefined;
    if (rodic) n.rodic = rodic;
    return n;
  }

  /** id návštěvy → poslední věta Huga; jen v paměti, do souboru se nepíše (soukromí, velikost) */
  private readonly posledniHugo = new Map<string, NonNullable<Navsteva['posledni_hugo']>>();

  constructor(
    private readonly soubor: string,
    private readonly now: () => number = Date.now,
    private readonly priZmene: () => void = () => {},
  ) {
    for (const radek of nactiRadky(soubor)) this.prehrat(radek as Partial<Radek> | null);
  }

  private prehrat(r: Partial<Radek> | null): void {
    const data = r?.typ === 'nova' ? r.navsteva : r?.typ === 'zmena' ? r.zmena : undefined;
    if (data && typeof data === 'object' && 'vazba' in data) {
      delete data.vazba;
      this.docistitVazby = true;
    }
    if (r?.typ === 'nova' && r.navsteva?.id) {
      const posledni = Date.parse(r.posledni ?? r.navsteva.zacatek);
      const vazba = r.navsteva.fhir_patient && !r.navsteva.anonymizovano && typeof r.vazba === 'string' && r.vazba
        ? r.vazba : undefined;
      if (r.vazba !== vazba) this.docistitVazby = true;
      this.zaradit({ navsteva: r.navsteva, vazba, bezVydani: !!r.bez_vydani, posledni });
    } else if (r?.typ === 'zmena' && r.id && r.zmena) {
      if ('vazba' in r) this.docistitVazby = true;
      const z = this.zaznamy.get(r.id);
      if (!z) return;
      const pacient = z.navsteva.fhir_patient;
      this.pouzit(z, r.zmena, Date.parse(r.cas ?? ''));
      if (z.vazba && (z.navsteva.anonymizovano || z.navsteva.fhir_patient !== pacient)) {
        delete z.vazba;
        this.docistitVazby = true;
      }
    }
  }

  private zaradit(z: Zaznam): void {
    const { id, zarizeni, konec } = z.navsteva;
    this.zaznamy.set(id, z);
    if (konec === null && zarizeni) this.probihajici.set(zarizeni, id);
  }

  private pouzit(z: Zaznam, zmena: Partial<Navsteva>, kdy: number): void {
    z.navsteva = { ...z.navsteva, ...zmena };
    if (!z.navsteva.dokonceno && stavNavstevy(z.navsteva) === 'hotovo' && Number.isFinite(kdy)) {
      z.navsteva.dokonceno = iso(kdy);
    }
    if (kdy > z.posledni) z.posledni = kdy;
    const { id, zarizeni, konec } = z.navsteva;
    if (konec !== null && this.probihajici.get(zarizeni) === id) this.probihajici.delete(zarizeni);
    // FÁZE 9: čekající návštěva právě dostala medvídka
    if (konec === null && zarizeni && !this.probihajici.has(zarizeni) && zmena.zarizeni) this.probihajici.set(zarizeni, id);
  }

  /** nejdřív disk, pak paměť: když zápis selže, nic se netváří jako uložené */
  private zmenit(z: Zaznam, zmena: Partial<Navsteva>, kdy: number): void {
    pridejRadek(this.soubor, { typ: 'zmena', id: z.navsteva.id, cas: iso(kdy), zmena } satisfies Radek);
    this.pouzit(z, zmena, kdy);
    this.priZmene();
  }

  private zalozit(udaje: VydaniNavstevy, kdy: number, bezVydani: boolean, vazba?: string): Zaznam {
    const { zarizeni, nazev_zarizeni, oddeleni, umisteni, vysetreni, jazyk, dite_jmeno, dite_vek, fhir_patient } = udaje;
    const z: Zaznam = {
      bezVydani, posledni: kdy, vazba: fhir_patient && !bezVydani ? vazba : undefined,
      navsteva: {
        id: randomUUID(), zarizeni, nazev_zarizeni, oddeleni, umisteni, vysetreni, jazyk, dite_jmeno, dite_vek,
        zacatek: iso(kdy), konec: null, faze_aktualni: null, casova_osa: [], strach: { pred: null, po: null, behem: [] },
        souhrn: null, anonymizovano: false,
        ...(fhir_patient ? { fhir_patient } : {}),
      },
    };
    pridejRadek(this.soubor, naRadek(z));
    this.zaradit(z);
    this.priZmene();
    return z;
  }

  private zaznamAktivni(zarizeni: string): Zaznam | undefined {
    const id = this.probihajici.get(zarizeni);
    return id === undefined ? undefined : this.zaznamy.get(id);
  }

  private jeOpustena(z: Zaznam, kdy: number): boolean {
    return z.bezVydani && z.navsteva.konec === null && kdy - z.posledni > NECINNOST_BEZ_VYDANI_MS;
  }

  /**
   * Návštěva, které patří zpráva medvídka z času `cas`; undefined = zahodit.
   * Zprávy čekají v medvídkovi i při výpadku, takže mohou dorazit, až když má jiné dítě.
   * `zaverecna` = souhrn nebo strach „po": ty smí doběhnout i krátce po vrácení.
   */
  private cil(z: ZarizeniNavstevy, cas: number, zaverecna: boolean): Zaznam | undefined {
    let aktivni = this.zaznamAktivni(z.zarizeni);
    if (aktivni && this.jeOpustena(aktivni, cas)) {
      this.zmenit(aktivni, { konec: iso(aktivni.posledni) }, aktivni.posledni);
      aktivni = undefined;
    }
    // Firmware zaokrouhluje čas dolů na sekundy. Starší sekunda už může patřit předchozímu dítěti.
    const od = (z: Zaznam) => Math.floor(zacatek(z) / TOLERANCE_MS) * TOLERANCE_MS;
    if (aktivni && cas >= od(aktivni)) return aktivni;

    let existujeNovejsi = false;
    const odNejnovejsi = [...this.zaznamy.values()].reverse();
    for (const starsi of odNejnovejsi) {
      if (starsi.navsteva.zarizeni !== z.zarizeni) continue;
      if (cas < od(starsi)) { existujeNovejsi = true; continue; }
      const konec = Date.parse(starsi.navsteva.konec ?? '');
      if (cas <= konec + (zaverecna ? DOBIHANI_MS : TOLERANCE_MS)) return starsi;
      break;
    }
    // starší než pozdější návštěva a žádná ji nepokrývá: nevíme, čí je
    if (existujeNovejsi) return undefined;
    return this.zalozit({ ...z, dite_jmeno: '', dite_vek: '' }, cas, true);
  }

  /* --------------------------------------------------------------- aplikace */

  /** „Vydat dítěti": ukončí předchozí návštěvu a založí novou */
  vydat(udaje: VydaniNavstevy, cekajici?: string, vazba?: string): Navsteva {
    // FÁZE 9: návštěva založená dopředu dostane medvídka; příprava a plán z domova zůstávají
    const z = cekajici ? this.zaznamy.get(cekajici) : undefined;
    const chyba = cekajici === undefined ? undefined : chybaPrirazeni(z?.navsteva, udaje);
    if (chyba) throw new Error(chyba);
    this.ukoncit(udaje.zarizeni);
    if (z) {
      const { zarizeni, nazev_zarizeni, umisteni, jazyk } = udaje;
      this.zmenit(z, { zarizeni, nazev_zarizeni, umisteni, jazyk, zacatek: iso(this.now()) }, this.now());
      return this.vystup(z);
    }
    return this.vystup(this.zalozit(udaje, this.now(), false, vazba));
  }

  /* --------------------------------------------------------------- FÁZE 9 */

  /** návštěva založená dopředu, ještě bez medvídka (rodič se připravuje doma) */
  naplanovat(nova: NovaNavsteva, vazba?: string): Navsteva {
    const kdy = this.now();
    const z: Zaznam = {
      bezVydani: false, posledni: kdy, vazba: nova.fhir_patient ? vazba : undefined,
      navsteva: {
        id: randomUUID(), zarizeni: '', nazev_zarizeni: '', oddeleni: nova.oddeleni, umisteni: '', vysetreni: nova.vysetreni,
        jazyk: 'cs', dite_jmeno: nova.jmeno, dite_vek: nova.vek, zacatek: iso(kdy), konec: null, faze_aktualni: null,
        casova_osa: [], strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false,
        planovano: nova.cas ?? null, priprava: [], plan: null,
        ...(nova.fhir_patient ? { fhir_patient: nova.fhir_patient } : {}),
      },
    };
    pridejRadek(this.soubor, naRadek(z));
    this.zaradit(z);
    this.priZmene();
    return this.vystup(z);
  }

  podleId(id: string): Navsteva | undefined {
    const z = this.zaznamy.get(id);
    return z && this.vystup(z);
  }

  /** Interní kontrola totožnosti. Vydání čekající návštěvy vazbu nikdy nedoplňuje ani nemění. */
  vazba(idNavstevy: string): string | undefined {
    const z = this.zaznamy.get(idNavstevy);
    return z?.navsteva.fhir_patient && !z.navsteva.anonymizovano ? z.vazba : undefined;
  }

  /** „Uzavřít“: čekající i probíhající; medvídka vrací sestra zvlášť */
  uzavrit(id: string): Navsteva | undefined {
    const z = this.zaznamy.get(id);
    if (!z) return undefined;
    if (z.navsteva.konec === null) this.zmenit(z, { konec: iso(this.now()) }, this.now());
    return this.vystup(z);
  }

  private pridatPripravu(z: Zaznam, kroky: { krok: Krok; jak: PripravaKrok['jak'] }[], cas: number): void {
    const priprava = [...(z.navsteva.priprava ?? [])];
    let zmena = false;
    for (const { krok, jak } of kroky) {
      if (!jeKrokPro(z.navsteva.vysetreni, krok)) continue;
      const i = priprava.findIndex((p) => p.krok === krok);
      if (i === -1) { priprava.push({ krok, jak, cas: iso(cas) }); zmena = true; }
      else if (jak === 'zkouska' && priprava[i].jak !== 'zkouska') { priprava[i] = { krok, jak, cas: iso(cas) }; zmena = true; }
    }
    if (zmena) this.zmenit(z, { priprava: priprava.slice(0, 20) }, cas);
  }

  /** medvídek: krok vysvětlený nebo zkoušený nanečisto */
  pruvodce(zarizeni: ZarizeniNavstevy, p: { krok: Krok; jak: PripravaKrok['jak'] }, cas: number): void {
    const z = this.cil(zarizeni, cas, false);
    if (z && zarizeni.vysetreni === z.navsteva.vysetreni) this.pridatPripravu(z, [p], cas);
  }

  /** statečný plán od Huga (medvídek) nebo z domova (aplikace rodiče) */
  plan(cilovy: { zarizeni: ZarizeniNavstevy } | { navsteva: string }, text: string, zdroj: 'max' | 'domov', cas: number): Navsteva | undefined {
    const z = 'navsteva' in cilovy ? this.zaznamy.get(cilovy.navsteva) : this.cil(cilovy.zarizeni, cas, false);
    const t = text.trim().slice(0, 200);
    if (!z || !t || z.navsteva.anonymizovano) return z && this.vystup(z);
    if (z.navsteva.plan?.text !== t) this.zmenit(z, { plan: { text: t, zdroj, cas: iso(cas) } }, cas);
    return this.vystup(z);
  }

  /** kroky, které dítě prošlo doma v aplikaci */
  pripravenoZDomova(id: string, kroky: Krok[]): Navsteva | undefined {
    const z = this.zaznamy.get(id);
    if (!z) return undefined;
    this.pridatPripravu(z, kroky.map((krok) => ({ krok, jak: 'vysvetleno' as const })), this.now());
    return this.vystup(z);
  }

  /** „Vrátit" (a smazání zařízení): od teď běží retence */
  ukoncit(zarizeni: string): void {
    const z = this.zaznamAktivni(zarizeni);
    if (z) {
      this.posledniHugo.delete(z.navsteva.id);
      this.zmenit(z, { konec: iso(this.now()) }, this.now());
    }
  }

  /** poslední Hugova věta u probíhající návštěvy („co Hugo právě dělá“); bez návštěvy se zahodí */
  hugo(zarizeni: string, r: { text: string; preklad?: string }, cas: number): void {
    const z = this.zaznamAktivni(zarizeni);
    const text = r.text.trim().slice(0, 500);
    if (!z || !text || cas < Math.floor(zacatek(z) / 1000) * 1000) return;
    const preklad = r.preklad?.trim().slice(0, 500);
    this.posledniHugo.set(z.navsteva.id, { text, ...(preklad ? { preklad } : {}), cas: iso(cas) });
    this.priZmene();
  }

  /** oprava údajů o dítěti během návštěvy */
  upravit(zarizeni: string, uprava: UpravaNavstevy): void {
    const z = this.zaznamAktivni(zarizeni);
    if (!z) return;
    const zmeny = Object.entries(uprava).filter(([k, v]) =>
      k !== 'vazba' && v !== undefined && Reflect.get(z.navsteva, k) !== v);
    if (zmeny.length) this.zmenit(z, Object.fromEntries(zmeny), this.now());
  }

  /* --------------------------------------------------------------- medvídek */

  faze(zarizeni: ZarizeniNavstevy, krok: Krok, cas: number): void {
    const z = this.cil(zarizeni, cas, false);
    if (!z || z.navsteva.faze_aktualni === krok || !jeKrokPro(z.navsteva.vysetreni, krok)) return;
    const casova_osa = [...z.navsteva.casova_osa, { krok, cas: iso(cas) }].slice(-MAX_ZAZNAMU);
    this.zmenit(z, { faze_aktualni: krok, casova_osa }, cas);
  }

  strach(zarizeni: ZarizeniNavstevy, s: { hodnota: number; kdy: 'pred' | 'po' | 'behem' }, cas: number): void {
    const z = this.cil(zarizeni, cas, s.kdy === 'po');
    if (!z) return;
    const { strach } = z.navsteva;
    const nove = s.kdy === 'behem'
      ? { ...strach, behem: [...strach.behem, { hodnota: s.hodnota, cas: iso(cas) }].slice(-MAX_ZAZNAMU) }
      : { ...strach, [s.kdy]: s.hodnota };
    this.zmenit(z, { strach: nove }, cas);
  }

  souhrn(zarizeni: ZarizeniNavstevy, s: { text: string; strach_pred?: number; strach_po?: number }, cas: number): void {
    const text = s.text.trim();
    if (!text && s.strach_pred === undefined && s.strach_po === undefined) return;
    const z = this.cil(zarizeni, cas, true);
    if (!z) return;
    const { strach, anonymizovano } = z.navsteva;
    this.zmenit(z, {
      // čísla ze souhrnu jen doplní, co nepřišlo samostatnou zprávou
      strach: { ...strach, pred: strach.pred ?? s.strach_pred ?? null, po: strach.po ?? s.strach_po ?? null },
      // po anonymizaci už se text se jménem dítěte vrátit nesmí
      // FÁZE 6: souhrn může přijít i během rozhovoru; další ho nahradí a označí jako aktualizovaný
      ...(text && !anonymizovano ? { souhrn: { text, cas: iso(cas), ...(z.navsteva.souhrn ? { aktualizovano: true } : {}) } } : {}),
    }, cas);
  }

  /* ----------------------------------------------------------------- čtení */

  aktivni(zarizeni: string): Navsteva | undefined {
    const z = this.zaznamAktivni(zarizeni);
    if (!z) return undefined;
    const hugo = this.posledniHugo.get(z.navsteva.id);
    const navsteva = this.vystup(z);
    return hugo ? { ...navsteva, posledni_hugo: { ...hugo } } : navsteva;
  }

  aktivniVsechny(): Record<string, Navsteva> {
    return Object.fromEntries([...this.probihajici.keys()].map((id) => [id, this.aktivni(id)!]));
  }

  /** Opožděné přivolání smíme směrovat jen podle jediného ověřeného vydání pokrývajícího celou sekundu. */
  mistoVolani(id: string, kdy: number): MistoVolani | undefined {
    let misto: MistoVolani | undefined;
    const od = Math.floor(kdy / 1000) * 1000;
    for (const z of this.zaznamy.values()) {
      const n = z.navsteva;
      if (n.zarizeni !== id) continue;
      const konec = n.konec ? Date.parse(n.konec) : Infinity;
      if (zacatek(z) >= od + 1000 || konec <= od) continue;
      if (misto || z.bezVydani || n.anonymizovano || !n.konec || !n.oddeleni
        || !(zacatek(z) <= od && konec >= od + 1000)) return undefined;
      misto = { nazev_zarizeni: n.nazev_zarizeni, oddeleni: n.oddeleni, umisteni: n.umisteni };
    }
    return misto;
  }

  /** Oprávnění a filtr vyhodnotíme dřív, než zkopírujeme historii a doplníme údaje rodičů a FHIR. */
  vse(stav?: StavNavstevy, vyhovuje?: (n: Readonly<Navsteva>) => boolean): Navsteva[] {
    const vysledek: Navsteva[] = [];
    for (const z of this.zaznamy.values()) {
      if (stav && stavNavstevy(z.navsteva) !== stav) continue;
      if (vyhovuje && !vyhovuje(z.navsteva)) continue;
      vysledek.push(this.vystup(z));
    }
    // Pro stejný okamžik zachováme pořadí od poslední založené návštěvy.
    return vysledek.reverse().sort((a, b) => Date.parse(b.zacatek) - Date.parse(a.zacatek));
  }

  /* --------------------------------------------------------------- soukromí */

  /** uzavře opuštěné návštěvy bez vydání a po retenci od konce anonymizuje */
  udrzba(retenceHodin: number): void {
    const ted = this.now();
    for (const id of [...this.probihajici.values()]) {
      const z = this.zaznamy.get(id)!;
      if (this.jeOpustena(z, ted)) this.zmenit(z, { konec: iso(z.posledni) }, z.posledni);
    }
    const hranice = ted - retenceHodin * 3_600_000;
    const stare = [...this.zaznamy.values()]
      .filter(({ navsteva: n }) => n.konec !== null && Date.parse(n.konec) <= hranice
        && (!n.anonymizovano || n.fhir_patient || n.umisteni || n.planovano || n.dite_jmeno || n.dite_vek || n.plan?.text || n.souhrn));
    if (!stare.length && !this.docistitVazby) return;
    const anonymni = new Map(stare.map((z) => [z, doRetence(z.navsteva)]));
    zapisAtomicky(this.soubor, jakoRadky([...this.zaznamy.values()]
      .map((z) => naRadek({ ...z, navsteva: anonymni.get(z) ?? z.navsteva }))));
    for (const [z, navsteva] of anonymni) {
      z.navsteva = navsteva;
      delete z.vazba;
    }
    this.docistitVazby = false;
    this.priZmene();
  }
}
