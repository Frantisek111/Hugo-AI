/**
 * FÁZE 9: rodiče („Nebojím se výkonu“, kontrakt shared/rodic.ts). Kód a tokeny jen jako hash (data/rodice.json),
 * události pro rodiče jen v paměti a přísně filtrované: krok, strach, příprava, plán, Hugo online/činnost, prosba, hotovo.
 * Přepis, souhrn a ostatní upozornění rodič NIKDY nedostane (dítě musí mít s Hugem bezpečné místo).
 */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { ChybaProvozu } from '../podminky.js';
import { krokyPro, type Krok } from '../../shared/protokol.js';
import {
  ABECEDA_KODU, KOD_DELKA, KOD_PLATNOST_DNI, PLAN_MAX,
  type PozvankaRodice, type PripojeniRodice, type PripravaRodice, type RodicSnapshot, type RodicUdalost,
} from '../../shared/rodic.js';
import type { SpojeniZarizeni, Upozorneni } from '../../shared/udalosti.js';
import { zkratit } from '../alerts/kratce.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { nactiText, stejneTajemstvi, zapisAtomicky } from '../events/soubory.js';
import type { KnihaNavstev } from '../vysetreni/kniha.js';

const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const sek = (ms: number) => Math.floor(ms / 1000);
const MAX_UDALOSTI = 50;
const PO_HOTOVO_MS = 24 * 3_600_000;
const POKUSY_ZA_MINUTU = 5;
const ZAMEK_PO_CHYBACH = 20;
const ZAMEK_MS = 15 * 60_000;

const Otisk = z.string().regex(/^[0-9a-f]{64}$/);
const Pozvanky = z.record(z.string().uuid(), z.object({
  // Starším pozvánkám přidělíme revizi při načtení. Kód ani jeho otisk neopustí úložiště.
  revize: z.string().uuid().default(() => randomUUID()),
  kodHash: Otisk.nullable(), vyprsi: z.string().datetime({ offset: true }).nullable(), tokeny: z.array(Otisk).max(10),
}));
type Pozvanky = z.infer<typeof Pozvanky>;

const poLhute = (n: Navsteva, ted: number) => n.stav === 'hotovo'
  && ted - Date.parse(n.dokonceno ?? n.casova_osa.at(-1)?.cas ?? n.zacatek) >= PO_HOTOVO_MS;
interface Pohled {
  krok: Krok | null; pred: number | null; po: number | null; priprava: Set<string>; plan: string; max: string;
  prosby: Map<string, boolean>; hotovo: boolean;
}
type Posli = (data: unknown) => void;

export interface ZavislostiRodicu {
  kniha: KnihaNavstev;
  dataDir: string;
  upozorneni: () => Upozorneni[];
  spojeni: (zarizeni: string) => SpojeniZarizeni | undefined;
  /** config medvídkovi (plan, pripraveno); false = offline */
  posliConfig: (zarizeni: string, zmeny: { plan?: string; pripraveno?: string }) => boolean;
  /** adresa aplikace pro rodiče do QR (RODIC_URL) */
  verejnaUrl: () => string;
  zmena?: () => void;
  oddeleni?: () => readonly string[];
  now?: () => number;
}

export class ChybaRodice extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export class SluzbaRodicu {
  private data: Pozvanky;
  private readonly soubor: string;
  private readonly odberatele = new Map<string, Set<Posli>>();
  private readonly udalosti = new Map<string, RodicUdalost[]>();
  private readonly pohledy = new Map<string, Pohled>();
  private readonly pokusy = new Map<string, { casy: number[]; chyby: number; zamekDo: number }>();
  private casovac: NodeJS.Timeout | null = null;

  constructor(private readonly d: ZavislostiRodicu) {
    this.soubor = path.join(d.dataDir, 'rodice.json');
    try { this.data = Pozvanky.parse(JSON.parse(nactiText(this.soubor) || '{}')); }
    catch { throw new ChybaProvozu('Soubor rodice.json se nepodařilo načíst. Obnovte ho ze zálohy.'); }
  }

  private get now() { return this.d.now?.() ?? Date.now(); }
  private ulozit(nove: Pozvanky) {
    zapisAtomicky(this.soubor, JSON.stringify(nove));
    this.data = nove;
  }

  private plati(id: string) {
    const doKdy = this.data[id]?.vyprsi;
    return !!doKdy && Date.parse(doKdy) > this.now;
  }

  private navsteva(id: string) {
    const n = this.plati(id) ? this.d.kniha.podleId(id) : undefined;
    return n && !n.konec && !n.anonymizovano && !poLhute(n, this.now) ? n : undefined;
  }

  /* ------------------------------------------------------------ sestra */

