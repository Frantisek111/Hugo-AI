/**
 * FÁZE 7: vektorová paměť HUGO v IRIS (IRIS Vector Search). Embeddingy počítá server sám vícejazyčným modelem
 * paraphrase-multilingual-MiniLM-L12-v2 (384 rozměrů, čeština i ukrajinština); model se stáhne jednou do data/modely.
 */
import path from 'node:path';
import { DATA_DIR } from '../paths.js';
import { produkce } from '../podminky.js';
import type { IrisSql } from './sidecar.js';

export const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
export const DIMENZE = 384;

export type DruhPameti = 'souhrn' | 'co_pomohlo' | 'poznamka_personalu' | 'hodnoceni';

export interface ZaznamPameti {
  patient: string;
  encounter?: string;
  vysetreni: string;
  druh: DruhPameti;
  text: string;
  vytvoreno?: string;
}

export interface Nalez { text: string; patient: string; druh: string; vysetreni: string; skore: number }

type Extrakce = (text: string, volby: { pooling: 'mean'; normalize: boolean }) => Promise<{ data: Float32Array }>;

let extraktor: Promise<Extrakce> | null = null;

/** vektor 384 čísel (normalizovaný, kosinová podobnost = skalární součin) */
export async function embedding(text: string): Promise<number[]> {
  extraktor ??= (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = path.join(DATA_DIR, 'modely');
    if (produkce()) {
      env.allowRemoteModels = false;
      env.localModelPath = env.cacheDir;
    }
    return (await pipeline('feature-extraction', MODEL, { dtype: 'q8' })) as unknown as Extrakce;
  })();
  extraktor.catch(() => { extraktor = null; });
  const v = await (await extraktor)(text.slice(0, 2000), { pooling: 'mean', normalize: true });
  return Array.from(v.data);
}

const vektorSql = (v: number[]) => v.map((x) => x.toFixed(6)).join(',');

export class VektorovaPamet {
  private pripravena = false;

  constructor(private readonly sql: IrisSql, private readonly emb: (t: string) => Promise<number[]> = embedding) {}

  /** založí schéma a tabulku, když ještě nejsou (opakovatelně) */
  async pripravit(): Promise<void> {
    if (this.pripravena) return;
    try {
      await this.sql.sql(`CREATE TABLE HUGO.Pamet (
        ID INT IDENTITY PRIMARY KEY,
        PatientRef VARCHAR(100),
        EncounterRef VARCHAR(100),
        Vysetreni VARCHAR(50),
        Druh VARCHAR(30),
        Text VARCHAR(4000),
        Vytvoreno TIMESTAMP,
        Embedding VECTOR(DOUBLE, ${DIMENZE})
      )`);
    } catch (e) {
      // SQLCODE -201: tabulka už existuje
      if (!/-201|already exists|existuje/i.test((e as Error).message)) throw e;
    }
    this.pripravena = true;
  }

  async vlozit(z: ZaznamPameti): Promise<void> {
    await this.pripravit();
    const v = await this.emb(z.text);
    await this.sql.sql(
      'INSERT INTO HUGO.Pamet (PatientRef, EncounterRef, Vysetreni, Druh, Text, Vytvoreno, Embedding) VALUES (?, ?, ?, ?, ?, ?, TO_VECTOR(?, DOUBLE))',
      [z.patient, z.encounter ?? '', z.vysetreni, z.druh, z.text.slice(0, 4000), (z.vytvoreno ?? new Date().toISOString()).replace('T', ' ').slice(0, 19), vektorSql(v)],
    );
  }

  /** podobné záznamy: jen tohoto dítěte (patient), nebo jen ostatních dětí (jinyNez); volitelně jen jeden druh */
  async hledat(dotaz: string, volby: { patient?: string; jinyNez?: string; druh?: DruhPameti; top?: number } = {}): Promise<Nalez[]> {
    await this.pripravit();
    const v = vektorSql(await this.emb(dotaz));
    const podminky: string[] = [];
    const params: unknown[] = [v];
    if (volby.patient) { podminky.push('PatientRef = ?'); params.push(volby.patient); }
    if (volby.jinyNez) { podminky.push('PatientRef <> ?'); params.push(volby.jinyNez); }
    if (volby.druh) { podminky.push('Druh = ?'); params.push(volby.druh); }
    const top = Math.max(1, Math.min(10, volby.top ?? 5));
    const r = await this.sql.sql(
      `SELECT TOP ${top} Text, PatientRef, Druh, Vysetreni, VECTOR_COSINE(Embedding, TO_VECTOR(?, DOUBLE)) AS Skore FROM HUGO.Pamet`
      + `${podminky.length ? ` WHERE ${podminky.join(' AND ')}` : ''} ORDER BY Skore DESC`,
      params,
    );
    return r.radky.map(([text, patient, druh, vysetreni, skore]) => ({
      text: String(text ?? ''), patient: String(patient ?? ''), druh: String(druh ?? ''), vysetreni: String(vysetreni ?? ''), skore: Number(skore) || 0,
    }));
  }

  async pocet(): Promise<number> {
    await this.pripravit();
    const r = await this.sql.sql('SELECT COUNT(*) FROM HUGO.Pamet');
    return Number(r.radky[0]?.[0]) || 0;
  }
}

/** z předávacího souhrnu vytáhne věty o tom, co pomohlo (pro hledání podobných dětí, bez jména dítěte) */
export function coPomohlo(souhrn: string): string[] {
  return souhrn.split(/\n+/)
    .map((r) => r.replace(/^\s*\d+\.\s*/, '').trim())
    .filter((r) => /pomohl|pomáhá|zabral|uklidnil|helped/i.test(r))
    .map((r) => r.replace(/^[^:]*(co pomohlo|pomohlo)\s*:\s*/i, '').replace(/^Strach a co pomohlo:\s*/i, ''))
    .filter((r) => r.length > 3)
    .slice(0, 3);
}
