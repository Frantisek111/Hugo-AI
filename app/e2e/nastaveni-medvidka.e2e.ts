/**
 * Záložka „Nastavení medvídka“ v bočním panelu: správce mění hlasitost živě a vidí, že ji medvídek
 * (simulátor hlásí hodnoty ve zprávě stav po 10 s) opravdu má. Sestra na stejném odkazu dostane zámek „Pro správce“.
 * E2E_SHOTS=<složka> uloží snímky obrazovky (tablet a telefon).
 */
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { SESTRA, SPRAVCE, pripravit } from './pomocnici';

let medvidek = '';
test.beforeAll(async () => {
  ({ medvidek } = await pripravit());
});

async function prihlasit(page: Page, kdo: { osobni_cislo: string; heslo: string }) {
  await page.goto('/');
  await page.getByLabel('Osobní číslo').fill(kdo.osobni_cislo);
  await page.getByLabel('Heslo', { exact: true }).fill(kdo.heslo);
  await page.getByRole('button', { name: 'Přihlásit' }).click();
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
}

const snimek = async (page: Page, nazev: string) => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, `${nazev}.png`), fullPage: true });
};

test('správce: Nastavení medvídka, hlasitost jde do medvídka hned a medvídek ji potvrdí stavem', async ({ page }) => {
  await prihlasit(page, SPRAVCE);
  await page.goto(`/zarizeni?zarizeni=${medvidek}&tab=nastaveni`);
  await expect(page.getByRole('tab', { name: 'Nastavení medvídka', selected: true })).toBeVisible();
  for (const nadpis of ['Zvuk a světlo', 'Hlas a řeč', 'Chování rozhovoru', 'O medvídkovi', 'Nebezpečné']) {
    await expect(page.getByRole('heading', { name: nadpis, exact: true, level: 4 })).toBeVisible();
  }
  // přerušení hlasem je jen jednou (živě), ne ještě ve formuláři Chování rozhovoru
  await expect(page.getByRole('switch', { name: 'Přerušení hlasem' })).toHaveCount(1);

  const hlasitost = page.getByRole('slider', { name: 'Hlasitost' });
  const cil = (await hlasitost.inputValue()) === '40' ? '45' : '40';
  await hlasitost.fill(cil);
  await expect(page.locator('output').filter({ hasText: `${cil} %` })).toBeVisible();
  // simulátor posílá stav každých 10 s, do té doby „Odesílám…“
  await expect(page.getByRole('status').filter({ hasText: 'Uloženo ✓' })).toBeVisible({ timeout: 25_000 });
  // bez spodní lišty: živá změna není rozpracovaná úprava
  await expect(page.getByText('Neuložené změny')).toHaveCount(0);
  await snimek(page, 'nastaveni-tablet-zvuk');

  await page.getByRole('button', { name: 'Restartovat' }).click();
  await expect(page.getByRole('dialog', { name: 'Restartovat medvídka?' })).toBeVisible();
  await page.getByRole('button', { name: 'Zrušit' }).click();
  await snimek(page, 'nastaveni-tablet');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('heading', { name: 'Zvuk a světlo', level: 4 }).scrollIntoViewIfNeeded();
  await snimek(page, 'nastaveni-telefon-zvuk');
  await page.getByRole('heading', { name: 'O medvídkovi', level: 4 }).scrollIntoViewIfNeeded();
  const pretece = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(pretece, 'stránka na telefonu nesmí rolovat do strany').toBe(false);
  await snimek(page, 'nastaveni-telefon');
});

test('sestra: odkaz na Nastavení medvídka ukáže zámek Pro správce', async ({ page }) => {
  await prihlasit(page, SESTRA);
  await page.goto(`/?zarizeni=${medvidek}&tab=nastaveni`);
  await expect(page.getByRole('tab', { name: 'Pro správce', selected: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Nastavení medvídka' })).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Hlasitost' })).toHaveCount(0);
});
