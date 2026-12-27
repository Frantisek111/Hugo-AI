/** Každá instalace má vlastní místní stránku. Nahrazujeme jen rozhraní Androidu. */
import { expect, test } from '@playwright/test';

for (const edice of ['mobile', 'mobile-v2']) {
  const cesta = new URL('../' + edice + '/www/index.html', import.meta.url).href;
  test.describe(edice + ' bez skriptu nastavení', () => {
    test.use({ javaScriptEnabled: false });
    test('má českou nápovědu a místní odkaz na opakování', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(cesta);
      await expect(page.locator('form')).toBeHidden();
      await expect(page.locator('#spousteni')).toContainText('požádejte o pomoc správce');
      const odkaz = page.getByRole('link', { name: 'Načíst znovu' });
      await expect(odkaz).toBeVisible();
      await expect(odkaz).toHaveAttribute('href', './index.html');
      expect((await odkaz.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    });
  });

  test(edice + ' opakuje jen čtení adresy a při pomalém připojení nepřijme další pokus', async ({ page }, info) => {
    const cil = 'https://centrum.nemocnice.test:8443';
    await page.setViewportSize({ width: 320, height: 640 });
    await page.clock.install();
    await page.addInitScript((origin) => {
      let pokusy = 0;
      let spojeni = 0;
      Object.defineProperty(window, 'Capacitor', { value: {
        nativePromise(_plugin: string, metoda: string) {
          if (metoda === 'configuration') {
            if (++pokusy > 1) return Promise.resolve({ origin, localTest: false });
            return new Promise((ok) => window.addEventListener('pozde', () => {
              ok({ origin: 'https://puvodni.test', localTest: false });
            }, { once: true }));
          }
          if (metoda === 'connect') {
            document.documentElement.dataset.pokusy = String(++spojeni);
            return new Promise((_, odmitnout) => window.addEventListener('nedostupne', () => {
              odmitnout(new Error('Zkusebni chyba Androidu'));
            }, { once: true }));
          }
          throw new Error('Nečekaný požadavek');
        },
      } });
    }, cil);
    await page.goto(cesta);
    await expect(page.locator('#progress')).toContainText('Načítám adresu');
    await page.clock.fastForward(8001);
    await expect(page.getByRole('alert')).toContainText('nepodařilo načíst');
    await page.getByRole('button', { name: 'Zkusit znovu' }).click();
    await expect(page.locator('#provozni-adresa')).toHaveText(cil);
    await page.evaluate(() => window.dispatchEvent(new Event('pozde')));
    await expect(page.locator('#provozni-adresa')).toHaveText(cil);
    await expect(page.locator('#server')).toBeHidden();
    await page.getByRole('button', { name: 'Ověřit a připojit' }).click();
    await page.clock.fastForward(15_001);
    await expect(page.locator('#progress')).toContainText('trvá déle');
    await expect(page.locator('form')).toHaveAttribute('aria-busy', 'true');
    await page.locator('form').evaluate((el) => (el as HTMLFormElement).requestSubmit());
    await expect(page.locator('html')).toHaveAttribute('data-pokusy', '1');
    await expect(page.getByRole('button', { name: 'Ověřuji připojení…' })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('overuji.png'), fullPage: true });
    await page.evaluate(() => window.dispatchEvent(new Event('nedostupne')));
    await expect(page.getByRole('alert')).toContainText('Wi-Fi');
    await expect(page.getByRole('alert')).not.toContainText('Zkusebni chyba');
    await expect(page.getByRole('button', { name: 'Ověřit a připojit' })).toBeEnabled();
  });
}
