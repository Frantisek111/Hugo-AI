import { randomUUID } from 'node:crypto';
import type { PrikazVysledek } from '../../shared/udalosti.js';
import { StorageError } from '../storage/index.js';
import type { UlozenyFirmware } from './sklad.js';

/** Zpráva stav chodí po deseti sekundách. Ping, povídání ani potvrzení ji nenahrazují. */
const STARI_STAVU_MS = 25_000;
const OKNO_STAZENI_MS = 120_000;
const ZMENA = 'Stav medvídka se změnil. Ověřte připojení, adresu MAC a volného medvídka vyberte znovu.';

export type CilAktualizace = { mac: string; ota_revize: string };
export type PripravenyMedvidek = { mac: string; fw: string; oddeleni: string; nazev: string; umisteni: string };

type Stav = {
  cil: PripravenyMedvidek;
  revize: string;
  kdy: number;
  prenos?: { soubor: string; sha256: string; do: number; vydano: boolean };
};

function stejny(a: PripravenyMedvidek, b: PripravenyMedvidek | undefined): boolean {
  return !!b && a.mac === b.mac && a.fw === b.fw && a.oddeleni === b.oddeleni && a.nazev === b.nazev && a.umisteni === b.umisteni;
}

/**
 * Povolení platí jen pro současné spojení. Není na disku a po odpojení se neobnovuje.
 * Potvrzení příkazu ani úspěšné stažení neznamená, že se firmware nainstaloval.
 */
export class PredaniFirmwaru {
  private readonly stavy = new Map<string, Stav>();

  constructor(private readonly d: {
    ted: () => number;
    obnovit?: () => void;
    pripraveny: (id: string) => PripravenyMedvidek | undefined;
    zmena: () => void;
    poslat: (id: string, url: string, md5: string, odmitnuto: () => void) => Promise<PrikazVysledek>;
  }) {}

  private cerstvy(s: Stav): boolean {
    const stari = this.d.ted() - s.kdy;
    return stari >= 0 && stari < STARI_STAVU_MS;
  }

  /** Volá se jen při nové, platné zprávě stav. */
  stav(id: string): void {
    const cil = this.d.pripraveny(id);
    const s = this.stavy.get(id);
    if (!cil) return this.zneplatnit(id);
    if (s && stejny(s.cil, cil) && this.cerstvy(s)) {
      s.kdy = this.d.ted();
    } else if (s?.prenos) {
      this.zneplatnit(id);
    } else {
      this.stavy.set(id, { cil, revize: randomUUID(), kdy: this.d.ted() });
    }
  }

  /** Rozhovor, předání dítěti nebo změna zařízení ruší i dosud nevyužité stažení. */
  zneplatnit(id: string): void {
    const s = this.stavy.get(id);
    if (s?.prenos) s.prenos.vydano = true; // do dalšího připojení ho stále nelze vydat
    else this.stavy.delete(id);
  }

  odpojit(id: string): void {
    this.stavy.delete(id);
  }

  probiha(id: string): boolean {
    return !!this.stavy.get(id)?.prenos;
  }

  pouziva(soubor: string): boolean {
    for (const s of this.stavy.values()) if (s.prenos?.soubor === soubor) return true;
    return false;
  }

  revize(id: string): string | undefined {
    const s = this.stavy.get(id);
    return s && !s.prenos && this.cerstvy(s) ? s.revize : undefined;
  }

  overit(id: string, cil: CilAktualizace): void {
    this.d.obnovit?.();
    const s = this.stavy.get(id);
    if (!s || s.prenos || !this.cerstvy(s) || s.revize !== cil.ota_revize || s.cil.mac !== cil.mac
      || !stejny(s.cil, this.d.pripraveny(id))) throw new StorageError(409, ZMENA);
  }

  async spustit(id: string, cil: CilAktualizace, obraz: UlozenyFirmware, url: string): Promise<PrikazVysledek> {
    this.overit(id, cil);
    const s = this.stavy.get(id)!;
    s.prenos = { soubor: obraz.soubor, sha256: obraz.sha256, do: this.d.ted() + OKNO_STAZENI_MS, vydano: false };
    // Odeslání i rezervace jsou synchronní. Od přijetí příkazu může medvídek stahovat ještě před ack.
    const odpoved = this.d.poslat(id, url, obraz.md5, () => {
      if (this.stavy.get(id) === s) this.odmitnuto(id);
    });
    this.d.zmena();
    const { ok } = await odpoved;
    if (!ok && this.stavy.get(id) === s) this.zneplatnit(id);
    return {
      ok,
      zprava: ok ? 'Medvídek přijal příkaz. Po restartu ověřte verzi firmwaru.'
        : 'Medvídek příkaz nepotvrdil. Před dalším pokusem zkontrolujte připojení a verzi firmwaru.',
    };
  }

  /** Jen výslovné odmítnutí před výdejem souboru je bezpečné opakovat po dalším klidovém stavu. */
  odmitnuto(id: string): void {
    const s = this.stavy.get(id);
    if (s?.prenos && !s.prenos.vydano) {
      this.stavy.delete(id);
      this.d.zmena();
    }
  }

  /** Pro jediný autorizovaný GET. Při chybě čtení se tentýž požadavek s jinými daty neopakuje. */
  vyzvednout(id: string, soubor: string): string | undefined {
    const s = this.stavy.get(id);
    const p = s?.prenos;
    if (!s || !p || p.vydano || p.soubor !== soubor) return;
    p.vydano = true;
    this.d.obnovit?.();
    if (s !== this.stavy.get(id) || p.do <= this.d.ted() || !this.cerstvy(s) || !stejny(s.cil, this.d.pripraveny(id))) return;
    return p.sha256;
  }
}
