/**
 * Spárovaní medvídci: data/parovani.json (gitignore), klíč = MAC. Token se ukládá jen jako SHA-256.
 * `ceka_prikaz` = „vydat" / „vratit", které medvídek ještě nepotvrdil. Pošle se po připojení,
 * jinak by v něm zůstala paměť předchozího dítěte. Údaje o dítěti se sem neukládají.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { nactiText, stejneTajemstvi, zapisAtomicky } from '../events/soubory.js';

export interface CekajiciPrikaz {
  prikaz: 'vydat' | 'vratit';
  /** novější příkaz má jiné číslo; potvrzení staršího ho nesmí zrušit */
  cislo: number;
}

export interface ZaznamParovani {
  id: string;
  token_sha256: string;
  sparovano: string;
  posledni_kontakt?: string;
  ceka_prikaz?: CekajiciPrikaz;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export class Parovani {
  private mapa = new Map<string, ZaznamParovani>();

  constructor(private readonly soubor: string, private readonly now: () => number) {
    try {
      const text = nactiText(soubor);
      if (text) this.mapa = new Map(Object.entries(JSON.parse(text) as Record<string, ZaznamParovani>));
    } catch {
      console.warn('Soubor data/parovani.json je poškozený. Uložen stranou, medvídky bude potřeba spárovat znovu.');
      try { fs.renameSync(soubor, `${soubor}.vadny`); } catch { /* zůstane na místě a přepíše se */ }
    }
  }

  podleMac(mac: string): Readonly<ZaznamParovani> | undefined {
    return this.mapa.get(mac);
  }

  macPodleId(id: string): string | undefined {
    return [...this.mapa].find(([, z]) => z.id === id)?.[0];
  }

  idcka(): string[] {
    return [...this.mapa.values()].map((z) => z.id);
  }

  overit(mac: string, token: string): boolean {
    const z = this.mapa.get(mac);
    return !!z && stejneTajemstvi(hash(token), z.token_sha256);
  }

  idPodleTokenu(token: string): string | null {
    if (!token) return null;
    const otisk = hash(token);
    let nalezeno: string | null = null;
    for (const z of this.mapa.values()) if (stejneTajemstvi(otisk, z.token_sha256)) nalezeno = z.id;
    return nalezeno;
  }

  /** Nový token pro MAC. Jedno zařízení = jeden medvídek: vrací i MAC adresy, kterým se tím párování zrušilo. */
  sparovat(mac: string, id: string): { token: string; odebrane: string[] } {
    const odebrane = [...this.mapa].filter(([m, z]) => z.id === id && m !== mac).map(([m]) => m);
    for (const m of odebrane) this.mapa.delete(m);
    const token = randomBytes(24).toString('base64url');
    // nepotvrzené smazání paměti zůstává u medvídka i po novém spárování
    const ceka_prikaz = this.mapa.get(mac)?.ceka_prikaz;
    this.mapa.set(mac, { id, token_sha256: hash(token), sparovano: new Date(this.now()).toISOString(), ...(ceka_prikaz ? { ceka_prikaz } : {}) });
    this.ulozit();
    return { token, odebrane };
  }

  odebrat(mac: string): void {
    if (this.mapa.delete(mac)) this.ulozit();
  }

  kontakt(mac: string, cas: string): void {
    const z = this.mapa.get(mac);
    if (!z || z.posledni_kontakt === cas) return;
    z.posledni_kontakt = cas;
    this.ulozit();
  }

  nastavCeka(mac: string, prikaz: CekajiciPrikaz | undefined): void {
    const z = this.mapa.get(mac);
    if (!z) return;
    if (prikaz) z.ceka_prikaz = prikaz;
    else delete z.ceka_prikaz;
    this.ulozit();
  }

  private ulozit(): void {
    zapisAtomicky(this.soubor, `${JSON.stringify(Object.fromEntries(this.mapa), null, 2)}\n`);
  }
}