  /** Kontrola a navazující změna proběhnou ve stejném synchronním kroku. */
  overitPozvanku(id: string, revize: string | null): void {
    if ((this.info(id)?.revize ?? null) !== revize) {
      throw new ChybaRodice(409, 'Přístup rodiče se mezitím změnil. Zavřete okno a znovu otevřete pozvánku.');
    }
  }

  /** nový kód (starý tím neplatí); platí do uzavření, nejvýš 7 dní */
  pozvat(id: string): PozvankaRodice {
    const n = this.d.kniha.podleId(id);
    if (!n || n.konec || n.stav === 'uzavreno' || n.anonymizovano || poLhute(n, this.now)) throw new ChybaRodice(409, 'Návštěva už není přístupná rodiči.');
    const url = this.d.verejnaUrl();
    if (!url) throw new ChybaRodice(503, 'Přístup pro rodiče není nastavený. Požádejte správce Centra.');
    let kod: string;
    const stavajici = new Set(Object.values(this.data).map((z) => z.kodHash));
    do {
      kod = Array.from({ length: KOD_DELKA }, () => ABECEDA_KODU[randomInt(ABECEDA_KODU.length)]).join('');
    } while (stavajici.has(hash(kod)));
    const vyprsi = new Date(this.now + KOD_PLATNOST_DNI * 86_400_000).toISOString();
    const revize = randomUUID();
    this.ulozit({ ...this.data, [id]: { kodHash: hash(kod), vyprsi, revize, tokeny: [] } });
    this.odpojit(id);
    this.d.zmena?.();
    return { kod, vyprsi, revize, qr: { url, kod } };
  }

  /** „Zneplatnit“: kód i všechny tokeny rodiče */
  zneplatnit(id: string): void {
    const { [id]: _stara, ...zbytek } = this.data;
    this.ulozit(zbytek);
    this.odpojit(id);
    this.d.zmena?.();
  }

  info(id: string): Navsteva['rodic'] | undefined {
    const z = this.data[id];
    if (!z || !this.plati(id)) return undefined;
    return { pozvan: Boolean(z.kodHash), pripojen: z.tokeny.length > 0 || (this.odberatele.get(id)?.size ?? 0) > 0, vyprsi: z.vyprsi, revize: z.revize };
  }

  /* ------------------------------------------------------------ rodič */

  private omezit(ip: string): void {
    if (!this.pokusy.has(ip) && this.pokusy.size >= 4096) {
      this.zapomenoutPokusy();
      if (this.pokusy.size >= 4096) throw new ChybaRodice(429, 'Příliš mnoho pokusů. Zkuste to za chvíli.');
    }
    const p = this.pokusy.get(ip) ?? { casy: [], chyby: 0, zamekDo: 0 };
    if (p.zamekDo > this.now) throw new ChybaRodice(429, 'Příliš mnoho pokusů. Zkuste to za 15 minut.');
    p.casy = p.casy.filter((t) => this.now - t < 60_000);
    if (p.casy.length >= POKUSY_ZA_MINUTU) throw new ChybaRodice(429, 'Příliš mnoho pokusů. Zkuste to za minutu.');
    p.casy.push(this.now);
    this.pokusy.set(ip, p);
  }

  pripojit(kodZadany: string, ip: string): PripojeniRodice {
    this.omezit(ip);
    const kod = String(kodZadany ?? '').toUpperCase().replace(/[\s-]/g, '');
    const h = hash(kod);
    const id = Object.keys(this.data).find((k) => {
      const z = this.data[k];
      return z.kodHash && stejneTajemstvi(z.kodHash, h) && z.vyprsi && Date.parse(z.vyprsi) > this.now;
    });
    const n = id ? this.navsteva(id) : undefined;
    if (!id || !n) {
      const p = this.pokusy.get(ip)!;
      p.chyby += 1;
      if (p.chyby >= ZAMEK_PO_CHYBACH) { p.zamekDo = this.now + ZAMEK_MS; p.chyby = 0; }
      throw new ChybaRodice(404, 'Kód neplatí. Zkontrolujte ho, nebo požádejte sestru o nový.');
    }
    const token = randomBytes(32).toString('hex');
    const z = this.data[id];
    this.ulozit({ ...this.data, [id]: { ...z, tokeny: [...z.tokeny, hash(token)].slice(-10) } });
    this.pokusy.get(ip)!.chyby = 0;
    this.d.zmena?.();
    return { token, navsteva: { jmeno: n.dite_jmeno, vek: n.dite_vek, vysetreni: n.vysetreni || 'odber', cas: n.planovano ?? null, stav: n.stav ?? 'ceka' } };
  }

