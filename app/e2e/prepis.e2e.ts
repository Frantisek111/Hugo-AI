import { expect, test, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import { SESTRA, pripravit, prihlasitUI } from './pomocnici';

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

test('přepis, poslední dvě věty, plátno i telefon při předání dvěma Emám', async ({ page, context }, info) => {
  const { medvidek: id } = await pripravit();
  const url = '/api/zarizeni/' + id;
  const vydat = async () => {
    const r = await page.request.post(url + '/vydat', { data: { jmeno: 'Ema', vek: '7', vysetreni: 'odber', zacit: false } });
    expect(r.status(), await r.text()).toBe(200);
    const stav: Snapshot = await (await page.request.get('/api/stav')).json();
    return stav.navstevy![id].id;
  };
  const vratit = (navsteva: string) => page.request.post(url + '/vratit', { data: { navsteva } });

  // Skutečné spojení posílá návštěvy. Jen oznámení o další větě vyvoláme sami.
  await context.addInitScript((zarizeni) => {
    window.EventSource = class extends EventSource {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        window.addEventListener('nova-veta', () => this.dispatchEvent(
          new MessageEvent('rozhovor', { data: JSON.stringify({ zarizeni }) }),
        ));
      }
    };
  }, id);
  const obnovit = (p: Page) => p.evaluate(() => { window.dispatchEvent(new Event('nova-veta')); });
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const platno = await context.newPage();
  const telefon = await context.newPage();
  await telefon.setViewportSize({ width: 360, height: 760 });
  const mobil = '/mobile-v2/web/#/medvidek/' + id + '/prepis';
  const pozadavky: (string | null)[] = [];
  let aktualni = '';
  let veta = 'Mám modrou mašinku.';
  let cas = '2026-07-14T22:04:09.000Z';
  let vypadek = false;
  let bezPristupu = false;
  let pozdrzet = false;
  let ceka = false;
  let vyrizeno = false;
  let pustit!: () => void;
  const cekani = new Promise<void>((resolve) => { pustit = resolve; });
  await context.route('**' + url + '/rozhovory*', async (route) => {
    const dotaz = new URL(route.request().url()).searchParams;
    const navsteva = dotaz.get('navsteva');
    pozadavky.push(navsteva);
    if (!navsteva) return route.fulfill({ json: [] });
    if (vypadek) return route.fulfill({ status: 503, json: { chyba: 'Čtení se nezdařilo.' } });
    if (bezPristupu && route.request().frame().page() === telefon) {
      return route.fulfill({ status: 403, json: { chyba: 'Nemáte přístup.' } });
    }
    if (dotaz.has('jen_dulezite')) return route.fulfill({ json: [] });
    const json = [{ typ: 'replika', id: '1-1', zarizeni: id, kdo: 'dite', text: veta, cas, prijato: cas }];
    if (pozdrzet && route.request().frame().page() === platno) {
      ceka = true;
      await cekani;
      await route.fulfill({ json });
      vyrizeno = true;
      return;
    }
    await route.fulfill({ json });
  });

  try {
    const prvni = await vydat();
    aktualni = prvni;
    const karta = page.getByRole('button', { name: /Celý přepis rozhovoru/ });
    await expect(karta).toContainText(veta);
    await karta.click();
    const prepis = page.getByRole('list', { name: 'Přepis rozhovorů' });
    await expect(prepis).toContainText(veta);
    const filtr = page.getByRole('switch', { name: 'Jen důležité' });
    await filtr.click();
    await expect(page.getByText('Žádné důležité repliky.')).toBeVisible();
    await filtr.click();
    await expect(prepis).toContainText(veta);
    await platno.goto('/prezentace?medvidek=' + id);
    await telefon.goto(mobil);
    const zive = platno.getByRole('log', { name: 'Živý přepis rozhovoru' });
    const bubliny = telefon.getByRole('list', { name: 'Přepis rozhovoru' });
    await expect(zive).toContainText(veta);
    await expect(bubliny).toContainText(veta);
    // Datum v New Yorku je ještě 14. července. Obě stanice mají ukazovat čas oddělení.
    const overCas = async (hodiny: string, datum: RegExp) => {
      for (const seznam of [prepis, bubliny]) {
        const udaj = seznam.locator('time');
        await expect(udaj).toHaveAttribute('datetime', cas);
        await expect(udaj).toHaveText(hodiny);
        await expect(udaj).toBeVisible();
      }
      await expect(prepis.locator('time')).toHaveAttribute('title', datum);
    };
    await overCas('00:04:09', /15\.\s*7\.\s*2026/);
    expect(new Set(pozadavky)).toEqual(new Set([prvni]));

    veta = 'Má červená kolečka.';
    for (const p of [page, platno, telefon]) await obnovit(p);
    for (const seznam of [prepis, zive, bubliny]) await expect(seznam).toContainText(veta);
    // Ověříme abort i ochranu před odpovědí prostředníka, který přerušení neuposlechne.
    await platno.evaluate(() => {
      const puvodni = window.fetch;
      window.fetch = (input, init) => {
        if (!String(input).includes('/rozhovory?')) return puvodni(input, init);
        window.fetch = puvodni;
        init?.signal?.addEventListener('abort', () => { document.body.dataset.zruseno = 'ano'; });
        return puvodni(input, { ...init, signal: undefined });
      };
    });
    pozdrzet = true;
    await obnovit(platno);
    await expect.poll(() => ceka).toBe(true);
    vypadek = true;
    expect((await vratit(prvni)).ok()).toBe(true);
    await expect.poll(() => pozadavky.includes('')).toBe(true);
    await expect(platno.locator('body')).toHaveAttribute('data-zruseno', 'ano');
    await expect(telefon.getByText('Přepis už není dostupný.')).toBeVisible();
    const druha = await vydat();
    aktualni = druha;
    expect(druha).not.toBe(prvni);
    await expect(page.getByText('Čtení se nezdařilo.')).toBeVisible();
    await expect(platno.getByText('Čtení se nezdařilo.')).toBeVisible();
    const bezStarychVet = async () => {
      for (const p of [page, platno, telefon]) await expect(p.getByText(/mašinku|kolečka/)).toHaveCount(0);
    };
    await bezStarychVet();

    pozdrzet = false;
    vypadek = false;
    veta = 'V lese jsme viděli lišku.';
    cas = '2027-01-14T23:38:24.000Z';
    await page.getByRole('button', { name: 'Zkusit znovu' }).click();
    await obnovit(page);
    await obnovit(platno);
    await telefon.reload();
    for (const seznam of [prepis, zive, bubliny]) await expect(seznam).toContainText(veta);
    pustit();
    await expect.poll(() => vyrizeno).toBe(true);
    await bezStarychVet();
    await expect(zive).toContainText(veta);
    await overCas('00:38:24', /15\.\s*1\.\s*2027/);
    expect(new Set(pozadavky)).toEqual(new Set([prvni, '', druha]));
    await telefon.screenshot({ path: info.outputPath('prepis-telefon.png') });
    await page.screenshot({ path: info.outputPath('prepis.png') });
    bezPristupu = true;
    await obnovit(telefon);
    await expect(telefon.getByText('Nemáte přístup.')).toBeVisible();
    await expect(telefon.getByText(veta)).toHaveCount(0);
    bezPristupu = false;
    await telefon.getByRole('button', { name: 'Znovu', exact: true }).click();
    await expect(bubliny).toContainText(veta);
    await platno.close();
    await telefon.close();

    await page.keyboard.press('Escape');
    await expect(karta).toContainText(veta);
    await page.getByRole('button', { name: SESTRA.jmeno }).click();
    await page.getByRole('menuitem', { name: 'Zamknout obrazovku' }).click();
    const zamek = page.getByRole('dialog', { name: 'Obrazovka je zamčená' });
    await expect(zamek).toBeVisible();
    await expect(page.getByText(/mašinku|kolečka|lišku/)).toHaveCount(0);
    veta = 'Liška měla huňatý ocas.';
    await zamek.getByLabel('Heslo', { exact: true }).fill(SESTRA.heslo);
    await zamek.getByRole('button', { name: 'Odemknout', exact: true }).click();
    await expect(karta).toContainText(veta);
    await expect(page.getByText(/mašinku|kolečka|viděli lišku/)).toHaveCount(0);
  } finally {
    pustit();
    if (aktualni) await vratit(aktualni);
  }
});
