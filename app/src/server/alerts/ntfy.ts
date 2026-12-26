/**
 * Push na telefon přes ntfy při eskalaci. Text obsahuje JEN název medvídka, místo a úroveň,
 * nikdy slova ani jméno dítěte. Téma je tajemství: nevypisuje se ani v chybách.
 */
import type { Upozorneni } from '../../shared/udalosti.js';
import type { Jadro } from '../events/jadro.js';
import { produkce } from '../podminky.js';

const MAX_POKUSU = 60; // při kontrole po 5 s zhruba 5 minut

export const textPush = (u: Pick<Upozorneni, 'nazev_zarizeni' | 'umisteni'>) =>
  `${[u.nazev_zarizeni, u.umisteni].filter(Boolean).join(', ')}: naléhavé upozornění`;

export class FrontaNtfy {
  /** id upozornění -> počet neúspěšných pokusů */
  private ceka = new Map<string, number>();
  private posila = new Set<string>();

  constructor(
    private readonly jadro: Jadro,
    private readonly ziskej: (id: string) => Upozorneni | undefined,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  pridat(id: string): void {
    this.ceka.set(id, 0);
  }

  async zpracovat(): Promise<void> {
    await Promise.all([...this.ceka.keys()].filter((id) => !this.posila.has(id)).map((id) => this.odeslat(id)));
  }

  private async odeslat(id: string): Promise<void> {
    const u = this.ziskej(id);
    const { ntfy_zapnuto, ntfy_server } = this.jadro.getSettings().upozorneni;
    const tema = this.jadro.getSecret('NTFY_TOPIC').trim();
    if (!u || u.stav !== 'nove' || !ntfy_zapnuto || !tema) {
      this.ceka.delete(id);
      return;
    }
    this.posila.add(id);
    let chyba = '';
    try {
      const cil = new URL(ntfy_server);
      if ((produkce() && cil.protocol !== 'https:') || cil.username || cil.password || cil.search || cil.hash) {
        throw new Error('Neplatná adresa oznámení.');
      }
      const odpoved = await this.fetchImpl(`${ntfy_server.replace(/\/+$/, '')}/${encodeURIComponent(tema)}`, {
        method: 'POST',
        redirect: 'error',
        headers: { Priority: '5', 'Content-Type': 'text/plain; charset=utf-8' },
        body: produkce() ? 'Naléhavé upozornění v Centru. Otevřete aplikaci Hugo.' : textPush(u),
        signal: AbortSignal.timeout(5000),
      });
      if (!odpoved.ok) chyba = `HTTP ${odpoved.status}`;
    } catch {
      chyba = 'chyba sítě'; // text chyby by mohl obsahovat adresu s tématem
    } finally {
      this.posila.delete(id);
    }
    if (!chyba) {
      this.ceka.delete(id);
      return;
    }
    const pokusu = (this.ceka.get(id) ?? 0) + 1;
    if (pokusu === 1 || pokusu >= MAX_POKUSU) console.warn(`Push na telefon se nepodařilo odeslat (${chyba}), pokus ${pokusu}.`);
    if (pokusu >= MAX_POKUSU) this.ceka.delete(id);
    else this.ceka.set(id, pokusu);
  }
}
