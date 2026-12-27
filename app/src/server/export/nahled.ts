import { createHash, randomUUID } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { PLATNOST_EXPORTU_MS } from '../../shared/api.js';
import { StorageError } from '../storage/index.js';
import { naPocitaciCentra, prihlasenyZPozadavku } from '../ucty/pristup.js';

const LIMIT = 256;

export function neplatnyNahled() {
  return new StorageError(409, 'Náhled už neplatí. Načtěte ho znovu a zkontrolujte nastavení.');
}

export function otisk(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function pristup(request: FastifyRequest, id: string): string {
  const p = prihlasenyZPozadavku(request);
  if (!p || p.relace.zamceno || p.uzivatel.musi_zmenit_heslo || p.uzivatel.role !== 'spravce'
    || !naPocitaciCentra(request) || request.uzivatel?.id !== p.uzivatel.id || request.relaceId !== p.relace.id) {
    throw neplatnyNahled();
  }
  return otisk(JSON.stringify([id, p.uzivatel.id, request.relaceId, p.relace.revizePohledu]));
}

/** Pouze otisky v paměti tohoto serveru. Stažení i zápis spotřebují stejný výběr. */
export class NahledyExportu {
  private readonly zaznamy = new Map<string, { do: number; pristup: string; vstupy: string }>();

  vydat(request: FastifyRequest, id: string, vstupy: string): string {
    const kdo = pristup(request, id);
    const ted = Date.now();
    for (const [klic, zaznam] of this.zaznamy) {
      if (zaznam.do > ted && this.zaznamy.size < LIMIT) break;
      this.zaznamy.delete(klic);
    }
    const revize = randomUUID();
    this.zaznamy.set(revize, { do: ted + PLATNOST_EXPORTU_MS, pristup: kdo, vstupy });
    return revize;
  }

  overit<T extends { vstupy: string }>(request: FastifyRequest, id: string, revize: unknown, nacist: () => T): T {
    if (typeof revize !== 'string') throw neplatnyNahled();
    const zaznam = this.zaznamy.get(revize);
    this.zaznamy.delete(revize);
    if (!zaznam || zaznam.do <= Date.now() || zaznam.pristup !== pristup(request, id)) throw neplatnyNahled();
    // Ani změna nebo odstranění souboru či zařízení nesmí odhalit nový stav.
    let aktualni: T;
    try { aktualni = nacist(); } catch { throw neplatnyNahled(); }
    if (aktualni.vstupy !== zaznam.vstupy || zaznam.do <= Date.now()
      || zaznam.pristup !== pristup(request, id)) throw neplatnyNahled();
    return aktualni;
  }
}
