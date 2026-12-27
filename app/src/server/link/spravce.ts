/**
 * Spojení s medvídky přes WebSocket: hello a párování, události → příjem fáze 2, živý stav,
 * odesílání konfigurace a příkazů (s čekáním na ack). Implementuje Link z ./index.ts.
 * Do konzole jen MAC, id a typ zprávy: nikdy token ani to, co kdo řekl.
 */
import { randomInt } from 'node:crypto';
import type { RawData, WebSocket } from 'ws';
import { hlaseniAktualizace } from '../../shared/diagnostika.js';
import type { Device, Snapshot } from '../../shared/schema.js';
import {
  BEAR_STAVY, BearZprava, deviceToConfig, jeKrokPro, MsgHello, type ConfigZprava, type OdpovedHello, type PrikazZprava, type UpozorneniAck,
} from '../../shared/protokol.js';
import type { CekajiciMedvidek, ParovaniRequest, PrikazVysledek, PuvodniZarizeniParovani, SpojeniZarizeni } from '../../shared/udalosti.js';
import type { Faze2Sluzby } from '../events/faze2.js';
import type { SluzbaDomova } from '../domov/sluzba.js';
import { PredaniFirmwaru, type PripravenyMedvidek } from '../firmware/predani.js';
import { casUdalosti } from '../events/ingest.js';
import type { Jadro } from '../events/jadro.js';
import { verejnaChyba } from './diagnostika.js';
import { MEDVIDEK_ODPOJEN, type Link, type PrikazBezId } from './index.js';
import { Parovani } from './parovani.js';
import { produkce } from '../podminky.js';
import { klicUpozorneni, naUdalost, zkratitPole, type Klic } from './prevod.js';

export interface CasyLinky {
  /** do kdy musí přijít hello */
  helloMs: number;
  /** po jak dlouhém tichu spojení zavřít (medvídek pinguje po 15 s) */
  necinnostMs: number;
  ackMs: number;
}
const CASY: CasyLinky = { helloMs: 10_000, necinnostMs: 45_000, ackMs: 8_000 };

const MAX_SPOJENI = 100;
const MAX_CEKAJICICH = 20;
const SKRYT_ODMITNUTE_MS = 10 * 60_000;
const ULOZIT_KONTAKT_MS = 60_000;
/** větší rozdíl hodin medvídka a počítače se vyrovná (podle času ve zprávě stav) */
const MAX_ODCHYLKA_MS = 3_000;
/** jak často zkoušet nepotvrzené „vydat/vratit" u připojeného medvídka */
const OPAKOVAT_CEKAJICI_MS = 30_000;
/** a kolikrát za jedno připojení: kdyby se potvrzení pořád ztrácelo, nesmí „vydat" mazat paměť dokola */
const MAX_OPAKOVANI = 3;

const OFFLINE: PrikazVysledek = { ok: false, zprava: MEDVIDEK_ODPOJEN };

export class ChybaParovani extends Error {
  constructor(readonly kod: number, zprava: string) {
    super(zprava);
  }
}

interface Spoj {
  ws: WebSocket;
  faze: 'hello' | 'ceka' | 'sparovany' | 'zavreno';
  mac: string;
  id: string;
  cekajici?: CekajiciMedvidek;
  poslanyConfig?: ConfigZprava;
  ulozenKontakt: number;
  /** adresa tohoto počítače, na kterou se medvídek připojil */
  mistniAdresa?: string;
  /** kdy naposledy odešel příkaz mazající paměť */
  posledniMazani: number;
  opakovani: number;
  /** o kolik jdou hodiny počítače před hodinami medvídka (ms), změřeno z posledního stavu */
  posunHodin?: number;
}

const bezUdaju = (pripojeno: boolean, zbytek: Partial<SpojeniZarizeni> = {}): SpojeniZarizeni => ({
  pripojeno, posledni_kontakt: null, stav: null, v_rozhovoru: false, hlasitost: null, jas: null,
  ram_kb: null, uptime_s: null, rssi: null, fw: null, ip: null, ota: null, ...zbytek,
});

/** Jen známý důvod odmítnutí. Odpověď medvídka nikdy nesmí napodobit chybu spojení. */
function odmitnutiPrikazu(zprava: string) {
  return zprava === 'rozhovor už běží' ? 'Medvídek už je v rozhovoru.' : 'Medvídek příkaz odmítl.';
}

/** FÁZE 6: údaje o dítěti jdou do medvídka vždy spolu (jmeno, vek, vysetreni, jazyk) */
const POLE_DITETE = ['jmeno', 'vek', 'vysetreni', 'jazyk'] as const;

/** Prázdné jméno medvídek bere jako „smaž jméno“: posílá se jen, když ho sestra opravdu smazala (dřív poslané nebylo prázdné). */
function bezPrazdnehoJmena(c: ConfigZprava, dosud?: string): ConfigZprava {
  if (c.jmeno || dosud) return c;
  const { jmeno: _j, ...zbytek } = c;
  return zbytek as ConfigZprava;
}

const typChyby = (e: unknown) => (e as NodeJS.ErrnoException)?.code ?? (e instanceof Error ? e.name : 'neznámá chyba');

type Hacky = ReturnType<Faze2Sluzby['hooks']['snapshot']>;

export class SpravceSpojeni implements Link {
  private readonly parovani: Parovani;
  private readonly casy: CasyLinky;
  private readonly now: () => number;
  private spoje = new Set<Spoj>();
  private posledniZadost = -1;
  readonly firmware?: PredaniFirmwaru;
  /** Přístup už je zrušený. Do odpovědi držíme jen cíl a číslo příkazu. */
  private readonly odparovani = new Map<string, { mac: string; cislo?: number }>();
  /** poslední známý stav spárovaných od startu serveru */
  private stavy = new Map<string, SpojeniZarizeni>();
  private odmitnute = new Map<string, number>();
  private potvrzeni = new Map<number, { spoj: Spoj; hotovo: (v: PrikazVysledek) => void; odmitnuto?: () => void }>();
  private dalsiPrikaz = randomInt(1, 1_000_000);
  private readonly boot = randomInt(0, 2 ** 31);
  private seq = 0;
  private readonly odhlasit: () => void;

