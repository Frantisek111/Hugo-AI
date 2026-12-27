/**
 * Hugo domů. Rezervace medvídka trvá až do fyzického vrácení. Oprávnění rodiče a jeho změny
 * nastavení končí nejpozději uplynutím data zápůjčky. Do nemocničního YAML se nikdy nepromítnou.
 */
import { createHash, randomUUID } from 'node:crypto';
import type {
  CilZapujcky, DomovUdalost, JaRodic, NastaveniDomov, PolozkaDomov, StavMedvidkaDomov, Zapujcka, ZmenaNastaveni,
} from '../../shared/domov.js';
import { jasNaProcenta, procentaNaJas } from '../../shared/jas.js';
import { cilPredani, stejnyCil } from '../../shared/predani.js';
import type { BearZprava } from '../../shared/protokol.js';
import type { Device } from '../../shared/schema.js';
import type { SpojeniZarizeni } from '../../shared/udalosti.js';
import { denZ } from '../events/soubory.js';
import { produkce } from '../podminky.js';
import { ChybaDomova, UctyDomova, type ZavislostiUctu } from './ucty.js';
import { proRodice, vlozit } from './zpravy.js';

interface Odber { posli: (z: DomovUdalost) => void; zavri: () => void }

interface PristupPredani {
  revize: string;
  overit(oddeleni: string): void;
}

export interface ZavislostiDomova extends ZavislostiUctu {
  getDevice(id: string): Device | undefined;
  /** Načte platné soubory a doplní MAC z knihy párování i během zápůjčky. */
  zarizeniProPredani?(id: string): Device | undefined;
  spojeni(id: string): SpojeniZarizeni | undefined;
  vydany(id: string): boolean;
  najit(id: string): Promise<{ ok: boolean }>;
  vycistit(id: string): Promise<boolean>;
  zmena(): void;
  nalehave(d: Device, cas: string): void;
  hlasy(): NastaveniDomov['hlasy'];
  oddeleni(): string[];
  tunelPripojen?: () => boolean;
}

function konecDne(den: string): number {
  // Datum od sestry je den na místních hodinách Centra, i při změně letního času.
  const cas = new Date(den + 'T23:59:59.999');
  if (!Number.isFinite(cas.getTime()) || denZ(cas) !== den) throw new ChybaDomova(400, 'Neplatné datum vrácení.');
  return cas.getTime();
}

export class SluzbaDomova {
  readonly ucty: UctyDomova;
  private readonly odbery = new Map<string, Set<Odber>>();
  private readonly posledni = new Map<string, string>();
  private readonly rozhovor = new Map<string, string>();
  private readonly strach = new Map<string, number>();
  private readonly predavani = new Set<string>();

  constructor(private readonly d: ZavislostiDomova) {
    this.ucty = new UctyDomova(d, (id) => this.zavrit(id));
  }

  private get data() { return this.ucty.data; }
  private get now() { return this.d.now?.() ?? Date.now(); }
  private iso(cas = this.now) { return new Date(cas).toISOString(); }

  /** Na oddělení nesmí ani prošlá zápůjčka, dokud není potvrzené smazání paměti. */
  rezervovano(id: string): boolean {
    return Object.hasOwn(this.data.zapujcky, id) || this.predavani.has(id);
  }

  private platna(id: string) {
    if (!Object.hasOwn(this.data.zapujcky, id)) return undefined;
    const z = this.data.zapujcky[id];
    if (!z || this.predavani.has(id) || Date.parse(z.do) <= this.now) return undefined;
    const oddeleni = this.ucty.ucet(z.ucet).oddeleni;
    return oddeleni && this.d.getDevice(id)?.oddeleni === oddeleni ? z : undefined;
  }

  private zarizeniUctu(ucet: string) {
    return Object.keys(this.data.zapujcky).find((id) => this.platna(id)?.ucet === ucet);
  }

  private nutneZarizeni(ucet: string, od?: string): string {
    const id = this.zarizeniUctu(ucet);
    if (!id) throw new ChybaDomova(409, 'Hugo teď u vás není zapůjčený.');
    // Po vrácení může mít stejná rodina už jiného medvídka. Příkaz patřil původní zápůjčce.
    if (od !== undefined && this.data.zapujcky[id].od !== od) throw new ChybaDomova(409, 'Zápůjčka se změnila. Obnovte stav medvídka.');
    return id;
  }

