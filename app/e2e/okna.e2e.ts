/** Klávesnice na sdíleném počítači. Žádné skutečné přivolání ani restart. */
import { expect, test } from '@playwright/test';
import { MEDVIDEK, SESTRA, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

let medvidek: string;
test.beforeAll(async () => { medvidek = (await pripravit()).medvidek; });

test('po zavření formuláře s automatickým fokusem se lze vrátit na původní tlačítko', async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  const spoustec = page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev });
  await expect(spoustec).toBeEnabled();
  await spoustec.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Křestní jméno dítěte')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(spoustec).toBeFocused();
  await expect(page.locator('#aplikace')).not.toHaveAttribute('inert');
});

test('potvrzení se ovládá samostatně, Escape se vrací do panelu a z něj na stránku', async ({ page }) => {
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  await page.goto('/zarizeni?zarizeni=' + medvidek + '&tab=nastaveni');
  const spoustec = page.getByRole('button', { name: 'Restartovat' });
  await spoustec.focus();
  await page.keyboard.press('Enter');
  const potvrzeni = page.getByRole('dialog', { name: 'Restartovat medvídka?' });
  const zrusit = potvrzeni.getByRole('button', { name: 'Zrušit' });
  await expect(zrusit).toBeFocused();
  await expect(page.locator('[role="dialog"][inert]')).toHaveCount(1);
  await page.keyboard.press('Shift+Tab');
  await expect(potvrzeni.getByRole('button', { name: /Restartovat/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(zrusit).toBeFocused();
  // Přivolání má vlastní ovládání. Klávesa Escape nesmí ovlivnit původní dialog pod ním.
  await page.evaluate(() => {
    const privolani = document.createElement('div');
    privolani.id = 'zkusebni-privolani';
    privolani.setAttribute('role', 'alertdialog');
    document.body.append(privolani);
  });
  await page.keyboard.press('Escape');
  await expect(potvrzeni).toBeVisible();
  await page.locator('#zkusebni-privolani').evaluate((el) => el.remove());
  await page.keyboard.press('Escape');
  await expect(potvrzeni).toHaveCount(0);
  await expect(spoustec).toBeFocused();
  await expect(page.locator('#aplikace')).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#aplikace')).not.toHaveAttribute('inert');
});
