/** FÁZE 7: tenký klient FHIR R4 (IRIS for Health). Basic auth, časový limit, chyby jako FhirChyba se stavem HTTP. */
import type { IrisConfig } from './config.js';

export type Zdroj = { resourceType: string; id?: string; [k: string]: unknown };
export interface Bundle { resourceType: 'Bundle'; entry?: { resource?: Zdroj; response?: { location?: string; status?: string } }[]; total?: number }

export class FhirChyba extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const LIMIT_MS = 10_000;

export class FhirKlient {
  constructor(private readonly cfg: () => IrisConfig, private readonly fetchFn: typeof fetch = fetch) {}

  private async pozadavek<T>(metoda: string, cesta: string, telo?: unknown): Promise<T> {
    const c = this.cfg();
    const hlavicky: Record<string, string> = {
      Accept: 'application/fhir+json',
      Authorization: `Basic ${Buffer.from(`${c.user}:${c.pass}`).toString('base64')}`,
    };
    if (telo !== undefined) hlavicky['Content-Type'] = 'application/fhir+json';
    let odpoved: Response;
    try {
      odpoved = await this.fetchFn(`${c.fhirUrl}/${cesta.replace(/^\//, '')}`, {
        method: metoda, headers: hlavicky, body: telo === undefined ? undefined : JSON.stringify(telo),
        signal: AbortSignal.timeout(LIMIT_MS),
      });
    } catch (e) {
      const nazev = (e as Error)?.name;
      throw new FhirChyba(nazev === 'TimeoutError' ? 'FHIR server neodpověděl včas.' : 'FHIR server není dostupný.', 0);
    }
    const text = await odpoved.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* není JSON */ }
    if (!odpoved.ok) {
      // OperationOutcome: první diagnostika, zkrácená (bez dat o dítěti v logu, jen ve frontě)
      const diag = (data as { issue?: { diagnostics?: string; details?: { text?: string } }[] } | null)?.issue?.[0];
      const zprava = (diag?.diagnostics ?? diag?.details?.text ?? `HTTP ${odpoved.status}`).slice(0, 200);
      throw new FhirChyba(zprava, odpoved.status);
    }
    const location = odpoved.headers.get('location') ?? odpoved.headers.get('content-location') ?? '';
    if (data && typeof data === 'object' && !(data as Zdroj).id && location) {
      const id = /\/([^/]+)\/_history\//.exec(location)?.[1] ?? location.split('/').filter(Boolean).at(-1);
      if (id) (data as Zdroj).id = id;
    }
    return (data ?? { id: /\/([^/]+)\/_history\//.exec(location)?.[1] }) as T;
  }

  metadata(): Promise<Zdroj> {
    return this.pozadavek('GET', 'metadata');
  }

  cist(typ: string, id: string): Promise<Zdroj> {
    return this.pozadavek('GET', `${typ}/${encodeURIComponent(id)}`);
  }

  vytvorit(zdroj: Zdroj): Promise<Zdroj> {
    const { id: _id, ...bezId } = zdroj;
    return this.pozadavek('POST', zdroj.resourceType, bezId);
  }

  aktualizovat(zdroj: Zdroj & { id: string }): Promise<Zdroj> {
    return this.pozadavek('PUT', `${zdroj.resourceType}/${encodeURIComponent(zdroj.id)}`, zdroj);
  }

  async hledat(typ: string, parametry: Record<string, string>): Promise<Zdroj[]> {
    const q = new URLSearchParams(parametry).toString();
    const b = await this.pozadavek<Bundle>('GET', `${typ}?${q}`);
    return (b?.entry ?? []).map((e) => e.resource).filter((r): r is Zdroj => Boolean(r));
  }

  transakce(bundle: Bundle & { type: 'transaction' | 'batch' }): Promise<Bundle> {
    return this.pozadavek('POST', '', bundle);
  }
}

/** „Patient/123/_history/1“ → „123“ */
export const idZLokace = (lokace: string | undefined): string | undefined =>
  lokace ? (/^[A-Za-z]+\/([^/]+)/.exec(lokace)?.[1]) : undefined;