  zapujcky(): Record<string, Zapujcka> {
    return Object.fromEntries(Object.entries(this.data.zapujcky).map(([id, z]) => {
      const u = this.ucty.ucet(z.ucet);
      const spoj = this.d.spojeni(id);
      return [id, {
        nazev: this.d.getDevice(id)?.nazev ?? id, online: Boolean(spoj?.pripojeno),
        pripraven: Boolean(spoj?.pripojeno && spoj.stav === 'klid' && !spoj.v_rozhovoru && !this.predavani.has(id)),
        den: z.den ?? denZ(z.do), vyprsela: Date.parse(z.do) <= this.now,
        ucet: u.id, oddeleni: u.oddeleni, jmeno: u.jmeno, dite: u.dite, od: z.od, do: z.do,
      }];
    }));
  }

  private zarizeniProPredani(id: string, pristup?: PristupPredani) {
    if (this.d.zarizeniProPredani) return this.d.zarizeniProPredani(id);
    // Přímé vývojové zkoušky telefonu běží bez správce párování. MAC z YAML není důkaz.
    if (produkce() || pristup) return undefined;
    const d = this.d.getDevice(id);
    return d && { ...d, mac: '' };
  }

  /** Stejný telefon, účet a vybraný medvídek včetně místnosti před smazáním i před zápisem. */
  private kontrolaPredani(id: string, ucet: string, pristup?: PristupPredani, cil?: CilZapujcky) {
    const revize = pristup?.revize ?? this.ucty.ucet(ucet).revize;
    let vyber = cil && cilPredani(cil);
    return () => {
      const d = this.zarizeniProPredani(id, pristup);
      if (!d || d.id !== id || (produkce() && (!pristup || !d.mac))
        || (vyber && !stejnyCil(d, vyber))) {
        throw new ChybaDomova(409, 'Údaje medvídka se změnily. Zkontrolujte párování, oddělení, název a místnost v Centru.');
      }
      pristup?.overit(d.oddeleni);
      const u = this.ucty.ucet(ucet);
      if (!u.oddeleni || d.oddeleni !== u.oddeleni) throw new ChybaDomova(409, 'Vyberte medvídka ze stejného oddělení.');
      if (u.revize !== revize) throw new ChybaDomova(409, 'Přístup nebo zápůjčka se mezitím změnily. Zkontrolujte aktuální údaje.');
      // U vrácení určuje původní zápůjčku účet a čas. Fyzický cíl zachytíme před odesláním.
      vyber ??= cilPredani(d);
      return d;
    };
  }

  private volny(d: Device, ucet: string) {
    const { id } = d;
    if (this.d.tunelPripojen && !this.d.tunelPripojen()) throw new ChybaDomova(503, 'Spojení s aplikací rodičů není dostupné.');
    if (this.d.spojeni(id)?.nepotvrzeno) throw new ChybaDomova(409, 'Počkejte, až medvídek potvrdí předchozí příkaz.');
    const u = this.ucty.ucet(ucet);
    if (!u.pinHash || !u.tokenHash) throw new ChybaDomova(409, 'Rodič musí nejdřív aktivovat telefon.');
    if (u.zamekDo > this.now) throw new ChybaDomova(409, 'Přístup z telefonu je dočasně zamčený. Před zápůjčkou počkejte na odemknutí.');
    if (Object.hasOwn(this.data.zapujcky, id) || Object.values(this.data.zapujcky).some((z) => z.ucet === ucet)) {
      throw new ChybaDomova(409, 'Medvídek nebo rodič už má zápůjčku. Nejdřív ji ukončete.');
    }
    if (this.d.vydany(id) || d.CHILD_NAME || d.CHILD_AGE || d.pamet.length || d.pas) {
      throw new ChybaDomova(409, 'Medvídek má údaje dítěte. Nejdřív ho vraťte na oddělení.');
    }
    return u.tokenHash;
  }

