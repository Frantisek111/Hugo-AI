/**
 * Fronta událostí medvídka → HUGO Centrum. SPUSTITELNÁ SPECIFIKACE chování, které má mít firmware
 * (FreeRTOS úloha + kruhový buffer v PSRAM). Používá ji simulace (`npm run simulace`) a testy.
 *
 * Pravidla:
 *  - kapacita 200 událostí; když je plno, nejstarší se zahodí
 *  - heartbeat "stav" se do fronty nepřidá, když v ní čeká víc než 20 událostí (zastaralé heartbeaty nemají cenu)
 *  - posílá se po dávkách max. 10 událostí, nejstarší první, v jednom POST (UdalostiDavka)
 *  - za úspěch se počítá jen HTTP 200; teprve pak se dávka z fronty odebere
 *  - neúspěch: čeká-li ve frontě naléhavé "upozorneni", další pokus za 2 s (pořád dokola, dokud server nepotvrdí);
 *    jinak exponenciální odklad 2 s → 4 s → … → max 60 s; po úspěchu se odklad vrátí na 2 s
 *  - naléhavá událost probudí odesílání hned (nečeká na odklad)
 */
import type { FirmwareUdalost, UdalostiDavka } from './udalosti';

export const FRONTA = {
  KAPACITA: 200,
  MAX_HEARTBEATU_VE_FRONTE: 20,
  DAVKA: 10,
  NALEHAVE_RETRY_MS: 2000,
  MIN_ODKLAD_MS: 2000,
  MAX_ODKLAD_MS: 60000,
} as const;

/** Událost bez společných polí – ta doplní fronta (seq, boot, uptime_ms, ts). */
export type NovaUdalost = FirmwareUdalost extends infer U ? (U extends unknown ? Omit<U, 'seq' | 'boot' | 'uptime_ms' | 'ts'> : never) : never;

export interface Hodiny {
  /** millis() od startu */
  uptime(): number;
  /** unix ms, nebo 0 když čas není synchronizovaný */
  epoch(): number;
}

/** Odešle dávku, vrátí HTTP status (0 = síť nedostupná). */
export type Odesilatel = (davka: UdalostiDavka) => Promise<number>;

interface Polozka { udalost: FirmwareUdalost; naleha: boolean }

export class FrontaUdalosti {
  private polozky: Polozka[] = [];
  private seq = 0;
  private dalsiPokus = 0;
  private odklad: number = FRONTA.MIN_ODKLAD_MS;
  private probudit = false;
  /** kolik událostí se kvůli plné frontě zahodilo */
  zahozeno = 0;

  constructor(private boot: number, private hodiny: Hodiny, private odeslat: Odesilatel) {}

  get pocet(): number { return this.polozky.length; }
  get maNalehave(): boolean { return this.polozky.some((p) => p.naleha); }
  /** uptime, kdy nejdřív proběhne další pokus (pro testy) */
  get pristiPokus(): number { return this.dalsiPokus; }

  pridat(u: NovaUdalost): boolean {
    if (u.typ === 'stav' && this.polozky.length > FRONTA.MAX_HEARTBEATU_VE_FRONTE) return false;
    const udalost = { ...u, seq: this.seq++, boot: this.boot, uptime_ms: this.hodiny.uptime(), ts: this.hodiny.epoch() } as FirmwareUdalost;
    if (this.polozky.length >= FRONTA.KAPACITA) { this.polozky.shift(); this.zahozeno++; }
    const naleha = u.typ === 'upozorneni';
    this.polozky.push({ udalost, naleha });
    if (naleha) this.probudit = true;
    return true;
  }

  /**
   * Jeden krok odesílací smyčky (firmware ho volá cca každých 200 ms).
   * Vrací true, když se dávka odeslala a server ji potvrdil.
   */
  async krok(): Promise<boolean> {
    if (!this.polozky.length) return false;
    const now = this.hodiny.uptime();
    const naleha = this.maNalehave;
    const jeCas = now >= this.dalsiPokus;
    if (!jeCas && !(naleha && this.probudit)) return false;
    this.probudit = false;

    const davka = this.polozky.slice(0, FRONTA.DAVKA);
    let status = 0;
    try {
      status = await this.odeslat({ odeslano_uptime_ms: this.hodiny.uptime(), udalosti: davka.map((p) => p.udalost) });
    } catch {
      status = 0;
    }
    if (status === 200) {
      // mezitím mohla přetéct fronta – odeber jen to, co tam pořád je
      const odeslane = new Set(davka.map((p) => p.udalost.seq));
      this.polozky = this.polozky.filter((p) => !odeslane.has(p.udalost.seq));
      this.odklad = FRONTA.MIN_ODKLAD_MS;
      this.dalsiPokus = this.hodiny.uptime();
      return true;
    }
    if (naleha) {
      this.dalsiPokus = this.hodiny.uptime() + FRONTA.NALEHAVE_RETRY_MS;
    } else {
      this.dalsiPokus = this.hodiny.uptime() + this.odklad;
      this.odklad = Math.min(this.odklad * 2, FRONTA.MAX_ODKLAD_MS);
    }
    return false;
  }
}