  constructor(private readonly d: {
    jadro: Jadro; f2: Pick<Faze2Sluzby, 'prijmout' | 'navstevy' | 'upozorneni'>; soubor: string; now?: () => number; casy?: Partial<CasyLinky>;
    predAktualizaci?: () => void;
    domov?: Pick<SluzbaDomova, 'zprava' | 'konfigurace' | 'rezervovano'>;
  }) {
    this.now = d.now ?? Date.now;
    this.casy = { ...CASY, ...d.casy };
    this.parovani = new Parovani(d.soubor, this.now);
    if (d.predAktualizaci) {
      this.firmware = new PredaniFirmwaru({
        ted: this.now, obnovit: d.predAktualizaci,
        pripraveny: (id) => this.cilAktualizace(id),
        zmena: () => d.jadro.notifyChange(),
        poslat: (id, url, md5, odmitnuto) => {
          const spoj = this.aktivni(id);
          if (!spoj) return Promise.resolve(OFFLINE);
          this.stavy.get(id)!.ota = null;
          return this.odeslat(spoj, { prikaz: 'ota', url, md5 }, odmitnuto);
        },
      });
    }
    this.odhlasit = d.jadro.onChange(() => this.poslatZmeny());
  }

  /* ------------------------------------------------------------ spojení */

  prijmout(ws: WebSocket, ip: string, mistniAdresa?: string): void {
    ws.on('error', () => {}); // např. příliš velká zpráva; následuje close
    if (this.spoje.size >= MAX_SPOJENI) { ws.terminate(); return; }
    const spoj: Spoj = { ws, faze: 'hello', mac: '', id: '', ulozenKontakt: 0, mistniAdresa, posledniMazani: 0, opakovani: 0 };
    this.spoje.add(spoj);

    const bezHello = setTimeout(() => { if (spoj.faze === 'hello') ws.terminate(); }, this.casy.helloMs);
    const ticho = setTimeout(() => ws.terminate(), this.casy.necinnostMs);
    ws.on('ping', () => ticho.refresh());
    ws.on('message', (data: RawData, binarni: boolean) => {
      ticho.refresh();
      if (!binarni && spoj.faze !== 'zavreno') this.zprava(spoj, String(data), ip);
    });
    ws.on('close', () => {
      clearTimeout(bezHello);
      clearTimeout(ticho);
      this.ukoncene(spoj);
    });
  }