  private overitPripravenost(id: string) {
    const spoj = this.d.spojeni(id);
    if (!spoj?.pripojeno) throw new ChybaDomova(409, 'Před předáním připojte medvídka k Centru.');
    if (spoj.v_rozhovoru) throw new ChybaDomova(409, 'Počkejte, až medvídek dokončí rozhovor.');
    if (spoj.stav !== 'klid') throw new ChybaDomova(409, 'Počkejte, až bude medvídek připravený k předání.');
  }

  /** Během čekání na potvrzení nedoručíme zprávy zařízení žádné rodině. */
  private async predat(id: string, ulozit: () => void) {
    if (this.predavani.has(id)) throw new ChybaDomova(409, 'Předání už probíhá.');
    this.overitPripravenost(id);
    this.predavani.add(id);
    try {
      if (!await this.d.vycistit(id)) throw new ChybaDomova(409, 'Medvídek nepotvrdil smazání paměti. Zkuste to znovu.');
      // Mezi odesláním příkazu a jeho potvrzením se mohl změnit stav medvídka.
      this.overitPripravenost(id);
      ulozit();
      this.rozhovor.delete(id);
      this.strach.delete(id);
    } finally {
      this.predavani.delete(id);
      this.d.zmena();
    }
  }

  async pujcit(id: string, ucet: string, den: string, pristup?: PristupPredani & { cil?: CilZapujcky }): Promise<Zapujcka> {
    const konec = konecDne(den);
    if (konec <= this.now) throw new ChybaDomova(400, 'Zadejte dnešní nebo pozdější datum.');
    if (produkce() && !pristup?.cil) throw new ChybaDomova(409, 'Před předáním vyberte medvídka znovu.');
    const overit = this.kontrolaPredani(id, ucet, pristup, pristup?.cil);
    const telefon = this.volny(overit(), ucet);
    await this.predat(id, () => {
      // Jiný počítač mohl mezitím zrušit účet nebo vydat téže rodině jiného medvídka.
      if (telefon !== this.volny(overit(), ucet) || konec <= this.now) throw new ChybaDomova(409, 'Údaje se změnily. Zkontrolujte je.');
      this.ucty.zmen((data) => {
        data.zapujcky[id] = { ucet, od: this.iso(), do: this.iso(konec), den, nastaveni: {} };
        data.ucty.find((u) => u.id === ucet)!.revize = randomUUID();
        vlozit(data, ucet, this.iso(), {
          typ: 'zapujcka', nadpis: 'Hugo je doma', text: 'Huga máte do ' + new Date(konec).toLocaleDateString('cs-CZ'), nalehave: false,
        });
      });
    });
    this.vyslatStav(ucet);
    return this.zapujcky()[id];
  }

  async ukoncit(id: string, puvodni: Pick<Zapujcka, 'ucet' | 'od'>, pristup?: PristupPredani): Promise<void> {
    const { ucet, od } = puvodni;
    const overitZapujcku = () => {
      const z = this.data.zapujcky[id];
      if (!z || z.ucet !== ucet || z.od !== od) throw new ChybaDomova(409, 'Zápůjčka se změnila. Obnovte seznam.');
    };
    overitZapujcku();
    const overit = this.kontrolaPredani(id, ucet, pristup);
    overit();
    await this.predat(id, () => {
      overit();
      overitZapujcku();
      this.ucty.zmen((data) => {
        delete data.zapujcky[id];
        data.ucty.find((u) => u.id === ucet)!.revize = randomUUID();
        data.vraceno[id] = this.now;
        vlozit(data, ucet, this.iso(), { typ: 'zapujcka', nadpis: 'Zápůjčka skončila', text: 'Hugo se vrátil na oddělení.', nalehave: false });
      });
    });
    this.vyslatStav(ucet);
  }

  ja(id: string): JaRodic {
    const u = this.ucty.ucet(id);
    return { id, jmeno: u.jmeno, dite: u.dite, neprectene: this.schranka(id).filter((p) => !p.precteno).length };
  }

