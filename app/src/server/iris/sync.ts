/**
 * FÁZE 7: zápis do FHIR (IRIS for Health). Nečeká na jednotlivé akce aplikace: ze stavu (návštěvy, upozornění, zařízení)
 * odvodí, jak mají FHIR zdroje vypadat, a do perzistentní fronty dá jen to, co se od posledního odeslání změnilo.
 *
 *  - fronta data/fhir-fronta.json: nic se neztratí, opakuje se s backoffem (2 s … 5 min), aplikaci nikdy neblokuje
 *  - mapa data/fhir-mapa.json: náš klíč ↔ FHIR id (+ otisk obsahu), aktualizace = PUT, žádné duplikáty
 *  - odkazy mezi zdroji ({ reference: '@klic' }) se doplní až při odeslání; dokud cíl nemá FHIR id, operace počká
 *  - celý přepis rozhovoru do FHIR nejde nikdy, jen souhrn, strach, prosby, přivolání a medvídek
 */
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import type { Device } from '../../shared/schema.js';
import { HUGO_CS, type FhirOperace, type FhirStav } from '../../shared/iris.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { nactiText, zapisAtomicky } from '../events/soubory.js';
import type { FhirKlient, Zdroj } from './fhir.js';
import { coPomohlo, type VektorovaPamet } from './vektory.js';


export const VYSETRENI_POPIS: Record<string, string> = { odber: 'Odběr krve', ekg: 'EKG', uzv: 'Echo srdíčka', jine: 'Jiné vyšetření', '': 'Odběr krve' };

interface Cil { klic: string; typ: string; zdroj: Zdroj; navsteva?: string }
interface Op extends FhirOperace { zdroj: Zdroj; otisk: string; dalsi: number; navsteva?: string }
interface Mapovani { typ: string; fhir_id: string; otisk: string; cas: string }
interface Mapa { od: string; mapa: Record<string, Mapovani>; pamet: Record<string, string> }

export interface ZdrojeSync {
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
  private casovac: NodeJS.Timeout | null = null;
  private souladCasovac: NodeJS.Timeout | null = null;
  private readonly souborFronty: string;
  private readonly souborMapy: string;

  constructor(
    private readonly d: ZdrojeSync & { klient: FhirKlient; zapnuto: () => boolean; dataDir: string; vektory?: VektorovaPamet; now?: () => number },
  ) {
    this.souborFronty = path.join(d.dataDir, 'fhir-fronta.json');
    this.souborMapy = path.join(d.dataDir, 'fhir-mapa.json');
    this.fronta = this.nacti<Op[]>(this.souborFronty, []);
    this.mapa = this.nacti<Mapa>(this.souborMapy, { od: '', mapa: {}, pamet: {} });
  }

  private get now() { return this.d.now?.() ?? Date.now(); }

  private nacti<T>(soubor: string, vychozi: T): T {
    try { const t = nactiText(soubor); return t ? (JSON.parse(t) as T) : vychozi; } catch { return vychozi; }
  }

  private ulozit(): void {
    zapisAtomicky(this.souborFronty, JSON.stringify(this.fronta));
    zapisAtomicky(this.souborMapy, JSON.stringify(this.mapa));
  }

  /* ------------------------------------------------------------ co má ve FHIR být */