  /** id návštěvy podle tokenu rodiče; jinak 401 */
  overit(token: string | undefined): string {
    const h = hash(String(token ?? ''));
    const id = token ? Object.keys(this.data).find((k) => this.data[k].tokeny.some((t) => stejneTajemstvi(t, h))) : undefined;
    if (!id || !this.navsteva(id)) throw new ChybaRodice(401, 'Přístup vypršel. Požádejte sestru o nový kód.');
    return id;
  }

  private maxStav(n: Navsteva): RodicSnapshot['max'] {
    if (!n.zarizeni) return null;
    const s = this.d.spojeni(n.zarizeni);
    if (!s) return { online: false };
    const cinnost = s.dychani ? 'dycha' : s.v_rozhovoru ? 'povida' : 'ceka';
    return s.pripojeno ? { online: true, cinnost } : { online: false };
  }

  snapshot(id: string): RodicSnapshot {
    const n = this.navsteva(id);
    if (!n) throw new ChybaRodice(401, 'Přístup vypršel. Požádejte sestru o nový kód.');
    return {
      stav: n.stav ?? 'ceka', jmeno: n.dite_jmeno, vek: n.dite_vek, vysetreni: n.vysetreni || 'odber', cas: n.planovano ?? null,
      krok: n.faze_aktualni, kroky: krokyPro(n.vysetreni), strach_pred: n.strach.pred, strach_po: n.strach.po,
      plan: n.plan ?? null, pripraveno: n.priprava ?? [], max: this.maxStav(n), udalosti: [...(this.udalosti.get(id) ?? [])],
    };
  }

  /** co dítě udělalo doma v aplikaci; medvídek online → config hned, jinak půjde ve „vydat“ */
  priprava(id: string, p: Pick<PripravaRodice, 'plan'> & { pripraveno?: string[] }): RodicSnapshot {
    const n = this.navsteva(id);
    if (!n || n.stav === 'hotovo') throw new ChybaRodice(409, 'Po vyšetření už nelze změnit přípravu.');
    const kroky = krokyPro(n.vysetreni);
    const pripraveno = (p.pripraveno ?? []).filter((k): k is Krok => (kroky as readonly string[]).includes(k));
    if (pripraveno.length) this.d.kniha.pripravenoZDomova(id, pripraveno);
    if (typeof p.plan === 'string' && p.plan.trim()) this.d.kniha.plan({ navsteva: id }, p.plan.slice(0, PLAN_MAX), 'domov', this.now);
    const po = this.d.kniha.podleId(id)!;
    if (po.zarizeni && po.stav !== 'uzavreno') {
      this.d.posliConfig(po.zarizeni, { ...(po.plan?.text ? { plan: po.plan.text } : {}), pripraveno: pripravenoText(po) });
    }
    this.soulad();
    return this.snapshot(id);
  }

  /* ------------------------------------------------------------ živě */

  odebirat(id: string, posli: Posli): () => void {
    // Založit výchozí stav před přihlášením. První změna po snímku se nesmí ztratit.
    this.soulad([id]);
    const snapshot = this.snapshot(id);
    const s = this.odberatele.get(id) ?? new Set();
    s.add(posli);
    this.odberatele.set(id, s);
    const odejit = () => {
      s.delete(posli);
      if (!s.size && this.odberatele.get(id) === s) this.odberatele.delete(id);
    };
    try { posli({ typ: 'snapshot', ...snapshot }); } catch (e) { odejit(); throw e; }
    return odejit;
  }

  private odpojit(id: string): void {
    const puvodni = this.odberatele.get(id);
    this.odberatele.delete(id);
    this.udalosti.delete(id);
    this.pohledy.delete(id);
    for (const posli of puvodni ?? []) {
      try { posli({ typ: 'konec' }); } catch { /* ostatní telefony se i tak odpojí */ }
    }
  }

  private vyslat(id: string, u: RodicUdalost): void {
    const l = this.udalosti.get(id) ?? [];
    l.push(u);
    this.udalosti.set(id, l.slice(-MAX_UDALOSTI));
    for (const posli of this.odberatele.get(id) ?? []) {
      try { posli(u); } catch { /* přerušené spojení neblokuje ostatní rodiče */ }
    }
  }

