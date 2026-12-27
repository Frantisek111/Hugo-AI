/** Kontrola sestavených stránek proti dočasnému Centru bez přístupu k oddělení. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';
import { spustit } from './spustit-centrum.mjs';

test('Centrum poskytuje obě stránky i všechny části ověřeného sestavení beze změny', { timeout: 75_000 }, async (t) => {
  const server = await spustit(t);
  assert.equal(server.kod, null, server.log());
  const vydani = JSON.parse(await readFile(new URL('../dist/vydani.json', import.meta.url), 'utf8'));
  assert.equal(vydani.verze, 2);
  const cesty = new Set();
  // Soupis smí odkazovat jen na místní webové soubory. Přesměrování by zde bylo chybou.
  const povolena = /^(?:(?:mobile-v2\/web\/)?index\.html|(?:favicon|hugo-logo(?:-dark)?)\.svg|assets\/[a-zA-Z0-9_-]+\.(?:js|css|woff2?|svg))$/;
  for (const { cesta, bajtu, sha256 } of vydani.soubory) {
    assert.ok(typeof cesta === 'string' && povolena.test(cesta) && !cesty.has(cesta), 'Neplatná cesta v soupisu webu.');
    cesty.add(cesta);
    const url = server.api + '/' + cesta.replace(/index\.html$/, '');
    const r = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'error' });
    assert.equal(r.status, 200, cesta);
    const data = Buffer.from(await r.arrayBuffer());
    assert.equal(data.length, bajtu, cesta);
    assert.equal(createHash('sha256').update(data).digest('hex'), sha256, cesta);
    if (cesta.endsWith('.html')) {
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    }
  }
  for (const vstup of ['index.html', 'mobile-v2/web/index.html']) assert.ok(cesty.has(vstup));
  assert.ok([...cesty].some(cesta => cesta.endsWith('.js')));
  for (const cesta of ['/vydani.json', '/assets/chybejici-cast.js']) {
    const r = await fetch(server.api + cesta, { signal: AbortSignal.timeout(6000), redirect: 'error' });
    assert.equal(r.status, 404, cesta);
    assert.deepEqual(await r.json(), { chyba: 'Cesta neexistuje.' });
  }
});

test('přehled funguje i při zpoždění nebo výpadku další stránky', { timeout: 75_000 }, async (t) => {
  const server = await spustit(t);
  assert.equal(server.kod, null, server.log());
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, locale: 'cs-CZ' });
    page.setDefaultTimeout(10_000);
    const heslo = 'Ukazkove-heslo-99';
    const prvni = await page.request.post(server.api + '/api/ucet/prvni-spravce', {
      data: { jmeno: 'Správa testu', osobni_cislo: 'ukazka', heslo, heslo2: heslo },
    });
    assert.equal(prvni.status(), 200);
    const skripty = new Set();
    page.on('request', (req) => {
      if (req.resourceType() === 'script') skripty.add(new URL(req.url()).pathname);
    });
    const medvidci = page.getByRole('heading', { name: 'Medvídci', level: 1 });
    const vysledky = page.getByRole('heading', { name: 'Výsledky', level: 1 });
    const odkaz = page.getByRole('navigation', { name: 'Hlavní navigace' }).getByRole('link', { name: 'Výsledky' });
    const zamknout = page.getByRole('button', { name: 'Zamknout obrazovku' });
    const potvrzeni = page.getByRole('button', { name: 'Odemknout', exact: true });
    await page.clock.install();
    await page.goto(server.api);
    await expect(medvidci).toBeVisible();
    assert.ok(skripty.size > 0);
    assert.ok(![...skripty].some((x) => /(?:VysledkyScreen|NastaveniScreen|RodiceScreen)-/.test(x)));

    // Po otevření přehledu pozdržíme pouze další skripty, nikoli síťové zprávy.
    const vstupni = new Set(skripty);
    let uvolnit;
    const ceka = new Promise((resolve) => { uvolnit = resolve; });
    let pozdrzeno = 0;
    await page.route('**/assets/*.js', async (route) => {
      pozdrzeno++;
      await ceka;
      await route.fallback();
    });
    try {
      await odkaz.click();
      await expect(page.getByText('Načítám výsledky…', { exact: true })).toBeVisible();
      await expect.poll(() => pozdrzeno).toBeGreaterThan(0);
      await expect(zamknout).toBeEnabled();
      const zpet = page.getByRole('link', { name: 'Zpět k medvídkům' });
      await expect(zpet).toHaveCount(0);
      await page.clock.fastForward(6100);
      await expect(zpet).toBeVisible();
      await zpet.click();
      await expect(medvidci).toBeVisible();
    } finally {
      uvolnit();
      // Než začneme další přechod, necháme doběhnout i zachycené požadavky.
      await page.unrouteAll({ behavior: 'wait' });
    }
    await odkaz.click();
    await expect(vysledky).toBeVisible();
    assert.ok([...skripty].some((s) => !vstupni.has(s)), 'Přehled nesmí načítat výsledky před výběrem stránky.');

    await page.goto(server.api + '/nastaveni#s-firmware-ota');
    const nadpis = page.getByRole('heading', { name: 'Firmware', exact: true });
    await expect(nadpis).toBeInViewport();
    await expect.poll(() => nadpis.evaluate((el) =>
      el.getBoundingClientRect().top >= (document.querySelector('header')?.getBoundingClientRect().bottom ?? 0))).toBe(true);
    await expect(page.getByRole('region', { name: 'Klíče a hesla' }).getByRole('button', { name: /Zadat – Klíč Soniox/ })).toBeVisible();
    const nadpisStranky = (name) => page.getByRole('heading', { name, exact: true });
    for (const [cesta, prvek] of [
      ['/nastaveni/uzivatele', page.getByRole('searchbox', { name: 'Hledat uživatele' })],
      ['/nastaveni/zaznam', page.getByLabel('Od data', { exact: true })],
      ['/nastaveni/integrace', nadpisStranky('Nemocniční systém')],
      ['/nastaveni/uceni', nadpisStranky('Co se Hugo naučil')],
      ['/nastaveni/hlas', nadpisStranky('Hlas Huga')],
      ['/dnes', nadpisStranky('Dnes')],
      ['/rodice', nadpisStranky('Zápůjčky domů')],
      ['/historie', nadpisStranky('Historie změn')],
    ]) {
      await page.goto(server.api + cesta);
      await expect(prvek).toBeVisible({ timeout: 8000 });
      await expect(zamknout).toBeEnabled();
    }
    await page.goto(server.api);
    await expect(medvidci).toBeVisible();

    // Simulace výpadku sítě při načítání odložené části. Rám aplikace musí jít dál zamknout.
    await page.route('**/assets/*.js', (route) => route.abort('failed'));
    await odkaz.click();
    await expect(page.getByRole('heading', { name: 'Tuto obrazovku se nepodařilo zobrazit' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Otevřít Centrum znovu' })).toHaveAttribute('href', '/');
    await expect(page.locator('body')).not.toContainText(/Failed to fetch|Unexpected Application Error|TypeError/);
    await zamknout.click();
    await expect(potvrzeni).toBeVisible();
    await expect(page.getByRole('link', { name: 'Otevřít Centrum znovu' })).toHaveCount(0);
  } finally { await browser.close(); }
});
