/**
 * Průběžný zápis do FHIR v místní ukázce. Nečeká na jednotlivé akce aplikace: ze stavu (návštěvy, upozornění, zařízení)
 * odvodí, jak mají FHIR zdroje vypadat, a do perzistentní fronty dá jen to, co se od posledního odeslání změnilo.
 *
 *  - fronta iris-ukazka/fhir-fronta.json uchovává nevyřízené požadavky pro další pokusy
 *  - mapa iris-ukazka/fhir-mapa.json páruje náš klíč s FHIR id a otiskem obsahu
 *  - odkazy mezi zdroji ({ reference: '@klic' }) se doplní až při odeslání; dokud cíl nemá FHIR id, operace počká
 *  - celý přepis rozhovoru do FHIR nejde nikdy, jen souhrn, strach, prosby, přivolání a medvídek
 */
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { ChybaProvozu } from '../podminky.js';
import { PROCEDURA_POPIS, type Device } from '../../shared/schema.js';
import { HUGO_CS, type FhirOperace, type FhirStav } from '../../shared/iris.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { nactiText, zapisAtomicky } from '../events/soubory.js';
import type { FhirKlient, Zdroj } from './fhir.js';
import { coPomohlo, type VektorovaPamet } from './vektory.js';


export const VYSETRENI_POPIS: Readonly<Record<string, string>> = PROCEDURA_POPIS;
const jeVykon = (kod: string) => kod !== '' && Object.hasOwn(VYSETRENI_POPIS, kod);

interface Cil { klic: string; typ: string; zdroj: Zdroj; navsteva?: string }
interface Op extends FhirOperace { zdroj: Zdroj; otisk: string; dalsi: number; navsteva?: string }
interface Mapovani { typ: string; fhir_id: string; otisk: string; cas: string }
interface Mapa { od: string; mapa: Record<string, Mapovani>; pamet: Record<string, string>; cil?: string }

export interface ZdrojeSync {
  /** Oddělení, koncový bod FHIR a prostor SQL. Ukládá se jen otisk. */
  cil?: string[];
  /** U nové fronty rozhoduje okamžik spuštění ukázky. Testy mohou nastavit začátek scénáře. */
  zacatekUkazky?: number;
  navstevy: () => Navsteva[];
  upozorneni: () => Upozorneni[];
  zarizeni: (id: string) => Device | undefined;
}

const otisk = (z: unknown) => createHash('sha256').update(JSON.stringify(z)).digest('hex').slice(0, 24);
const ref = (klic: string) => ({ reference: `@${klic}` });
const MAX_LOG = 20;

export class FhirSync {
  private fronta: Op[];
  private mapa: Mapa;
  private log: FhirOperace[] = [];
  private bezi = false;
  private zastaveno = false;
  private casovac: NodeJS.Timeout | null = null;
  private souladCasovac: NodeJS.Timeout | null = null;
  private readonly od: number;
  private readonly souborFronty: string;
  private readonly souborMapy: string;

  constructor(
    private readonly d: ZdrojeSync & { klient: FhirKlient; zapnuto: () => boolean; dataDir: string; vektory?: VektorovaPamet; now?: () => number },
  ) {
    this.od = d.zacatekUkazky ?? this.now;
    this.souborFronty = path.join(d.dataDir, 'fhir-fronta.json');
    this.souborMapy = path.join(d.dataDir, 'fhir-mapa.json');
    this.fronta = this.nacti<Op[]>(this.souborFronty, []);
    this.mapa = this.nacti<Mapa>(this.souborMapy, { od: '', mapa: {}, pamet: {} });
    if (!Array.isArray(this.fronta) || !this.mapa?.mapa || !this.mapa.pamet || typeof this.mapa.od !== 'string'
      || (this.mapa.od && !Number.isFinite(Date.parse(this.mapa.od)))) {
      throw new ChybaProvozu('Zkontrolujte soubory fronty FHIR a obnovte je ze zálohy.');
    }
    if (d.zapnuto()) {
      const cil = d.cil && otisk(d.cil);
      if (this.mapa.cil !== cil && (this.mapa.od || this.fronta.length || Object.keys(this.mapa.mapa).length)) {
        throw new ChybaProvozu('Fronta FHIR patří jinému nebo neověřenému připojení. Před spuštěním zkontrolujte oddělení a datovou složku.');
      }
      this.mapa.cil = cil;
    }
    // Starý formát mohl nést celé chybové hlášení z nemocničního systému.
    for (const op of this.fronta) if (op.chyba) op.chyba = 'Dřívější odeslání se nezdařilo.';
  }