  medvidek(ucet: string): StavMedvidkaDomov | null {
    const id = this.zarizeniUctu(ucet);
    if (!id) return null;
    const z = this.data.zapujcky[id];
    const s = this.d.spojeni(id);
    return {
      zapujcka: { od: z.od, do: z.do, den: z.den ?? denZ(z.do) }, nazev: this.d.getDevice(id)!.nazev, online: Boolean(s?.pripojeno),
      baterie: null, mluvi: Boolean(s?.pripojeno && s.v_rozhovoru), posledni_rozhovor: this.rozhovor.get(id) ?? null,
    };
  }

  /** Aplikováno až při tvorbě configu. Po vrácení se automaticky obnoví nastavení oddělení. */
  konfigurace(d: Device): Device {
    if (!this.rezervovano(d.id)) return d;
    const z = this.platna(d.id)?.nastaveni ?? {};
    const hlas = z.hlas && this.d.hlasy().some((h) => h.id === z.hlas) ? z.hlas : '';
    return {
      ...d, CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '', pamet: [], pas: false,
      DEFAULT_VOLUME: z.hlasitost ?? d.DEFAULT_VOLUME, LED_BRIGHTNESS: z.jas === undefined ? d.LED_BRIGHTNESS : procentaNaJas(z.jas),
      jazyk: z.jazyk ?? 'cs', hlas_vlastni: Boolean(hlas), VOICE_ID: hlas || d.VOICE_ID,
    };
  }

  nastaveni(ucet: string): NastaveniDomov {
    const id = this.nutneZarizeni(ucet);
    const d = this.konfigurace(this.d.getDevice(id)!);
    return {
      hlasitost: d.DEFAULT_VOLUME, jas: jasNaProcenta(d.LED_BRIGHTNESS), hlas: d.hlas_vlastni ? d.VOICE_ID : '',
      jazyk: d.jazyk === 'auto' ? 'cs' : d.jazyk, hlasy: this.d.hlasy(), online: Boolean(this.d.spojeni(id)?.pripojeno),
    };
  }

  zmenitNastaveni(ucet: string, od: string, z: Partial<ZmenaNastaveni>): NastaveniDomov {
    const id = this.nutneZarizeni(ucet, od);
    if (z.hlas && !this.d.hlasy().some((h) => h.id === z.hlas)) throw new ChybaDomova(400, 'Tenhle hlas není v nabídce.');
    this.ucty.zmen((data) => Object.assign(data.zapujcky[id].nastaveni, z));
    this.d.zmena();
    return this.nastaveni(ucet);
  }

  async najit(ucet: string, od: string, overitTelefon: () => string): Promise<{ ok: boolean; online: boolean }> {
    const id = this.nutneZarizeni(ucet, od);
    if (!this.d.spojeni(id)?.pripojeno) return { ok: false, online: false };
    const revize = this.ucty.ucet(ucet).revize;
    const { ok } = await this.d.najit(id);
    // Po odhlášení nesdělovat ani výsledek hledání. Revize odliší dvě zápůjčky se shodným časem.
    if (overitTelefon() !== ucet) throw new ChybaDomova(401, 'Použijte aktivovaný telefon.');
    const aktualni = this.platna(id);
    if (aktualni?.ucet !== ucet || aktualni.od !== od || this.ucty.ucet(ucet).revize !== revize) {
      throw new ChybaDomova(409, 'Zápůjčka se změnila. Obnovte stav medvídka.');
    }
    return { ok, online: true };
  }

  schranka(id: string): PolozkaDomov[] { return this.data.schranky[id] ?? []; }

  precteno(ucet: string, zpravy: readonly string[]): void {
    this.ucty.zmen((data) => {
      // Mezitím mohla přijít nová zpráva a vytlačit nejstarší položku ze schránky.
      const schranka = new Map((data.schranky[ucet] ?? []).map((p) => [p.id, p]));
      const vybrane = zpravy.map((id) => {
        const polozka = schranka.get(id);
        if (!polozka) throw new ChybaDomova(409, 'Výběr zpráv už není platný. Obnovte schránku.');
        return polozka;
      });
      for (const polozka of vybrane) polozka.precteno = true;
    });
  }