  private cile(): Cil[] {
    // první zapnutí: odesílat od posledních 24 h (i návštěvy, které už běží), starší historie zůstává jen v aplikaci
    if (!this.mapa.od) { this.mapa.od = new Date(this.now - 24 * 3_600_000).toISOString(); this.ulozit(); }
    const od = Date.parse(this.mapa.od);
    const navstevy = this.d.navstevy().filter((n) => Date.parse(n.zacatek) >= od && !n.anonymizovano);
    const cile: Cil[] = [];
    const zarizeni = new Set<string>();
    const subjekt = (n: Navsteva) => (n.fhir_patient ? { subject: { reference: `Patient/${n.fhir_patient}` } } : {});

    for (const n of navstevy) {
      zarizeni.add(n.zarizeni);
      const enc = `encounter:${n.id}`;
      cile.push({ klic: enc, typ: 'Encounter', navsteva: n.id, zdroj: {
        resourceType: 'Encounter',
        identifier: [{ system: `${HUGO_CS}/navsteva`, value: n.id }],
        status: n.konec ? 'finished' : 'in-progress',
        class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
        type: [{ coding: [{ system: HUGO_CS, code: n.vysetreni || 'odber' }], text: VYSETRENI_POPIS[n.vysetreni] ?? n.vysetreni }],
        ...subjekt(n),
        period: { start: n.zacatek, ...(n.konec ? { end: n.konec } : {}) },
        meta: { tag: [{ system: HUGO_CS, code: 'hugo' }] },
      } });
      for (const kdy of ['pred', 'po'] as const) {
        const hodnota = n.strach[kdy];
        if (hodnota === null) continue;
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
    if (!this.d.zapnuto()) return;
    let zmena = false;
    for (const c of this.cile()) {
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
    if (zmena) { this.ulozit(); this.naplanovat(0); }
  }

  /** zavolat po každé změně stavu; sloučí rychlé změny do jedné */
  zmeneno(): void {
    if (this.souladCasovac) return;
    this.souladCasovac = setTimeout(() => { this.souladCasovac = null; try { this.soulad(); } catch { /* další změna to zkusí znovu */ } }, 1000);
  }

  /* ------------------------------------------------------------ odesílání */

  private naplanovat(ms: number): void {
    if (this.casovac) clearTimeout(this.casovac);
    this.casovac = setTimeout(() => { this.casovac = null; void this.zpracovat(); }, ms);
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
    if (this.bezi || !this.d.zapnuto()) return;
    this.bezi = true;
    try {
      const ted = this.now;
      for (const op of [...this.fronta]) {
        if (op.dalsi > ted) continue;
        const zdroj = this.doplnOdkazy(op.zdroj) as Zdroj | null;
        if (!zdroj) continue; // čeká na Encounter/Device
        const m = this.mapa.mapa[op.klic];
        op.metoda = m ? 'PUT' : 'POST';
        try {
          const ulozeny = m
            ? await this.d.klient.aktualizovat({ ...zdroj, id: m.fhir_id })
            : await this.d.klient.vytvorit(zdroj);
          const fhirId = m?.fhir_id ?? ulozeny.id;
          if (!fhirId) throw new Error('Server nevrátil id.');
          this.mapa.mapa[op.klic] = { typ: op.typ, fhir_id: fhirId, otisk: op.otisk, cas: new Date(this.now).toISOString() };
          this.fronta = this.fronta.filter((x) => x !== op);
          this.zaznam({ ...op, stav: 'ok', fhir_id: fhirId, cas: new Date(this.now).toISOString() });
          if (op.typ === 'DocumentReference' && op.klic.startsWith('souhrn:')) void this.doPameti(op.klic.slice(7));
        } catch (e) {
          op.pokusy += 1;
          op.stav = 'chyba';
          op.chyba = (e as Error).message.slice(0, 200);
          op.http = (e as { status?: number }).status;
          op.dalsi = this.now + Math.min(300_000, 2000 * 2 ** Math.min(op.pokusy, 8));
          this.zaznam({ ...op, cas: new Date(this.now).toISOString() });
          if ((e as { status?: number }).status === 0) break; // server nedostupný: zbytek fronty počká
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
    if (!n?.souhrn?.text || !this.d.vektory) return;
    const o = otisk(n.souhrn.text);
    if (this.mapa.pamet[navstevaId] === o) return;
    const patient = n.fhir_patient ?? `navsteva:${n.id}`;
    const encounter = this.mapa.mapa[`encounter:${n.id}`]?.fhir_id;
    try {
      await this.d.vektory.vlozit({ patient, encounter, vysetreni: n.vysetreni || 'odber', druh: 'souhrn', text: n.souhrn.text, vytvoreno: n.souhrn.cas });
      for (const veta of coPomohlo(n.souhrn.text)) {
        await this.d.vektory.vlozit({ patient, encounter, vysetreni: n.vysetreni || 'odber', druh: 'co_pomohlo', text: veta, vytvoreno: n.souhrn.cas });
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

  stavNavstevy(id: string): FhirStav {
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
    if (this.casovac) clearTimeout(this.casovac);
    if (this.souladCasovac) clearTimeout(this.souladCasovac);
  }
}
