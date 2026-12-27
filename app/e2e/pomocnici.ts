/**
 * Příprava E2E přes API (izolované prostředí z e2e/prostredi.mjs): první správce, sestra s jedním oddělením,
 * spárování simulovaného medvídka. Uživatelské kroky (Vydat → kroky → Vrátit) dělá test přes UI.
 */
import { expect, request, type APIRequestContext, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import type { Navsteva } from '../src/shared/vysetreni';
import { PORTY } from './porty.mjs';

export const WEB = `http://127.0.0.1:${PORTY.web}`;
export const API = `http://127.0.0.1:${PORTY.api}`;
export const rodic = `http://127.0.0.1:${PORTY.brana}/api/rodic`;
export const ODDELENI = 'Dětská ambulance – odběry';
export const SPRAVCE = { jmeno: 'Jana Správcová', osobni_cislo: 'adm1', heslo: 'Spravce-heslo-1' };
export const SESTRA = { jmeno: 'Eva Novotná', osobni_cislo: 's100', heslo: 'Sestra-heslo-1' };
export const MEDVIDEK = { mac: '02:48:55:47:4F:01', nazev: 'Medvídek Bruno', umisteni: 'odběrová místnost 1' };

async function ok(r: Awaited<ReturnType<APIRequestContext['post']>>, co: string) {
  expect(r.status(), `${co}: ${await r.text()}`).toBeLessThan(300);
  return r.json().catch(() => ({}));
}

/** idempotentní: druhé spuštění ve stejném prostředí nic nerozbije */
export async function pripravit(): Promise<{ medvidek: string }> {
  const a = await request.newContext({ baseURL: API });
  // Playwright čeká jen na web, API může startovat o chvilku déle
  await expect.poll(async () => (await a.get('/api/ucet/stav').catch(() => null))?.status() ?? 0, { timeout: 60_000, intervals: [500] }).toBeGreaterThan(0);
  const prvni = await a.post('/api/ucet/prvni-spravce', { data: { ...SPRAVCE, heslo2: SPRAVCE.heslo } });
  if (prvni.status() >= 300) await ok(await a.post('/api/ucet/prihlasit', { data: { osobni_cislo: SPRAVCE.osobni_cislo, heslo: SPRAVCE.heslo } }), 'přihlášení správce');

  // sestra s jedním oddělením (dočasné heslo → změna)
  const nova = await a.post('/api/uzivatele', { data: { jmeno: SESTRA.jmeno, osobni_cislo: SESTRA.osobni_cislo, role: 'sestra', oddeleni: [ODDELENI] } });
  if (nova.status() < 300) {
    const { docasne_heslo } = (await nova.json()) as { docasne_heslo: string };
    const s = await request.newContext({ baseURL: API });
    await ok(await s.post('/api/ucet/prihlasit', { data: { osobni_cislo: SESTRA.osobni_cislo, heslo: docasne_heslo } }), 'první přihlášení sestry');
    await ok(await s.post('/api/ucet/zmenit-heslo', { data: { stare: docasne_heslo, nove: SESTRA.heslo } }), 'změna hesla sestry');
    await s.dispose();
  }

  // simulovaný medvídek čeká na spárování (nebo už je spárovaný z minula)
  let id = '';
  await expect.poll(async () => {
    const stav = (await (await a.get('/api/stav')).json()) as {
      cekajiciNaParovani?: { mac: string; od: string }[]; zarizeni?: { id: string; mac?: string }[]; spojeni?: Record<string, { pripojeno?: boolean }>;
    };
    const sparovany = stav.zarizeni?.find((z) => z.mac === MEDVIDEK.mac);
    if (sparovany) { id = sparovany.id; return Boolean(stav.spojeni?.[id]?.pripojeno); }
    const zadost = stav.cekajiciNaParovani?.find((c) => c.mac === MEDVIDEK.mac);
    if (zadost) {
      const r = await ok(await a.post('/api/parovani', { data: { mac: MEDVIDEK.mac, ceka_od: zadost.od, puvodni_mac: '', nazev: MEDVIDEK.nazev, oddeleni: ODDELENI, umisteni: MEDVIDEK.umisteni } }), 'párování');
      id = String((r as { id?: string }).id ?? '');
    }
    return false;
  }, { timeout: 60_000, intervals: [1000] }).toBe(true);
  await a.dispose();
  return { medvidek: id };
}

export async function prihlasitUI(page: Page, kdo: { osobni_cislo: string; heslo: string }) {
  await page.goto('/');
  await page.getByLabel(/osobní číslo/i).fill(kdo.osobni_cislo);
  await page.getByLabel('Heslo', { exact: true }).fill(kdo.heslo);
  await page.getByRole('button', { name: /přihlásit/i }).click();
}

/** Pouze pro úklid návštěvy vytvořené touto zkouškou. Nezavírat jinou ani vydanou návštěvu. */
export async function ukliditCekajici(page: Page, id: string) {
  const seznam = await (await page.request.get('/api/navstevy?stav=ceka')).json() as Navsteva[];
  const ceka = seznam.find((n) => n.id === id);
  if (!ceka) return;
  const r = await page.request.post('/api/navstevy/' + id + '/uzavrit', { data: { revize: ceka.rodic?.revize ?? null } });
  expect(r.status()).toBe(200);
}

/** Ověření účtu zůstává skutečné. Doručení dalších snímků řídí zkouška v této kartě. */
export async function riditSnimky(page: Page, snimek?: Snapshot) {
  const prvni: Snapshot = snimek ?? await (await page.request.get('/api/stav')).json();
  await page.addInitScript((prvni) => {
    window.EventSource = class extends EventTarget {
      static CLOSED = 2;
      readyState = 1;
      onerror?: () => void;
      constructor() {
        super();
        window.addEventListener('zkusebni-snimek', (e) => this.poslat((e as CustomEvent).detail));
        window.addEventListener('zkusebni-vypadek', () => this.onerror?.());
        setTimeout(() => this.poslat(prvni), 10);
      }
      poslat(stav: Snapshot) {
        if (this.readyState === 1) this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(stav) }));
      }
      close() { this.readyState = 2; }
    } as unknown as typeof EventSource;
  }, prvni);
}

export async function dorucitSnimek(page: Page, snimek: Snapshot) {
  await page.evaluate((detail) => window.dispatchEvent(new CustomEvent('zkusebni-snimek', { detail })), snimek);
}