  /**
   * Vrací true, pokud zpráva nesmí pokračovat do nemocničního přepisu, klasifikátoru ani návštěvy.
   * Volá se před potvrzením upozornění. Při chybě zápisu medvídek zprávu pošle znovu.
   */
  zprava(id: string, z: BearZprava, cas: number): boolean {
    const doma = this.rezervovano(id);
    const vraceno = Object.hasOwn(this.data.vraceno, id) ? this.data.vraceno[id] : undefined;
    if (!doma && vraceno === undefined) return false;
    const klic = z.typ === 'upozorneni' ? createHash('sha256').update(id + '|' + z.id).digest('hex') : undefined;
    if (klic && this.data.odeslano.includes(klic)) return true;
    if (!doma && vraceno !== undefined && cas >= vraceno) return false;
    const zarizeni = this.d.getDevice(id);
    const nalehave = z.typ === 'upozorneni' && z.uroven === 'nalehave';
    if (nalehave && zarizeni) this.d.nalehave(zarizeni, this.iso(cas));
    const zapujcka = this.platna(id);
    // Firmware měří v celých sekundách. Při nejasném pořadí posíláme jen obecné
    // naléhavé upozornění oddělení, nikdy informace předchozí rodiny další rodině.
    if (!zapujcka || cas < Date.parse(zapujcka.od)) {
      // I předání po termínu se musí potvrdit právě jednou. Jinak by se opakovaná zpráva
      // mohla po fyzickém vrácení objevit i u dalšího dítěte na oddělení.
      if (klic) this.ucty.zmen((data) => { data.odeslano = [...data.odeslano, klic].slice(-2000); });
      return true;
    }
    if (z.typ === 'rozhovor_konec') {
      this.rozhovor.set(id, this.iso(cas));
      this.vyslatStav(zapujcka.ucet);
    }
    if (z.typ === 'strach' && z.kdy === 'pred') this.strach.set(id, z.hodnota);
    const obsah = proRodice(z, this.strach.get(id) ?? null);
    if (obsah) {
      this.ucty.zmen((data) => {
        if (klic) data.odeslano = [...data.odeslano, klic].slice(-2000);
        vlozit(data, zapujcka.ucet, this.iso(cas), obsah);
      });
      if (obsah.typ === 'strach') this.strach.delete(id);
      const typ = obsah.typ === 'souhrn' || obsah.typ === 'strach' ? obsah.typ : 'upozorneni';
      this.vyslat(zapujcka.ucet, { typ, polozka: this.schranka(zapujcka.ucet)[0] });
    }
    return true;
  }

  odebirat(ucet: string, odber: Odber): () => void {
    const s = this.odbery.get(ucet) ?? new Set<Odber>();
    s.add(odber);
    this.odbery.set(ucet, s);
    const medvidek = this.medvidek(ucet);
    this.posledni.set(ucet, JSON.stringify(medvidek));
    odber.posli({ typ: 'stav', medvidek });
    return () => {
      s.delete(odber);
      if (!s.size && this.odbery.get(ucet) === s) {
        this.odbery.delete(ucet);
        this.posledni.delete(ucet);
      }
    };
  }

  private zavrit(id: string) {
    const odbery = this.odbery.get(id);
    this.odbery.delete(id);
    this.posledni.delete(id);
    for (const o of odbery ?? []) {
      try { o.zavri(); } catch { /* ostatní telefony se i tak odpojí */ }
    }
  }

  private vyslat(id: string, u: DomovUdalost) {
    for (const o of this.odbery.get(id) ?? []) {
      try { o.posli(u); } catch { /* výpadek jednoho spojení nevadí ostatním */ }
    }
  }

  vyslatStav(ucet: string) {
    if (!this.odbery.has(ucet)) return;
    const medvidek = this.medvidek(ucet);
    const klic = JSON.stringify(medvidek);
    if (this.posledni.get(ucet) === klic) return;
    this.posledni.set(ucet, klic);
    this.vyslat(ucet, { typ: 'stav', medvidek });
  }

  zmeneno() {
    for (const id of this.odbery.keys()) this.vyslatStav(id);
  }

  zastavit() {
    for (const id of this.odbery.keys()) this.zavrit(id);
  }
}