  /** z aktuálního stavu odvodí nové události pro rodiče (jen sledované návštěvy) */
  soulad(ids: string[] = Object.keys(this.data)): void {
    const ted = sek(this.now);
    if (!ids.length) return;
    const upozorneni = this.d.upozorneni().filter((u) => u.prosba);
    const podleId = new Map(upozorneni.map((u) => [u.id, u]));
    for (const id of ids) {
      const n = this.navsteva(id);
      if (!n) { this.uzavreno(id); continue; }
      const pred = this.pohledy.get(id);
      const max = this.maxStav(n);
      const maxKlic = max ? `${max.online}:${max.cinnost ?? ''}` : '';
      const prosby = new Map(upozorneni
        .filter((u) => n.zarizeni && u.zarizeni === n.zarizeni && (!u.oddeleni || u.oddeleni === n.oddeleni) && Date.parse(u.cas) >= Date.parse(n.zacatek)
          && (!n.konec || Date.parse(u.cas) <= Date.parse(n.konec)))
        .map((u) => [u.id, u.stav === 'vyreseno'] as const));
      const nyni: Pohled = {
        krok: n.faze_aktualni, pred: n.strach.pred, po: n.strach.po, priprava: new Set((n.priprava ?? []).map((p) => `${p.krok}:${p.jak}`)),
        plan: n.plan?.text ?? '', max: maxKlic, prosby, hotovo: n.stav === 'hotovo',
      };
      this.pohledy.set(id, nyni);
      if (!pred) continue; // první pohled: nic se neposílá, je ve snapshotu
      if (nyni.krok && nyni.krok !== pred.krok) this.vyslat(id, { typ: 'krok', krok: nyni.krok, ts: ted });
      if (nyni.pred !== null && nyni.pred !== pred.pred) this.vyslat(id, { typ: 'strach', hodnota: nyni.pred, kdy: 'pred', ts: ted });
      if (nyni.po !== null && nyni.po !== pred.po) this.vyslat(id, { typ: 'strach', hodnota: nyni.po, kdy: 'po', ts: ted });
      for (const p of n.priprava ?? []) {
        if (!pred.priprava.has(`${p.krok}:${p.jak}`)) this.vyslat(id, { typ: 'pruvodce', krok: p.krok, jak: p.jak, vysetreni: n.vysetreni || 'odber', ts: ted });
      }
      if (nyni.plan && nyni.plan !== pred.plan) this.vyslat(id, { typ: 'plan', text: nyni.plan, ts: ted });
      if (max && nyni.max !== pred.max) this.vyslat(id, { typ: 'max', online: max.online, ...(max.cinnost ? { cinnost: max.cinnost } : {}), ts: ted });
      for (const [uid, vyrizeno] of prosby) {
        if (pred.prosby.get(uid) === vyrizeno) continue;
        const u = podleId.get(uid)!;
        // Jen prosba s přímým vzkazem smí rodiči dát konkrétní text. Bez něj může kratce vycházet z popisu pro personál.
        const vzkaz = u.vzkaz?.trim();
        const text = (vzkaz && u.uroven !== 'nalehave' && zkratit(vzkaz)) || 'Dítě o něco prosí.';
        this.vyslat(id, { typ: 'prosba', text, vyrizeno, ts: ted });
      }
      if (nyni.hotovo && !pred.hotovo) {
        const skore = n.strach.pred !== null && n.strach.po !== null ? ` Strach před ${n.strach.pred}, teď ${n.strach.po}.` : '';
        this.vyslat(id, { typ: 'hotovo', text: 'Vyšetření skončilo.' + skore, ts: ted });
      }
    }
  }

  zmeneno(): void {
    if (this.casovac) return;
    this.casovac = setTimeout(() => { this.casovac = null; try { this.soulad(); } catch { /* další změna */ } }, 300);
  }

  private zapomenoutPokusy(): void {
    for (const [ip, p] of this.pokusy) {
      const limit = p.chyby ? ZAMEK_MS : 60_000;
      if (p.zamekDo <= this.now && p.casy.every((t) => this.now - t >= limit)) this.pokusy.delete(ip);
    }
  }

  /** úklid: uzavřené, prošlé a 24 h po hotovo → pryč kód, tokeny a události */
  udrzba(): void {
    this.zapomenoutPokusy();
    const pryc = Object.keys(this.data).filter((id) => !this.navsteva(id));
    if (!pryc.length) return;
    const dalsi = { ...this.data };
    for (const id of pryc) delete dalsi[id];
    this.ulozit(dalsi);
    for (const id of pryc) this.odpojit(id);
    this.d.zmena?.();
  }

  zastavit(): void {
    if (this.casovac) clearTimeout(this.casovac);
    for (const id of this.odberatele.keys()) this.odpojit(id);
  }

  /** po uzavření návštěvy hned */
  uzavreno(id: string): void {
    if (this.data[id]) this.zneplatnit(id);
  }
}

/** „priprava,gumicka“ pro medvídka */
export const pripravenoText = (n: Pick<Navsteva, 'priprava'>) => (n.priprava ?? []).map((p) => p.krok).join(',');