  private zprava(spoj: Spoj, text: string, ip: string): void {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      if (spoj.faze === 'hello') this.zavrit(spoj);
      else console.warn(`Medvídek ${spoj.mac}: nečitelná zpráva přeskočena.`);
      return;
    }
    try {
      if (spoj.faze === 'hello') {
        const hello = MsgHello.safeParse(zkratitPole(json));
        if (hello.success) this.hello(spoj, hello.data, ip);
        else this.zavrit(spoj);
      } else if (spoj.faze === 'sparovany') {
        const z = BearZprava.safeParse(zkratitPole(json));
        if (z.success) this.zpracovat(spoj, z.data);
        else console.warn(`Medvídek ${spoj.id}: neznámá nebo neplatná zpráva přeskočena.`);
      }
      // dokud čeká na spárování, nic jiného nepřijímáme
    } catch (e) {
      console.error(`Medvídek ${spoj.mac || '?'}: zprávu se nepodařilo zpracovat (${typChyby(e)}).`);
    }
  }

  private hello(spoj: Spoj, h: MsgHello, ip: string): void {
    const mac = h.mac.toUpperCase();
    const zaznam = this.parovani.podleMac(mac);
    spoj.mac = mac;
    const udaje = { fw: h.fw, ip: h.ip || ip, rssi: h.rssi };
    // V průběhu rušení tokenu se nesmí pod stejnou vazbou otevřít další spojení.
    if (this.probihaOdparovani(mac, h.id)) {
      this.odmitnoutSpoj(spoj, 'probíhá odpárování');
      return;
    }
    if (h.token && zaznam) {
      if (!this.parovani.overit(mac, h.token)) {
        console.warn(`Medvídek ${mac}: neplatný token, spojení odmítnuto.`);
        this.odmitnoutSpoj(spoj, 'neplatný token');
        return;
      }
      if (this.d.jadro.getDevice(zaznam.id)) {
        this.pripojit(spoj, zaznam.id, { typ: 'vitej', id: zaznam.id }, udaje);
        return;
      }
    }
    // Znovupřipojení v téže milisekundě nesmí převzít schválení předchozí žádosti.
    this.posledniZadost = Math.max(this.now(), this.posledniZadost + 1);
    this.zaradit(spoj, { mac, ...udaje, od: new Date(this.posledniZadost).toISOString() });
  }

  private zaradit(spoj: Spoj, cekajici: CekajiciMedvidek): void {
    for (const s of this.spoje) if (s !== spoj && s.faze === 'ceka' && s.mac === cekajici.mac) this.zahodit(s);
    if ([...this.spoje].filter((s) => s.faze === 'ceka').length >= MAX_CEKAJICICH) { this.zavrit(spoj); return; }
    spoj.faze = 'ceka';
    spoj.cekajici = cekajici;
    this.poslat(spoj, { typ: 'sparovani_ceka' });
    this.d.jadro.notifyChange();
  }

  private pripojit(spoj: Spoj, id: string, odpoved: OdpovedHello, udaje: { fw: string; ip: string; rssi: number }): void {
    // už zavíraná spojení nechat doběhnout, ať jim stihne odejít „odmitnuto"
    for (const s of this.spoje) {
      if (s !== spoj && (s.faze === 'ceka' || s.faze === 'sparovany') && (s.id === id || s.mac === spoj.mac)) this.zahodit(s);
    }
    spoj.faze = 'sparovany';
    spoj.id = id;
    spoj.cekajici = undefined;
    const { fw, ip, rssi } = udaje;
    this.firmware?.odpojit(id); // ani nové spojení se stejnou adresou MAC nepřebírá schválení
    this.stavy.set(id, bezUdaju(true, { fw, ip, rssi, posledni_kontakt: new Date(this.now()).toISOString(), ota: this.stavy.get(id)?.ota ?? null }));
    this.poslat(spoj, odpoved);
    this.posliConfig(id);
    this.ulozitKontakt(spoj);
    console.log(`Medvídek ${id} připojen (${spoj.mac}).`);
    this.d.jadro.notifyChange();
    void this.poslatCekajiciPrikaz(spoj).catch((e) => console.error(`Medvídek ${id}: čekající příkaz selhal (${typChyby(e)}).`));
  }

  private ukoncene(spoj: Spoj): void {
    const { faze } = spoj;
    spoj.faze = 'zavreno';
    this.spoje.delete(spoj);
    for (const [cislo, p] of this.potvrzeni) {
      if (p.spoj !== spoj) continue;
      this.potvrzeni.delete(cislo);
      p.hotovo(OFFLINE);
    }
    if (faze === 'sparovany') this.odpojeny(spoj);
    if (faze === 'sparovany' || faze === 'ceka') this.d.jadro.notifyChange();
  }

  private odpojeny(spoj: Spoj): void {
    const s = this.stavy.get(spoj.id);
    if (!s || this.aktivni(spoj.id)) return;
    this.firmware?.odpojit(spoj.id);
    this.stavy.set(spoj.id, bezUdaju(false, { posledni_kontakt: s.posledni_kontakt, fw: s.fw, ip: s.ip, ota: s.ota }));
    if (s.posledni_kontakt && this.parovani.podleMac(spoj.mac)?.id === spoj.id) this.parovani.kontakt(spoj.mac, s.posledni_kontakt);
    console.log(`Medvídek ${spoj.id} odpojen.`);
  }

  /** nahrazené spojení: hned pryč, stav zařízení se jím už neřídí */
  private zahodit(spoj: Spoj): void {
    spoj.faze = 'zavreno';
    spoj.ws.terminate();
  }

  private zavrit(spoj: Spoj): void {
    const bylParovany = spoj.faze === 'sparovany';
    const byl = spoj.faze;
    spoj.faze = 'zavreno';
    if (bylParovany) this.odpojeny(spoj);
    if (byl === 'ceka' || bylParovany) this.d.jadro.notifyChange();
    spoj.ws.close(1000);
    // kdyby protějšek na zavření neodpověděl
    setTimeout(() => spoj.ws.terminate(), 1000).unref();
  }

  private odmitnoutSpoj(spoj: Spoj, duvod: string): void {
    this.poslat(spoj, { typ: 'odmitnuto', duvod });
    this.zavrit(spoj);
  }

  private poslat(spoj: Spoj, zprava: OdpovedHello | ConfigZprava | PrikazZprava | UpozorneniAck): void {
    if (spoj.ws.readyState === spoj.ws.OPEN) spoj.ws.send(JSON.stringify(zprava));
  }

  private aktivni(id: string): Spoj | undefined {
    return [...this.spoje].find((s) => s.faze === 'sparovany' && s.id === id);
  }

  private ulozitKontakt(spoj: Spoj): void {
    const kontakt = this.stavy.get(spoj.id)?.posledni_kontakt;
    if (!kontakt || this.now() - spoj.ulozenKontakt < ULOZIT_KONTAKT_MS) return;
    spoj.ulozenKontakt = this.now();
    this.parovani.kontakt(spoj.mac, kontakt);
  }

  /* ------------------------------------------------------------ události */

  private zpracovat(spoj: Spoj, z: BearZprava): void {
    const ruseni = this.odparovani.get(spoj.id);
    if (ruseni && (z.typ !== 'ack' || z.id !== ruseni.cislo)) return;
    // ack se vyřídí i po smazání zařízení (potvrzuje „odparovat")
    if (z.typ === 'ack') {
      const ceka = this.potvrzeni.get(z.id);
      if (ceka?.spoj !== spoj) return;
      this.potvrzeni.delete(z.id);
      if (!z.ok) ceka.odmitnuto?.();
      ceka.hotovo({ ok: z.ok, zprava: z.ok ? '' : odmitnutiPrikazu(z.zprava) });
      return;
    }
    const stav = this.stavy.get(spoj.id);
    if (!stav) return;
    const ted = new Date(this.now()).toISOString();
    stav.posledni_kontakt = ted;
    // Událost během ticha mezi zprávami stav může znamenat přítomnost dítěte.
    if (z.typ !== 'stav' && z.typ !== 'ota') this.firmware?.zneplatnit(spoj.id);
    this.ulozitKontakt(spoj);
    // Po vydání domů už může původní přepis chybět. Staré přivolání z oddělení nepatří nové rodině.
    if (z.typ === 'upozorneni' && this.d.domov?.rezervovano(spoj.id)) {
      const { boot, seq } = klicUpozorneni(spoj.mac, z.id);
      if (this.d.f2.upozorneni.uzPrijato(spoj.id, `${boot}-${seq}`)) {
        this.poslat(spoj, { typ: 'upozorneni_ack', id: z.id });
        return;
      }
    }
    if (z.typ !== 'stav' && this.d.domov) {
      const cas = this.casZpravy(spoj, 'ts' in z && typeof z.ts === 'number' ? z.ts : undefined);
      if (this.d.domov.zprava(spoj.id, z, cas)) {
        if (z.typ === 'upozorneni') this.poslat(spoj, { typ: 'upozorneni_ack', id: z.id });
        return;
      }
    }

    switch (z.typ) {
      case 'stav':
        // stav se neodkládá do fronty, takže jeho čas ukazuje hodiny medvídka právě teď
        if (z.ts && z.ts > 0) spoj.posunHodin = this.now() - z.ts * 1000;
        if (z.uptime_s !== undefined && stav.uptime_s !== null && z.uptime_s < stav.uptime_s) this.firmware?.zneplatnit(spoj.id);
        Object.assign(stav, {
          // Nový nebo neznámý stav ještě nepotvrzuje, že medvídka lze předat.
          stav: (BEAR_STAVY as readonly string[]).includes(z.stav) ? z.stav : null,
          v_rozhovoru: z.v_rozhovoru, hlasitost: z.hlasitost ?? null, jas: z.jas ?? null, ram_kb: z.ram_kb ?? null,
          uptime_s: z.uptime_s ?? null, rssi: z.rssi ?? null, fw: z.fw ?? stav.fw,
          faze: z.faze && jeKrokPro(this.d.jadro.getDevice(spoj.id)?.PROCEDURE ?? '', z.faze) ? z.faze : null,
          jazyk: z.jazyk || null, dychani: z.dychani ?? false,
          strach_pred: z.strach_pred ?? null, strach_po: z.strach_po ?? null,
        } satisfies Partial<SpojeniZarizeni>);
        this.firmware?.stav(spoj.id);
        this.d.jadro.notifyChange();
        this.zopakovatMazani(spoj, z.v_rozhovoru);
        return;
      case 'ota':
        // Výsledek bez čísla příkazu či verze nemůže odemknout zařízení.
        this.firmware?.zneplatnit(spoj.id);
        stav.ota = { ok: z.ok, zprava: hlaseniAktualizace(z.ok), cas: ted };
        this.d.jadro.notifyChange();
        return;
      case 'upozorneni': {
        // potvrdit hned po uložení: i tiché info a duplikát se stejným id (ten se jen potvrdí, nic nového se neukáže).
        // Jen když se zápis na disk nepovede, potvrzení nepřijde a medvídek ho pošle znovu: upozornění se tak neztratí.
        if (this.ulozit(spoj, z, klicUpozorneni(spoj.mac, z.id))) this.poslat(spoj, { typ: 'upozorneni_ack', id: z.id });
        return;
      }
      case 'faze':
        if (!jeKrokPro(this.d.jadro.getDevice(spoj.id)?.PROCEDURE ?? '', z.faze)) return;
        stav.faze = z.faze;
        this.d.jadro.notifyChange(); // spojení se změnilo, i když návštěva ne
        this.vysetreni(spoj, z);
        return;
      case 'strach':
      case 'souhrn':
      case 'pruvodce':
      case 'plan':
        this.vysetreni(spoj, z);
        return;
      case 'chyba':
        stav.posledni_chyba = { ...verejnaChyba(z.faze), cas: ted };
        this.d.jadro.notifyChange();
        this.ulozit(spoj, z, this.dalsiKlic());
        return;
      case 'pamet':
        if (z.akce === 'smazano_vse') this.d.jadro.smazatPamet(spoj.id);
        else this.ulozit(spoj, z, this.dalsiKlic());
        return;
      case 'replika':
        if (z.kdo === 'hugo') this.d.f2.navstevy.hugo(spoj.id, z, this.casZpravy(spoj, z.ts));
        this.ulozit(spoj, z, this.dalsiKlic());
        return;
      default:
        this.ulozit(spoj, z, this.dalsiKlic());
    }
  }

  /** kroky, strach a souhrn patří do knihy návštěv, ne do přepisu */
  private vysetreni(spoj: Spoj, z: Extract<BearZprava, { typ: 'faze' | 'strach' | 'souhrn' | 'pruvodce' | 'plan' }>): void {
    const d = this.d.jadro.getDevice(spoj.id);
    if (!d) return;
    const zarizeni = {
      zarizeni: d.id, nazev_zarizeni: d.nazev, oddeleni: d.oddeleni, umisteni: d.umisteni, vysetreni: d.PROCEDURE, jazyk: d.jazyk,
    };
    const cas = this.casZpravy(spoj, z.ts);
    const { navstevy } = this.d.f2;
    if (z.typ === 'strach') navstevy.strach(zarizeni, z, cas);
    else if (z.typ === 'souhrn') navstevy.souhrn(zarizeni, z, cas);
    // FÁZE 9 (PROTOCOL 8a): příprava na výkon a statečný plán od Huga
    else if (z.typ === 'pruvodce') {
      if (z.vysetreni !== undefined && z.vysetreni !== d.PROCEDURE) return;
      if (jeKrokPro(d.PROCEDURE, z.krok)) navstevy.pruvodce(zarizeni, { krok: z.krok, jak: z.jak }, cas);
    }
    else if (z.typ === 'plan') navstevy.plan({ zarizeni }, z.text, 'max', cas);
    else if (jeKrokPro(d.PROCEDURE, z.faze)) navstevy.faze(zarizeni, z.faze, cas);
  }

  /** o kolik sekund opravit ts medvídka, když jeho hodiny jdou jinak než počítač */
  private opravaHodin(spoj: Spoj): number {
    const posun = spoj.posunHodin ?? 0;
    return Math.abs(posun) > MAX_ODCHYLKA_MS ? Math.round(posun / 1000) : 0;
  }

  /** čas vzniku zprávy v ms; chybějící nebo nesmyslné ts = teď */
  private casZpravy(spoj: Spoj, ts: number | undefined): number {
    const ms = ts && ts > 0 ? (ts + this.opravaHodin(spoj)) * 1000 : 0;
    return casUdalosti({ ts: ms, uptime_ms: 0 }, 0, this.now());
  }

  private dalsiKlic(): Klic {
    return { boot: this.boot, seq: this.seq++ };
  }

  private ulozit(spoj: Spoj, z: BearZprava, klic: Klic): boolean {
    const udalost = naUdalost(z, klic);
    if (!udalost) return false;
    if (udalost.ts) udalost.ts += this.opravaHodin(spoj) * 1000;
    return this.d.f2.prijmout(spoj.id, { odeslano_uptime_ms: 0, udalosti: [udalost] }).ok;
  }

  /* ---------------------------------------------------- config a příkazy */

  zapomenoutRozhovor(id: string): void {
    const stav = this.stavy.get(id);
    if (!stav) return;
    delete stav.posledni_chyba;
    Object.assign(stav, { v_rozhovoru: false, faze: null, jazyk: null, dychani: false, strach_pred: null, strach_po: null });
  }

  /** Adresu určuje živé spojení a kniha párování, nikoli upravitelný údaj v YAML. */
  private zarizeniSpoje(spoj: Spoj): Device | undefined {
    if (this.odparovani.has(spoj.id) || this.parovani.podleMac(spoj.mac)?.id !== spoj.id) return;
    const d = this.d.jadro.getDevice(spoj.id);
    return d?.id === spoj.id ? d : undefined;
  }

  private shodnaNavsteva(d: Device) {
    const n = this.d.f2.navstevy.aktivni(d.id);
    return n && n.zarizeni === d.id && n.oddeleni === d.oddeleni
      && n.nazev_zarizeni === d.nazev && n.umisteni === d.umisteni
      && n.dite_jmeno === d.CHILD_NAME && n.dite_vek === d.CHILD_AGE && n.vysetreni === d.PROCEDURE ? n : undefined;
  }

  private konfigurace(spoj: Spoj, d: Device, dosud?: ConfigZprava): ConfigZprava {
    const nastaveni = this.d.jadro.getSettings();
    const domov = this.d.domov;
    if (domov?.rezervovano(d.id)) return deviceToConfig(domov.konfigurace(d), nastaveni);
    const config = deviceToConfig(d, nastaveni);
    if (!produkce()) return config;
    // Při běžném hlášení stavu nekopírujeme nezměněnou návštěvu každého medvídka.
    const stejne = dosud && POLE_DITETE.every((k) => dosud[k] === config[k]);
    // Změna YAML se hlásí ještě před zápisem návštěvy. Teprve její vlastní oznámení
    // smí uvolnit údaje dítěte. Čekající vrácení má přednost i po pádu mezi zápisy.
    const vraceni = this.parovani.podleMac(spoj.mac)?.ceka_prikaz?.prikaz === 'vratit';
    if (stejne || vraceni || !this.shodnaNavsteva(d)) {
      for (const k of POLE_DITETE) delete config[k];
      if (!d.CHILD_NAME && !d.CHILD_AGE && (dosud?.jmeno || dosud?.vek)) {
        config.jmeno = '';
        config.vek = '';
      }
    }
    return config;
  }

  private poslatZmeny(): void {
    for (const spoj of this.spoje) {
      if (spoj.faze !== 'sparovany' || !spoj.poslanyConfig || this.firmware?.probiha(spoj.id)) continue;
      const zarizeni = this.zarizeniSpoje(spoj);
      if (!zarizeni) continue;
      const dosud = spoj.poslanyConfig;
      const novy = this.konfigurace(spoj, zarizeni, dosud);
      const jine = (k: keyof ConfigZprava) => (k === 'jmeno' ? (dosud.jmeno ?? '') !== novy.jmeno : dosud[k] !== novy[k]);
      const klice = (Object.keys(novy) as (keyof ConfigZprava)[]).filter((k) => k !== 'typ' && jine(k));
      if (!klice.length) continue;
      // Ověřené údaje posíláme spolu. Při mazání mohou zůstat jen prázdné jméno a věk.
      const poslat = new Set<keyof ConfigZprava>(klice);
      if (POLE_DITETE.some((k) => poslat.has(k))) {
        for (const k of POLE_DITETE) if (k in novy) poslat.add(k);
      }
      const zprava = bezPrazdnehoJmena({ ...Object.fromEntries([...poslat].map((k) => [k, novy[k]])), typ: 'config' } as ConfigZprava, dosud.jmeno);
      // Pamatujeme jen odeslané hodnoty. Po smazání zapomeneme i původní vyšetření a jazyk.
      spoj.poslanyConfig = 'jmeno' in novy ? novy : { ...dosud, ...zprava };
      this.poslat(spoj, zprava);
    }
  }

  posliConfig(id: string, zmeny?: Omit<ConfigZprava, 'typ'>): boolean {
    const spoj = this.aktivni(id);
    if (!spoj || this.firmware?.probiha(id)) return false;
    const zarizeni = this.zarizeniSpoje(spoj);
    if (!zarizeni) return false;
    if (zmeny) {
      if (this.d.domov?.rezervovano(id)) return false; // profil, plán a lekce oddělení se domů neposílají
      // Jednorázové texty nejsou součástí automatické konfigurace.
      const { kontext: _k, plan: _p, pripraveno: _pr, lekce: _l, ...nastaveni } = zmeny;
      spoj.poslanyConfig = { ...spoj.poslanyConfig, ...nastaveni, typ: 'config' };
      this.poslat(spoj, { ...zmeny, typ: 'config' });
      return true;
    }
    spoj.poslanyConfig = this.konfigurace(spoj, zarizeni);
    // celá konfigurace (po připojení): prázdné jméno neposílat, medvídek by smazal jméno, které mu dal příkaz vydat
    this.poslat(spoj, bezPrazdnehoJmena(spoj.poslanyConfig));
    return true;
  }

  pripravitVraceni(id: string): void {
    const mac = this.parovani.macPodleId(id);
    if (!mac) return;
    this.firmware?.zneplatnit(id);
    // Po pádu mezi uvolněním zařízení v YAML a odesláním příkazu musí při dalším spojení přijít smazání.
    // Samotný příkaz dostane vlastní číslo, aby ani opožděné potvrzení původního vydání neodemklo zařízení.
    this.parovani.nastavCeka(mac, { prikaz: 'vratit', cislo: randomInt(1, 2 ** 47) });
    this.d.jadro.notifyChange();
  }

  async prikaz(id: string, p: PrikazBezId): Promise<PrikazVysledek> {
    if (p.prikaz === 'ota') return { ok: false, zprava: 'Aktualizaci musí správce potvrdit ve správě firmwaru.' };
    if (this.firmware?.probiha(id)) return { ok: false, zprava: 'Po aktualizaci počkejte na nové připojení medvídka.' };
    const mac = this.parovani.macPodleId(id);
    if (produkce() && p.prikaz === 'vydat' && mac && this.parovani.podleMac(mac)?.ceka_prikaz?.prikaz === 'vratit') {
      return { ok: false, zprava: 'Nejdřív dokončete vrácení medvídka.' };
    }
    // Smazání paměti si zapamatujeme dřív, než ho pošleme: nesmí se ztratit s výpadkem.
    const cislo = mac && (p.prikaz === 'vydat' || p.prikaz === 'vratit') ? randomInt(1, 2 ** 47) : undefined;
    if (mac && cislo) {
      this.parovani.nastavCeka(mac, { prikaz: p.prikaz as 'vydat' | 'vratit', cislo });
      this.d.jadro.notifyChange();
    }
    const spoj = this.aktivni(id);
    if (!spoj || spoj.mac !== mac) return OFFLINE;
    const vysledek = await this.odeslat(spoj, p);
    if (vysledek.ok && mac && cislo && !this.potvrzenyCekajici(mac, cislo)) {
      return { ok: false, zprava: 'Zkontrolujte aktuální přiřazení medvídka.' };
    }
    return vysledek;
  }

  private potvrzenyCekajici(mac: string, cislo: number): boolean {
    const zaznam = this.parovani.podleMac(mac);
    if (zaznam?.ceka_prikaz?.cislo !== cislo) return false;
    if (produkce() && zaznam.ceka_prikaz.prikaz === 'vratit') {
      // Po přerušení před vyčištěním YAML nebo knihy by uvolnění příkazu
      // při nejbližší změně poslalo právě smazané údaje zpět do medvídka.
      const d = this.d.jadro.getDevice(zaznam.id);
      if (!d || d.id !== zaznam.id || d.CHILD_NAME || d.CHILD_AGE || d.pas || d.pamet.length || this.d.f2.navstevy.aktivni(d.id)) return false;
    }
    this.parovani.nastavCeka(mac, undefined);
    this.d.jadro.notifyChange();
    return true;
  }

  private async poslatCekajiciPrikaz(spoj: Spoj): Promise<void> {
    const ceka = this.parovani.podleMac(spoj.mac)?.ceka_prikaz;
    const zarizeni = this.zarizeniSpoje(spoj);
    if (!ceka || !zarizeni || (ceka.prikaz === 'vydat' && this.d.domov?.rezervovano(spoj.id))) return;
    const n = ceka.prikaz === 'vydat' ? this.shodnaNavsteva(zarizeni) : undefined;
    if (produkce() && ceka.prikaz === 'vydat' && !n) return;
    const pripraveno = n?.priprava?.map((k) => k.krok).join(',');
    // údaje o dítěti se berou z aktuálního yaml; opožděné vydání samo rozhovor nezahajuje
    const p: PrikazBezId = ceka.prikaz === 'vratit'
      ? { prikaz: 'vratit' }
      : {
        prikaz: 'vydat', jmeno: zarizeni.CHILD_NAME, vek: zarizeni.CHILD_AGE, vysetreni: zarizeni.PROCEDURE,
        jazyk: zarizeni.jazyk, pas: zarizeni.pas, zacit: false,
        ...(n?.plan?.text ? { plan: n.plan.text } : {}), ...(pripraveno ? { pripraveno } : {}),
      };
    if ((await this.odeslat(spoj, p)).ok) this.potvrzenyCekajici(spoj.mac, ceka.cislo);
  }

  /** nepotvrzené smazání paměti zkouší i bez odpojení, ale nikdy neutne rozhovor */
  private zopakovatMazani(spoj: Spoj, vRozhovoru: boolean): void {
    if (vRozhovoru || spoj.opakovani >= MAX_OPAKOVANI || this.now() - spoj.posledniMazani < OPAKOVAT_CEKAJICI_MS
      || !this.parovani.podleMac(spoj.mac)?.ceka_prikaz) return;
    spoj.opakovani++;
    void this.poslatCekajiciPrikaz(spoj).catch((e) => console.error(`Medvídek ${spoj.id}: čekající příkaz selhal (${typChyby(e)}).`));
  }

  /** adresa, na které medvídek vidí tento počítač (pro URL aktualizace firmwaru) */
  adresaServeru(id: string): string | undefined {
    return this.aktivni(id)?.mistniAdresa?.replace(/^::ffff:/, '');
  }

  private cilAktualizace(id: string): PripravenyMedvidek | undefined {
    const spoj = this.aktivni(id);
    if (!spoj || spoj.ws.readyState !== spoj.ws.OPEN || this.odparovani.has(id)
      || this.parovani.macPodleId(id) !== spoj.mac || this.parovani.podleMac(spoj.mac)?.ceka_prikaz) return;
    const stav = this.stavy.get(id);
    if (!stav?.pripojeno || !stav.fw?.trim() || stav.stav !== 'klid' || stav.v_rozhovoru || stav.dychani || stav.faze) return;
    if (this.d.domov?.rezervovano(id) || this.d.f2.navstevy.aktivni(id)) return;
    const d = this.d.jadro.getDevice(id);
    if (!d || d.CHILD_NAME || d.CHILD_AGE || d.pamet.length || d.pas) return;
    for (const p of this.potvrzeni.values()) if (p.spoj === spoj && !p.odmitnuto) return;
    return { mac: spoj.mac, fw: stav.fw, oddeleni: d.oddeleni, nazev: d.nazev, umisteni: d.umisteni };
  }

  private odeslat(spoj: Spoj, p: PrikazBezId, odmitnuto?: () => void): Promise<PrikazVysledek> {
    if (p.prikaz !== 'ota') this.firmware?.zneplatnit(spoj.id);
    if (p.prikaz === 'vydat' || p.prikaz === 'vratit') spoj.posledniMazani = this.now();
    const cislo = this.dalsiPrikaz++;
    const ruseni = this.odparovani.get(spoj.id);
    if (ruseni) {
      if (p.prikaz !== 'odparovat' || ruseni.mac !== spoj.mac || ruseni.cislo !== undefined) return Promise.resolve(OFFLINE);
      ruseni.cislo = cislo;
    }
    return new Promise((ok) => {
      const limit = setTimeout(() => {
        this.potvrzeni.delete(cislo);
        ok({ ok: false, zprava: 'Medvídek neodpověděl.' });
      }, this.casy.ackMs);
      this.potvrzeni.set(cislo, { spoj, odmitnuto, hotovo: (v) => { clearTimeout(limit); ok(v); } });
      this.poslat(spoj, { ...p, typ: 'prikaz', id: cislo } as PrikazZprava);
    });
  }

  /* ------------------------------------------------------------ párování */

  private probihaOdparovani(mac: string, id?: string): boolean {
    return (id !== undefined && this.odparovani.has(id)) || [...this.odparovani.values()].some((r) => r.mac === mac);
  }

  private zrusitPristup(mac: string): void {
    try {
      this.parovani.odebrat(mac);
    } catch {
      throw new ChybaParovani(503, 'Přístup medvídka se nepodařilo zrušit. Zkontrolujte úložiště Centra a párování.');
    }
  }

  private overitVolneZarizeni(d: Device, puvodni: PuvodniZarizeniParovani | undefined, obnova = false): void {
    const { id } = d;
    const odpovida = puvodni
      ? d.nazev === puvodni.nazev && d.umisteni === puvodni.umisteni && d.oddeleni === puvodni.oddeleni
      : !produkce();
    if (!odpovida) {
      throw new ChybaParovani(409, 'Ověřte znovu název, umístění a oddělení vybraného medvídka.');
    }
    if (this.d.domov?.rezervovano(id)) throw new ChybaParovani(409, 'Před změnou párování ukončete zápůjčku domů.');
    if (this.d.f2.navstevy.aktivni(id) || (produkce() && (d.CHILD_NAME || d.CHILD_AGE || d.pamet.length || d.pas))) {
      throw new ChybaParovani(409, 'Před změnou párování vraťte medvídka a ověřte smazání paměti.');
    }
    const stav = this.spojeni(id);
    if (stav?.v_rozhovoru || (stav?.pripojeno && stav.stav !== 'klid')) {
      throw new ChybaParovani(409, 'Počkejte, až bude medvídek v klidu.');
    }
    const ceka = stav?.nepotvrzeno;
    // Po ztrátě tokenu smíme obnovit spojení se stejným zařízením. Příkaz k vrácení zůstane uložený u MAC.
    if (ceka && !(obnova && ceka === 'vratit')) throw new ChybaParovani(409, 'Medvídek ještě nepotvrdil předchozí příkaz.');
  }

  parovat(zadost: ParovaniRequest): Device {
    const { mac, nazev, oddeleni, umisteni } = zadost;
    if (this.probihaOdparovani(mac, zadost.id)) throw new ChybaParovani(409, 'Počkejte na dokončení odpárování medvídka.');
    const spoj = [...this.spoje].find((s) => s.faze === 'ceka' && s.mac === mac);
    if (!spoj?.cekajici) throw new ChybaParovani(404, 'Medvídek s touto adresou nečeká na spárování.');
    if (spoj.cekajici.od !== zadost.ceka_od || (this.odmitnute.get(mac) ?? 0) > this.now()) {
      throw new ChybaParovani(409, 'Žádost už není platná. Otevřete aktuální žádost.');
    }
    if (!zadost.id && zadost.puvodni) throw new ChybaParovani(400, 'Pro nový záznam neposílejte původní údaje.');
    const vybrane = zadost.id ? this.d.jadro.getDevice(zadost.id) : undefined;
    if (zadost.id && vybrane?.id !== zadost.id) throw new ChybaParovani(404, 'Zařízení nebylo nalezeno.');
    if (!oddeleni || !this.d.jadro.getSettings().oddeleni.includes(oddeleni)) {
      throw new ChybaParovani(409, 'Vyberte oddělení z aktuálního seznamu.');
    }
    const puvodniId = this.parovani.podleMac(mac)?.id;
    const puvodniMac = zadost.id ? this.parovani.macPodleId(zadost.id) : undefined;
    if (puvodniId && puvodniId !== zadost.id) {
      throw new ChybaParovani(409, 'Medvídek už patří jinému záznamu. Obnovte původní párování.');
    }
    if ((puvodniMac ?? '') !== zadost.puvodni_mac) {
      throw new ChybaParovani(409, 'Párování se mezitím změnilo. Ověřte původní adresu MAC.');
    }
    const cil = vybrane ?? this.d.jadro.pridejZarizeni({ nazev, oddeleni });
    const { id } = cil;
    const puvodni = vybrane ? zadost.puvodni : { nazev: cil.nazev, oddeleni: cil.oddeleni, umisteni: cil.umisteni };
    const overit = (d: Device) => {
      if (d.id !== id || this.parovani.macPodleId(id) !== puvodniMac || this.parovani.podleMac(mac)?.id !== puvodniId
        || spoj.faze !== 'ceka' || spoj.cekajici?.od !== zadost.ceka_od) {
        throw new ChybaParovani(409, 'Párování se mezitím změnilo. Otevřete aktuální žádost.');
      }
      if (!this.d.jadro.getSettings().oddeleni.includes(oddeleni)) throw new ChybaParovani(409, 'Vyberte oddělení z aktuálního seznamu.');
      this.overitVolneZarizeni(d, puvodni, puvodniId === id);
      if (this.pripojeno(id) || (puvodniMac && puvodniMac !== mac && this.cekaNaObnovu(puvodniMac))) {
        throw new ChybaParovani(409, 'Původní medvídek je připojený nebo čeká na obnovení párování.');
      }
    };
    overit(cil);
    let odebrano = false;
    let ulozene: Device;
    let token: string;
    try {
      ulozene = this.d.jadro.upravZarizeni(id, (d) => {
        overit(d);
        // Po kontrole čerstvého YAML, ale před změnou oddělení, musí být stará vazba pryč i na disku.
        // Při obnově stejné MAC naopak zachováme čekající vrácení až do vydání nového tokenu.
        if (puvodniMac && puvodniMac !== mac) {
          this.zrusitPristup(puvodniMac);
          odebrano = true;
          this.stavy.delete(id);
        }
        return { mac, nazev, oddeleni, umisteni };
      });
      token = this.parovani.sparovat(mac, id).token;
    } catch (e) {
      if (!odebrano) throw e;
      // YAML už může obsahovat nové oddělení. Starý přístup proto nikdy neobnovujeme.
      this.d.jadro.notifyChange();
      throw new ChybaParovani(503, 'Původní přístup byl zrušen. Záznam zůstal bez párování. Obnovte seznam a ověřte medvídka i jeho umístění.');
    }
    if (!puvodniMac) this.stavy.delete(id);
    this.odmitnute.delete(mac);
    this.pripojit(spoj, id, { typ: 'sparovano', token, id }, spoj.cekajici);
    return this.overlay([ulozene])[0];
  }

  private cekaNaObnovu(mac: string): boolean {
    return (this.odmitnute.get(mac) ?? 0) <= this.now()
      && [...this.spoje].some((s) => s.faze === 'ceka' && s.mac === mac);
  }

  odmitnout(mac: string, od: string): boolean {
    const spoje = [...this.spoje].filter((s) => s.faze === 'ceka' && s.mac === mac && s.cekajici?.od === od);
    if (!spoje.length) return false;
    this.odmitnute.set(mac, this.now() + SKRYT_ODMITNUTE_MS);
    for (const s of spoje) this.odmitnoutSpoj(s, 'odmítnuto technikem');
    return true;
  }

  /** Nejdřív trvale zruší přístup, teprve potom požádá připojeného medvídka o smazání tokenu. */
  async odparovat(id: string, ocekavanaMac: string, puvodni?: PuvodniZarizeniParovani): Promise<void> {
    if (this.probihaOdparovani(ocekavanaMac, id)) throw new ChybaParovani(409, 'Počkejte na dokončení odpárování medvídka.');
    const mac = this.parovani.macPodleId(id);
    if (!mac) throw new ChybaParovani(404, 'Zařízení nemá spárovaného medvídka.');
    // Před odesláním ověříme čerstvý záznam. Po čekání na odpověď už YAML neměníme.
    this.d.jadro.upravZarizeni(id, (d) => {
      if (d.id !== id || mac !== ocekavanaMac || this.parovani.macPodleId(id) !== mac || this.cekaNaObnovu(mac)) {
        throw new ChybaParovani(409, 'Párování se mezitím změnilo. Ověřte původní adresu MAC.');
      }
      this.overitVolneZarizeni(d, puvodni);
      return { mac: '' };
    });
    const spoj = this.aktivni(id);
    // Po restartu už starý token nesmí platit ani při ztrátě potvrzení.
    this.zrusitPristup(mac);
    this.odparovani.set(id, { mac });
    try {
      this.d.jadro.notifyChange();
      if (spoj) await this.odeslat(spoj, { prikaz: 'odparovat' });
    } finally {
      this.odparovani.delete(id);
      this.zapomenout(id, spoj);
      this.d.jadro.notifyChange();
    }
  }

  zarizeniSmazano(id: string): void {
    if (this.odparovani.has(id)) return;
    const mac = this.parovani.macPodleId(id);
    const spoj = this.aktivni(id);
    if (mac) this.parovani.odebrat(mac); // token přestává platit hned
    if (spoj) void this.odeslat(spoj, { prikaz: 'odparovat' }).then(() => this.zapomenout(id, spoj));
    this.stavy.delete(id);
  }

  private zapomenout(id: string, spoj: Spoj | undefined): void {
    if (spoj && spoj.faze !== 'zavreno') this.zavrit(spoj);
    this.stavy.delete(id);
  }

  /* ----------------------------------------------------------------- Link */

  pripojeno(id: string): boolean {
    return !!this.aktivni(id);
  }

  spojeni(id: string): SpojeniZarizeni | undefined {
    const mac = this.parovani.macPodleId(id) ?? this.odparovani.get(id)?.mac;
    if (!mac) return undefined;
    const nepotvrzeno = this.odparovani.has(id) ? 'odparovat' : this.firmware?.probiha(id) ? 'ota'
      : this.parovani.podleMac(mac)?.ceka_prikaz?.prikaz;
    const ota_revize = !nepotvrzeno && this.firmware?.revize(id);
    return {
      ...(this.stavy.get(id) ?? bezUdaju(false)),
      ...(nepotvrzeno ? { nepotvrzeno } : {}),
      ...(ota_revize ? { ota_revize } : {}),
    };
  }

  overToken(token: string): string | null {
    return this.parovani.idPodleTokenu(token);
  }

  /* ------------------------------------------------------ snapshot a háčky */

  private snimek(): Required<Pick<Snapshot, 'spojeni' | 'cekajiciNaParovani'>> {
    const ted = this.now();
    for (const [mac, do_] of this.odmitnute) if (do_ <= ted) this.odmitnute.delete(mac);
    return {
      spojeni: Object.fromEntries([...this.parovani.idcka(), ...this.odparovani.keys()].map((id) => [id, this.spojeni(id)!])),
      cekajiciNaParovani: [...this.spoje]
        .flatMap((s) => (s.faze === 'ceka' && s.cekajici && !this.odmitnute.has(s.mac) ? [s.cekajici] : []))
        .sort((a, b) => a.od.localeCompare(b.od) || a.mac.localeCompare(b.mac)),
    };
  }

  /** stav, aktivitu a poslední kontakt určuje jen spojení (hodnoty z yaml se ignorují); baterii medvídek nehlásí */
  overlay(devices: Device[], proPrehled = false): Device[] {
    return devices.map((d) => {
      const s = this.stavy.get(d.id);
      // Adresu probíhajícího odpárování smí zobrazit přehled, nesmí ověřit předání.
      const mac = this.parovani.macPodleId(d.id) ?? (proPrehled ? this.odparovani.get(d.id)?.mac : undefined);
      if (!this.aktivni(d.id) || !s) {
        const naposledy = s?.posledni_kontakt ?? (mac ? this.parovani.podleMac(mac)?.posledni_kontakt : undefined) ?? '';
        return { ...d, mac: mac ?? '', stav: 'offline', aktivita: 'klid', baterie: null, posledni_aktivita: naposledy };
      }
      const aktivita = s.stav === 'poslouchá' || s.stav === 'přemýšlí' || s.stav === 'mluví' ? s.stav : 'klid';
      return {
        ...d, mac: mac ?? '', stav: s.stav === 'chyba' ? 'chyba' : 'online', aktivita, baterie: null,
        firmware_verze: s.fw?.slice(0, 40) || d.firmware_verze, posledni_aktivita: s.posledni_kontakt ?? '',
      };
    });
  }

  /** háčky do jádra (events/hooks.ts): fáze 2 doplněná o živé spojení */
  hacky(zaklad: Faze2Sluzby['hooks']) {
    return {
      snapshot: (): Hacky & ReturnType<SpravceSpojeni['snimek']> => ({ ...zaklad.snapshot(), ...this.snimek() }),
      overlay: (devices: Device[]) => this.overlay(zaklad.overlay(devices).filter((d) => !this.d.domov?.rezervovano(d.id)), true),
      noveDite: async (id: string) => {
        this.zapomenoutRozhovor(id);
        await zaklad.noveDite(id);
      },
      smazano: async (id: string) => {
        this.zarizeniSmazano(id);
        await zaklad.smazano(id);
      },
    };
  }

  zastavit(): void {
    this.odhlasit();
    for (const s of this.spoje) this.zahodit(s);
  }
}
