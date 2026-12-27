import { expect, test, type Locator, type Page } from '@playwright/test';

async function overitDlouheHeslo(page: Page, pole: Locator) {
  const zprava = 'Heslo je příliš dlouhé. Limit je 72 bajtů. Písmeno „ř“ zabere dva.';
  await expect(page.getByRole('alert').filter({ hasText: zprava })).toHaveText(zprava);
  await expect(pole).toHaveAttribute('aria-invalid', 'true');
  await expect(pole).toHaveAttribute('type', 'password');
  await expect(pole).toBeFocused();
  await expect(pole).toBeInViewport();
}

// Odpovědi na této stránce nahrazujeme, aby starší čísla nevyžadovala změnu účtů Centra.
const ucet = {
  id: 'puvodni', osobni_cislo: 'S100', jmeno: 'Eva Testová', role: 'sestra', oddeleni: ['Odběry'],
  aktivni: true, ma_pin: false, musi_zmenit_heslo: true, vytvoreno: '2025-01-01', posledni_prihlaseni: null,
};

for (const [zarizeni, url, prepnout] of [
  ['počítač', '/', 'Přepnout uživatele'],
  ['telefon', '/mobile-v2/web/', 'Jiný uživatel'],
] as const) {
  for (const zamceno of [false, true]) {
    test(`${zarizeni} přijme starší číslo při ${zamceno ? 'přepnutí uživatele' : 'přihlášení'} bez zkrácení`, async ({ page }, info) => {
      if (zarizeni === 'telefon') await page.setViewportSize({ width: 320, height: 680 });
      await page.addInitScript(() => {
        localStorage.setItem('hugo-osobni-cislo', 'Predchozi');
        localStorage.setItem('jina-volba', 'zachovat');
      });
      const cislo = zamceno ? 'Archiv/'.padEnd(60, 'X') : 'A';
      const presne72 = ` ${'ř'.repeat(35)} `;
      const zapisy: string[] = [];
      await page.route('**/api/**', (route) => {
        const req = route.request();
        const cesta = new URL(req.url()).pathname;
        if (req.method() !== 'GET') zapisy.push(cesta);
        if (cesta === '/api/ucet/stav') return route.fulfill({ json: {
          prvniSpusteni: false, zamceno, uzivatel: zamceno ? ucet : null,
          revize_pohledu: zamceno ? '00000000-0000-4000-8000-000000000001' : undefined,
        } });
        if (cesta === '/api/ucet/prihlasit' && req.postDataJSON().osobni_cislo === cislo && req.postDataJSON().heslo === presne72) {
          return route.fulfill({ json: {
            prvniSpusteni: false, zamceno: false, revize_pohledu: '00000000-0000-4000-8000-000000000002',
            uzivatel: { ...ucet, id: 'obnoveny', osobni_cislo: cislo },
          } });
        }
        return route.fulfill({ status: 400, json: { chyba: 'Neplatný požadavek.' } });
      });

      await page.goto(url);
      if (zamceno) await page.getByRole('button', { name: prepnout, exact: true }).click();
      const pole = page.getByLabel('Osobní číslo', { exact: true });
      await expect(pole).toBeFocused();
      await expect(pole).toHaveValue('');
      const heslo = page.getByLabel('Heslo', { exact: true });
      const ukazat = page.getByRole('button', { name: /^(Zobrazit – Heslo|Ukázat heslo)$/ });
      await heslo.fill('zkusebni-heslo');
      await ukazat.click();
      await expect(heslo).toHaveAttribute('type', 'text');
      await pole.fill('   ');
      await pole.press('Enter');
      await expect(page.getByRole('alert')).toHaveText('Zadejte osobní číslo.');
      await expect(heslo).toHaveAttribute('type', 'password');
      await expect(heslo).toHaveValue('zkusebni-heslo');
      await pole.fill('Archiv/'.padEnd(61, 'X'));
      await pole.press('Enter');
      await expect(pole).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByRole('alert')).toHaveText('Osobní číslo může mít nejvýše 60 znaků.');
      if (zamceno) await expect(page.getByRole('dialog')).toBeVisible();
      expect(zapisy).toEqual([]);
      await page.screenshot({ path: info.outputPath('osobni-cislo.png'), fullPage: true });

      await pole.fill(`  ${cislo}  `);
      await heslo.fill('ř'.repeat(37));
      await heslo.press('Enter');
      await overitDlouheHeslo(page, heslo);
      // Stejná chyba se může opakovat i po ručním odkrytí. Pole se musí opět skrýt.
      await ukazat.click();
      await expect(heslo).toHaveAttribute('type', 'text');
      await page.getByRole('button', { name: 'Přihlásit', exact: true }).click();
      await overitDlouheHeslo(page, heslo);
      await expect(heslo).toHaveValue('ř'.repeat(37));
      expect(zapisy).toEqual([]);
      if (zamceno) await expect(page.getByRole('dialog')).toBeVisible();
      await heslo.fill(presne72);
      await page.getByRole('button', { name: 'Přihlásit', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Nastavte si vlastní heslo' })).toBeVisible();
      const nove = page.getByLabel('Nové heslo', { exact: true });
      await page.getByLabel('Dočasné heslo', { exact: true }).fill('docasne-heslo');
      await nove.fill('x'.repeat(201));
      const potvrzeni = page.getByLabel('Nové heslo znovu', { exact: true });
      await potvrzeni.fill('x'.repeat(201));
      await page.getByRole('button', { name: /^(Zobrazit|Ukázat) – Nové heslo znovu$/ }).click();
      await expect(potvrzeni).toHaveAttribute('type', 'text');
      await page.getByRole('button', { name: /^Uložit heslo/ }).click();
      await overitDlouheHeslo(page, nove);
      await expect(potvrzeni).toHaveAttribute('type', 'password');
      await expect(potvrzeni).toHaveValue('x'.repeat(201));
      expect(zapisy).toEqual(['/api/ucet/prihlasit']);
      expect(await page.evaluate(() => [localStorage.getItem('hugo-osobni-cislo'), localStorage.getItem('jina-volba')])).toEqual([null, 'zachovat']);
    });

    test(`${zarizeni} zůstane po přerušeném ${zamceno ? 'odemknutí' : 'přihlášení'} chráněný i po obnovení`, async ({ page }, info) => {
      if (zarizeni === 'telefon') await page.setViewportSize({ width: 320, height: 680 });
      await page.clock.install();
      let overeno = false;
      let uzamceno = zamceno;
      let pokusy = 0;
      let uvolnit!: () => void;
      const zpozdeni = new Promise<void>((hotovo) => { uvolnit = hotovo; });
      const ocekavanaCesta = zamceno ? '/api/ucet/odemknout' : '/api/ucet/prihlasit';
      const stav = () => ({
        prvniSpusteni: false, zamceno: uzamceno,
        uzivatel: overeno || uzamceno ? ucet : null,
        revize_pohledu: overeno || uzamceno ? '00000000-0000-4000-8000-000000000001' : undefined,
      });
      await page.route('**/api/**', async (route) => {
        const cesta = new URL(route.request().url()).pathname;
        if (cesta === '/api/ucet/stav') return route.fulfill({ json: stav() });
        if (cesta === '/api/ucet/zamknout') {
          uzamceno = true;
          return route.fulfill({ json: stav() });
        }
        if (cesta !== ocekavanaCesta) return route.fulfill({ status: 400, json: { chyba: 'Neplatný požadavek.' } });
        overeno = true;
        uzamceno = false;
        const odpoved = stav();
        if (++pokusy === 1) await zpozdeni;
        return route.fulfill({ json: odpoved });
      });
      await page.goto(url);
      const cislo = page.getByLabel('Osobní číslo', { exact: true });
      const heslo = page.getByLabel('Heslo', { exact: true });
      const potvrdit = page.getByRole('button', { name: zamceno ? 'Odemknout' : 'Přihlásit', exact: true });
      const poPrihlaseni = page.getByRole('heading', { name: 'Nastavte si vlastní heslo' });
      if (!zamceno) await cislo.fill('Predchozi');
      await heslo.fill('rozepsano');
      await page.getByRole('button', { name: /^(Zobrazit – Heslo|Ukázat heslo)$/ }).click();
      await expect(heslo).toHaveAttribute('type', 'text');
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await expect(heslo).toHaveValue('');
      await expect(heslo).toHaveAttribute('type', 'password');
      if (!zamceno) {
        await expect(cislo).toHaveValue('');
        await cislo.fill(ucet.osobni_cislo);
      }
      await heslo.fill('x'.repeat(73));
      await potvrdit.click();
      await overitDlouheHeslo(page, heslo);
      expect(pokusy).toBe(0);
      await heslo.fill('zkusebni-heslo');
      try {
        await potvrdit.click();
        await expect.poll(() => pokusy).toBe(1);
        await expect(heslo).toBeDisabled();
        await expect(heslo).toHaveValue('');
        if (zamceno) await expect(page.getByRole('button', { name: prepnout, exact: true })).toBeDisabled();
        await page.clock.fastForward(11_000);
        await expect(page.getByRole('alert').filter({ hasText: 'Centrum nepotvrdilo' })).toBeVisible();
        await expect(heslo).toBeEnabled();
        await expect(poPrihlaseni).toHaveCount(0);
        await page.screenshot({ path: info.outputPath('overeni-preruseno.png'), fullPage: true });
      } finally {
        uvolnit();
      }
      await page.reload();
      await expect(heslo).toBeVisible();
      await expect(poPrihlaseni).toHaveCount(0);
      expect(pokusy).toBe(1);
      if (!zamceno) await cislo.fill(ucet.osobni_cislo);
      await heslo.fill('zkusebni-heslo');
      await potvrdit.click();
      await expect(poPrihlaseni).toBeVisible();
      expect(pokusy).toBe(2);
    });
  }
}