  private get now() { return this.d.now?.() ?? Date.now(); }

  private nacti<T>(soubor: string, vychozi: T): T {
    try { const t = nactiText(soubor); return t ? (JSON.parse(t) as T) : vychozi; }
    catch { throw new ChybaProvozu('Soubor fronty FHIR se nepodařilo načíst. Obnovte ho ze zálohy.'); }
  }

  private ulozit(): void {
    // Po pádu mezi zápisy známe identifikátor vytvořeného zdroje, takže nevytvoříme druhý.
    zapisAtomicky(this.souborMapy, JSON.stringify(this.mapa));
    zapisAtomicky(this.souborFronty, JSON.stringify(this.fronta));
  }

  /* ------------------------------------------------------------ co má ve FHIR být */

  private cile(): Cil[] {
    // První zapnutí nesmí zařadit starší návštěvy. Při restartu pokračuje stejná ukázka.
    if (!this.mapa.od) { this.mapa.od = new Date(this.od).toISOString(); this.ulozit(); }
    const od = Date.parse(this.mapa.od);
    const navstevy = this.d.navstevy().filter((n) => n.zarizeni && Date.parse(n.zacatek) >= od && !n.anonymizovano);
    const cile: Cil[] = [];
    const zarizeni = new Set<string>();
    const subjekt = (n: Navsteva) => (n.fhir_patient ? { subject: { reference: `Patient/${n.fhir_patient}` } } : {});

    for (const n of navstevy) {
      zarizeni.add(n.zarizeni);
      const enc = `encounter:${n.id}`;
      const vykon = jeVykon(n.vysetreni);
      cile.push({ klic: enc, typ: 'Encounter', navsteva: n.id, zdroj: {
        resourceType: 'Encounter',
        identifier: [{ system: `${HUGO_CS}/navsteva`, value: n.id }],
        status: n.konec ? 'finished' : 'in-progress',
        class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
        ...(vykon ? { type: [{ coding: [{ system: HUGO_CS, code: n.vysetreni }], text: VYSETRENI_POPIS[n.vysetreni] }] } : {}),
        ...subjekt(n),
        period: { start: n.zacatek, ...(n.konec ? { end: n.konec } : {}) },
        meta: { tag: [{ system: HUGO_CS, code: 'hugo' }] },
      } });
      // Encounter.type není povinný. Nevytvářet měření před a po výkonu, který nebyl zvolen.
      if (!vykon) continue;
      for (const kdy of ['pred', 'po'] as const) {
        const hodnota = n.strach[kdy];
        if (hodnota === null || !Number.isInteger(hodnota) || hodnota < 0 || hodnota > 5) continue;
        cile.push({ klic: `strach:${n.id}:${kdy}`, typ: 'Observation', navsteva: n.id, zdroj: {
          resourceType: 'Observation', status: 'final',
          category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'survey' }] }],
          code: { coding: [{ system: HUGO_CS, code: kdy === 'pred' ? 'fear-before' : 'fear-after', display: kdy === 'pred' ? 'Strach před vyšetřením (0–5)' : 'Strach po vyšetření (0–5)' }] },
          ...subjekt(n), encounter: ref(enc), device: ref(`device:${n.zarizeni}`),
          effectiveDateTime: kdy === 'pred' ? n.zacatek : (n.konec ?? n.souhrn?.cas ?? n.zacatek),
          valueInteger: hodnota,
          meta: { tag: [{ system: HUGO_CS, code: 'hugo' }] },
        } });
      }
      if (n.souhrn?.text) {
        cile.push({ klic: `souhrn:${n.id}`, typ: 'DocumentReference', navsteva: n.id, zdroj: {
          resourceType: 'DocumentReference', status: 'current',
          type: { coding: [{ system: HUGO_CS, code: 'predavaci-souhrn' }], text: 'Předávací souhrn HUGO' },
          ...subjekt(n), date: n.souhrn.cas,
          content: [{ attachment: { contentType: 'text/plain; charset=utf-8', title: 'Předávací souhrn HUGO', data: Buffer.from(n.souhrn.text, 'utf8').toString('base64') } }],
          context: { encounter: [ref(enc)] },
          meta: { tag: [{ system: HUGO_CS, code: 'hugo' }] },
        } });
      }
    }

    const navstevaPro = (u: Upozorneni) => navstevy.find((n) => n.zarizeni === u.zarizeni
      && Date.parse(n.zacatek) <= Date.parse(u.cas) && (!n.konec || Date.parse(n.konec) >= Date.parse(u.cas)));
    for (const u of this.d.upozorneni()) {
      if (Date.parse(u.cas) < od) continue;
      const n = navstevaPro(u);
      if (!n) continue; // doma, před vydáním, jiné oddělení nebo už anonymizováno
      const spolecne = { ...(n ? subjekt(n) : {}), ...(n ? { encounter: ref(`encounter:${n.id}`) } : {}) };
      if (u.prosba) {
        cile.push({ klic: `prosba:${u.id}`, typ: 'Communication', navsteva: n?.id, zdroj: {
          resourceType: 'Communication', status: 'completed',
          category: [{ coding: [{ system: HUGO_CS, code: 'prosba-ditete' }], text: 'Prosba dítěte' }],
          ...spolecne, sent: u.cas,
          payload: [{ contentString: u.vzkaz || u.popis }],
          ...(u.citace ? { note: [{ text: u.citace }] } : {}),
          meta: { tag: [{ system: HUGO_CS, code: 'hugo' }] },
        } });
      } else if (u.volat && (u.uroven === 'dulezite' || u.uroven === 'nalehave') && n?.fhir_patient) {
        // Flag.subject je povinný: jen u dítěte propojeného s nemocničním systémem
        cile.push({ klic: `flag:${u.id}`, typ: 'Flag', navsteva: n.id, zdroj: {
          resourceType: 'Flag', status: u.stav === 'nove' ? 'active' : 'inactive',
          category: [{ coding: [{ system: HUGO_CS, code: 'privolani-sestry' }], text: 'Přivolání sestry medvídkem HUGO' }],
          code: { coding: [{ system: HUGO_CS, code: u.uroven }], text: u.popis || (u.uroven === 'nalehave' ? 'Naléhavé' : 'Důležité') },
          subject: { reference: `Patient/${n.fhir_patient}` }, encounter: ref(`encounter:${n.id}`),
          period: { start: u.cas, ...(u.stav !== 'nove' ? { end: u.jde_cas ?? u.vyreseno_cas ?? u.cas } : {}) },
          meta: { tag: [{ system: HUGO_CS, code: 'hugo' }] },
        } });
      }
    }

    for (const id of zarizeni) {
      const dev = this.d.zarizeni(id);
      cile.unshift({ klic: `device:${id}`, typ: 'Device', zdroj: {
        resourceType: 'Device', status: 'active',
        identifier: [{ system: `${HUGO_CS}/medvidek`, value: id }],
        deviceName: [{ name: dev?.nazev ?? id, type: 'user-friendly-name' }],
        type: { coding: [{ system: HUGO_CS, code: 'hugo-medvidek' }], text: 'Medvídek HUGO (mluvící srdce)' },
        meta: { tag: [{ system: HUGO_CS, code: 'hugo' }] },
      } });
    }
    return cile;
  }

  /** porovná stav s mapou a frontou; změny zařadí (nejnovější obsah vyhrává) */
  soulad(): void {
    if (this.zastaveno || !this.d.zapnuto()) return;
    const cile = this.cile();
    const platne = new Set(cile.map((c) => c.klic));
    // Po restartu nebo anonymizaci nikdy nedoručit odstraněnou návštěvu ze staré fronty.
    const pred = this.fronta.length;
    this.fronta = this.fronta.filter((op) => platne.has(op.klic));
    let zmena = pred !== this.fronta.length;
    for (const c of cile) {
      const o = otisk(c.zdroj);
      const ceka = this.fronta.find((op) => op.klic === c.klic);
      if (ceka) {
        if (ceka.otisk !== o) { Object.assign(ceka, { zdroj: c.zdroj, otisk: o }); zmena = true; }
        continue;
      }
      if (this.mapa.mapa[c.klic]?.otisk === o) continue;
      this.fronta.push({
        id: randomBytes(6).toString('hex'), cas: new Date(this.now).toISOString(), metoda: this.mapa.mapa[c.klic] ? 'PUT' : 'POST',
        typ: c.typ, klic: c.klic, stav: 'ceka', pokusy: 0, zdroj: c.zdroj, otisk: o, dalsi: 0, navsteva: c.navsteva,
      });
      zmena = true;
    }
    if (zmena) this.ulozit();
    if (!this.bezi && this.fronta.length && (zmena || !this.casovac)) this.naplanovat(0);
  }

  /** zavolat po každé změně stavu; sloučí rychlé změny do jedné */
  zmeneno(): void {
    if (this.zastaveno || this.souladCasovac) return;
    this.souladCasovac = setTimeout(() => { this.souladCasovac = null; try { this.soulad(); } catch { /* další změna to zkusí znovu */ } }, 1000);
  }

  /* ------------------------------------------------------------ odesílání */

  private naplanovat(ms: number): void {
    if (this.zastaveno) return;
    if (this.casovac) clearTimeout(this.casovac);
    this.casovac = setTimeout(() => {
      this.casovac = null;
      void this.zpracovat().catch(() => console.error('Frontu FHIR se nepodařilo zpracovat. Zkontrolujte datovou složku.'));
    }, ms);
  }

  /** nahradí { reference: '@klic' } skutečným Typ/fhir_id; vrátí null, když cíl ještě FHIR id nemá */
  private doplnOdkazy(z: unknown): unknown | null {
    let chybi = false;
    const projdi = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(projdi);
      if (x && typeof x === 'object') {
        const o = x as Record<string, unknown>;
        if (typeof o.reference === 'string' && o.reference.startsWith('@')) {
          const m = this.mapa.mapa[o.reference.slice(1)];
          if (!m) { chybi = true; return o; }
          return { ...o, reference: `${m.typ}/${m.fhir_id}` };
        }
        return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, projdi(v)]));
      }
      return x;
    };
    const vysledek = projdi(z);
    return chybi ? null : vysledek;
  }

  async zpracovat(): Promise<void> {
    if (this.bezi || this.zastaveno || !this.d.zapnuto()) return;
    this.bezi = true;
    try {
      this.soulad();
      const ted = this.now;
      for (const op of [...this.fronta]) {
        if (this.zastaveno || !this.d.zapnuto()) break;
        if (op.dalsi > ted || !this.fronta.includes(op)) continue;
        const zdroj = this.doplnOdkazy(op.zdroj) as Zdroj | null;
        if (!zdroj) continue; // čeká na Encounter/Device
        const m = this.mapa.mapa[op.klic];
        const odeslanyOtisk = op.otisk;
        op.metoda = m ? 'PUT' : 'POST';
        try {
          const ulozeny = m
            ? await this.d.klient.aktualizovat({ ...zdroj, id: m.fhir_id })
            : await this.d.klient.vytvorit(zdroj);
          const fhirId = m?.fhir_id ?? ulozeny.id;
          if (!fhirId) throw new Error('Server nevrátil id.');
          this.mapa.mapa[op.klic] = { typ: op.typ, fhir_id: fhirId, otisk: odeslanyOtisk, cas: new Date(this.now).toISOString() };
          if (op.otisk === odeslanyOtisk) {
            this.fronta = this.fronta.filter((x) => x !== op);
            this.zaznam({ ...op, stav: 'ok', chyba: undefined, http: undefined, fhir_id: fhirId, cas: new Date(this.now).toISOString() });
            if (op.typ === 'DocumentReference' && op.klic.startsWith('souhrn:')) void this.doPameti(op.klic.slice(7));
          } else {
            // Návštěva se změnila během síťového požadavku. Další PUT musí přenést novější stav.
            Object.assign(op, { stav: 'ceka', metoda: 'PUT', pokusy: 0, dalsi: 0, chyba: undefined, http: undefined });
          }
        } catch (e) {
          op.pokusy += 1;
          op.stav = 'chyba';
          op.chyba = 'Záznam se nepodařilo odeslat do nemocničního systému.';
          op.http = (e as { status?: number }).status;
          op.dalsi = this.now + Math.min(300_000, 2000 * 2 ** Math.min(op.pokusy, 8));
          this.zaznam({ ...op, cas: new Date(this.now).toISOString() });
          if (op.http === 0) { this.ulozit(); break; } // server nedostupný: zbytek fronty počká
        }
        this.ulozit();
      }
    } finally {
      this.bezi = false;
      const pristi = this.fronta.reduce((min, op) => Math.min(min, op.dalsi), Infinity);
      if (this.fronta.length) this.naplanovat(Math.max(2000, Math.min(300_000, (Number.isFinite(pristi) ? pristi : 0) - this.now)));
    }
  }

  /** souhrn a „co pomohlo“ do vektorové paměti (jednou na obsah) */
  private async doPameti(navstevaId: string): Promise<void> {
    const n = this.d.navstevy().find((x) => x.id === navstevaId);
    if (this.zastaveno || !n?.souhrn?.text || !jeVykon(n.vysetreni) || n.anonymizovano || !this.d.vektory) return;
    const o = otisk(n.souhrn.text);
    if (this.mapa.pamet[navstevaId] === o) return;
    const patient = n.fhir_patient ?? `navsteva:${n.id}`;
    const encounter = this.mapa.mapa[`encounter:${n.id}`]?.fhir_id;
    try {
      await this.d.vektory.vlozit({ patient, encounter, vysetreni: n.vysetreni, druh: 'souhrn', text: n.souhrn.text, vytvoreno: n.souhrn.cas });
      for (const veta of coPomohlo(n.souhrn.text)) {
        await this.d.vektory.vlozit({ patient, encounter, vysetreni: n.vysetreni, druh: 'co_pomohlo', text: veta, vytvoreno: n.souhrn.cas });
      }
      this.mapa.pamet[navstevaId] = o;
      this.ulozit();
    } catch { /* zkusí se při další změně souhrnu; FHIR zápis tím netrpí */ }
  }

  private zaznam(op: FhirOperace): void {
    const { zdroj: _z, otisk: _o, dalsi: _d, navsteva: _n, ...verejne } = op as Op;
    this.log = [verejne, ...this.log.filter((x) => x.id !== op.id)].slice(0, MAX_LOG);
  }

  /* ------------------------------------------------------------ pro UI */

  stavNavstevy(id: string, zacatek?: string): FhirStav {
    if (zacatek && !(Date.parse(zacatek) >= (this.mapa.od ? Date.parse(this.mapa.od) : this.od))) return 'vypnuto';
    if (!this.d.zapnuto()) return 'vypnuto';
    const cekajici = this.fronta.filter((op) => op.navsteva === id);
    if (cekajici.some((op) => op.pokusy >= 3)) return 'chyba';
    if (cekajici.length) return 'ceka';
    return this.mapa.mapa[`encounter:${id}`] ? 'synchronizovano' : 'ceka';
  }

  fronty(): { cekajici: number; chybne: number } {
    return { cekajici: this.fronta.length, chybne: this.fronta.filter((op) => op.pokusy > 0).length };
  }

  operace(): FhirOperace[] {
    const cekajici = this.fronta.filter((op) => !this.log.some((l) => l.id === op.id)).map((op) => {
      const { zdroj: _z, otisk: _o, dalsi: _d, navsteva: _n, ...verejne } = op;
      return verejne;
    });
    return [...cekajici, ...this.log].sort((a, b) => b.cas.localeCompare(a.cas)).slice(0, MAX_LOG);
  }

  fhirId(klic: string): string | undefined {
    return this.mapa.mapa[klic]?.fhir_id;
  }

  /** „Poslat znovu“: chybnou operaci zkusit hned */
  znovu(id: string): FhirOperace | undefined {
    const op = this.fronta.find((x) => x.id === id);
    if (!op) return undefined;
    op.dalsi = 0;
    this.ulozit();
    this.naplanovat(0);
    const { zdroj: _z, otisk: _o, dalsi: _d, navsteva: _n, ...verejne } = op;
    return verejne;
  }

  zastavit(): void {
    this.zastaveno = true;
    if (this.casovac) clearTimeout(this.casovac);
    if (this.souladCasovac) clearTimeout(this.souladCasovac);
  }
}
