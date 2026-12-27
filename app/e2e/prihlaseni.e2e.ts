import { expect, test } from '@playwright/test';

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
      const cislo = zamceno ? 'Archiv/'.padEnd(60, 'X') : 'A';
      const zapisy: string[] = [];
      await page.route('**/api/**', (route) => {
        const req = route.request();
        const cesta = new URL(req.url()).pathname;
        if (req.method() !== 'GET') zapisy.push(cesta);
        if (cesta === '/api/ucet/stav') return route.fulfill({ json: {
          prvniSpusteni: false, zamceno, uzivatel: zamceno ? ucet : null,
          revize_pohledu: zamceno ? '00000000-0000-4000-8000-000000000001' : undefined,
        } });
        if (cesta === '/api/ucet/prihlasit' && req.postDataJSON().osobni_cislo === cislo) {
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
      await page.getByLabel('Heslo', { exact: true }).fill('zkusebni-heslo');
      await pole.fill('   ');
      await pole.press('Enter');
      await expect(page.getByRole('alert')).toHaveText('Zadejte osobní číslo.');
      await pole.fill('Archiv/'.padEnd(61, 'X'));
      await pole.press('Enter');
      await expect(pole).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByRole('alert')).toHaveText('Osobní číslo může mít nejvýše 60 znaků.');
      if (zamceno) await expect(page.getByRole('dialog')).toBeVisible();
      expect(zapisy).toEqual([]);
      await page.screenshot({ path: info.outputPath('osobni-cislo.png'), fullPage: true });

      await pole.fill(`  ${cislo}  `);
      await page.getByRole('button', { name: 'Přihlásit', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Nastavte si vlastní heslo' })).toBeVisible();
      expect(zapisy).toEqual(['/api/ucet/prihlasit']);
    });
  }
}
