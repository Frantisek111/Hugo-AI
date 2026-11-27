/**
 * Retence a mazání citlivých dat: přepisy, souhrny (data/souhrny/YYYY-MM-DD/<id>.json) a upozornění.
 * Nevyřízená naléhavá a „ponechat pro hlášení" se nemažou nikdy (hlídá KnihaUpozorneni.smazat).
 * Anonymní statistiky (data/statistiky) zůstávají.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { KnihaUpozorneni } from './alerts/engine.js';
import type { Jadro } from './events/jadro.js';
import type { Prepisy } from './events/prepisy.js';
import { denZ, JE_DEN, nactiText, vypisSlozku } from './events/soubory.js';

export class Retence {
  constructor(private readonly d: {
    souhrny: string; prepisy: Prepisy; kniha: KnihaUpozorneni; jadro: Jadro; now: () => number;
  }) {}

  /** smaže všechno starší než nastaveni.upozorneni.retence_hodin */
  smazatStare(): void {
    const hranice = this.d.now() - this.d.jadro.getSettings().upozorneni.retence_hodin * 3_600_000;
    this.proved([
      () => this.d.prepisy.smazatStarsi(hranice),
      () => this.smazatSouhrny((den, soubor) => den < denZ(hranice) || !(vygenerovano(soubor) >= hranice)),
      () => this.d.kniha.smazat((u) => Date.parse(u.cas) < hranice),
    ]);
  }

  /** „Nové dítě" a smazání zařízení */
  smazatZarizeni(id: string): void {
    this.proved([
      () => this.d.prepisy.smazatZarizeni(id),
      () => this.smazatSouhrny((_den, soubor) => path.basename(soubor).startsWith(`${id}.`)),
      () => this.d.kniha.smazat((u) => u.zarizeni === id),
    ]);
  }

  /** selhání jednoho kroku nezastaví ostatní; chyba se pak ohlásí */
  private proved(kroky: (() => unknown)[]): void {
    const chyby: unknown[] = [];
    for (const krok of kroky) {
      try { krok(); } catch (e) { chyby.push(e); }
    }
    if (chyby.length) throw new AggregateError(chyby, 'Některá citlivá data se nepodařilo smazat.');
  }

  private smazatSouhrny(filtr: (den: string, soubor: string) => boolean): void {
    for (const den of vypisSlozku(this.d.souhrny).filter((d) => JE_DEN.test(d))) {
      const slozka = path.join(this.d.souhrny, den);
      for (const nazev of vypisSlozku(slozka)) {
        const soubor = path.join(slozka, nazev);
        if (filtr(den, soubor)) fs.rmSync(soubor, { force: true, recursive: true });
      }
      if (!vypisSlozku(slozka).length) fs.rmdirSync(slozka);
    }
  }
}

/** NaN u poškozeného nebo nedokončeného souboru -> smaže se */
function vygenerovano(soubor: string): number {
  try {
    return Date.parse((JSON.parse(nactiText(soubor)) as { vygenerovano: string }).vygenerovano);
  } catch {
    return Number.NaN;
  }
}
