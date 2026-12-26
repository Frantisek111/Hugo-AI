/**
 * Spárovaní medvídci: data/parovani.json (gitignore), klíč = MAC. Token se ukládá jen jako SHA-256.
 * `ceka_prikaz` = „vydat" / „vratit", které medvídek ještě nepotvrdil. Pošle se po připojení,
 * jinak by v něm zůstala paměť předchozího dítěte. Údaje o dítěti se sem neukládají.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';
import { DeviceMeta } from '../../shared/schema.js';
import { nactiText, stejneTajemstvi, zapisAtomicky } from '../events/soubory.js';
import { ChybaProvozu } from '../podminky.js';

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

const Soubor = z.record(z.string().regex(/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/), z.object({
  id: DeviceMeta.shape.id,
  token_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  sparovano: z.string().datetime({ offset: true }),
  posledni_kontakt: z.string().datetime({ offset: true }).optional(),
  ceka_prikaz: z.object({ prikaz: z.enum(['vydat', 'vratit']), cislo: z.number().int().safe() }).optional(),
}));

export class Parovani {
  private mapa = new Map<string, ZaznamParovani>();

  constructor(private readonly soubor: string, private readonly now: () => number) {
    try {
      const text = nactiText(soubor);
      if (text || fs.existsSync(soubor)) {
        const udaje = Soubor.parse(JSON.parse(text));
        const zaznamy = Object.values(udaje);
        if (new Set(zaznamy.map((z) => z.id)).size !== zaznamy.length
          || new Set(zaznamy.map((z) => z.token_sha256)).size !== zaznamy.length) throw new Error('Dvojí párování');
        this.mapa = new Map(Object.entries(udaje));
      }
    } catch {
      throw new ChybaProvozu('Párování medvídků nelze načíst. Před spuštěním zkontrolujte data/parovani.json a zálohu.');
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
    const dalsi = new Map(this.mapa);
    for (const m of odebrane) dalsi.delete(m);
    const token = randomBytes(24).toString('base64url');
    // nepotvrzené smazání paměti zůstává u medvídka i po novém spárování
    const ceka_prikaz = this.mapa.get(mac)?.ceka_prikaz;
    dalsi.set(mac, { id, token_sha256: hash(token), sparovano: new Date(this.now()).toISOString(), ...(ceka_prikaz ? { ceka_prikaz } : {}) });
    this.ulozit(dalsi);
    return { token, odebrane };
  }

  odebrat(mac: string): void {
    const dalsi = new Map(this.mapa);
    if (dalsi.delete(mac)) this.ulozit(dalsi);
  }

  kontakt(mac: string, cas: string): void {
    const z = this.mapa.get(mac);
    if (!z || z.posledni_kontakt === cas) return;
    this.ulozit(new Map(this.mapa).set(mac, { ...z, posledni_kontakt: cas }));
  }

  nastavCeka(mac: string, prikaz: CekajiciPrikaz | undefined): void {
    const z = this.mapa.get(mac);
    if (!z) return;
    const puvodni = z.ceka_prikaz;
    if (prikaz) z.ceka_prikaz = prikaz;
    else delete z.ceka_prikaz;
    try { this.ulozit(); } catch (e) {
      // Nepovolíme další vydání, pokud potvrzení nešlo trvale zaznamenat.
      if (!prikaz && puvodni) z.ceka_prikaz = puvodni;
      throw e;
    }
  }

  private ulozit(dalsi = this.mapa): void {
    zapisAtomicky(this.soubor, `${JSON.stringify(Object.fromEntries(dalsi), null, 2)}\n`);
    this.mapa = dalsi;
  }
}
