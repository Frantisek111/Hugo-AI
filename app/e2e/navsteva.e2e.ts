/**
 * FÁZE 11, „Hotovo, když“: nový člověk vydá medvídka, proklikne odběr od přípravy po hotovo a vrátí ho,
 * aniž by opustil obrazovku Medvídci. Plus: menu sestry má 3 položky, správce vidí ⚙.
 */
import { expect, test, type Page } from '@playwright/test';
import { MEDVIDEK, SESTRA, SPRAVCE, pripravit } from './pomocnici';

test.beforeAll(async () => {
  await pripravit();
});

async function prihlasit(page: Page, kdo: { osobni_cislo: string; heslo: string }) {
  await page.goto('/');
  await page.getByLabel('Osobní číslo').fill(kdo.osobni_cislo);
  await page.getByLabel('Heslo', { exact: true }).fill(kdo.heslo);
  await page.getByRole('button', { name: 'Přihlásit' }).click();
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
}

test('sestra: 3 položky v menu, žádné ⚙, s jedním oddělením žádný výběr oddělení', async ({ page }) => {
  await prihlasit(page, SESTRA);
  const menu = page.getByRole('navigation', { name: 'Hlavní navigace' }).first();
  await expect(menu.getByRole('link')).toHaveText([/Medvídci/, /Upozornění/, /Výsledky/]);
  await expect(page.locator('summary[title="Správa"]')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Oddělení' })).toHaveCount(0);
});

test('správce: ⚙ vpravo nahoře s Dnes, Historie, Zařízení, Prezentace, Nastavení', async ({ page }) => {
  await prihlasit(page, SPRAVCE);
  await page.locator('summary[title="Správa"]').click();
  for (const nazev of ['Dnes', 'Historie', 'Zařízení', 'Prezentace', 'Nastavení']) {
    await expect(page.getByRole('link', { name: nazev, exact: true })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Prezentace', exact: true })).toBeHidden();
});

test('sestra: Vydat → kroky odběru od přípravy po hotovo → Odepnout pacienta, pořád na obrazovce Medvídci', async ({ page }) => {
  await prihlasit(page, SESTRA);
  const naMedvidcich = () => expect(page).toHaveURL(/127\.0\.0\.1:5193\/(\?.*)?$/);

  // Vydat z dlaždice volného medvídka
  await page.getByRole('button', { name: `Vydat: ${MEDVIDEK.nazev}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // průvodce: 1 Dítě (Nové dítě) → 2 Vyšetření (dlaždice) → 3 Profil pro Huga → „Vydat a začít“
  await expect(dialog.getByText('Krok 1 ze 3')).toBeVisible();
  const noveDite = dialog.getByRole('group', { name: 'Nové dítě' });
  await noveDite.getByLabel('Křestní jméno dítěte').fill('Ema');
  await noveDite.getByLabel('Věk').fill('6');
  await dialog.getByRole('button', { name: 'Další' }).click();
  await expect(dialog.getByRole('heading', { name: /Krok 2 ze 3/ })).toBeFocused();
  const odber = dialog.getByRole('radio', { name: 'Odběr krve' });
  await odber.click();
  await expect(odber).toBeChecked();
  await dialog.getByRole('button', { name: 'Další' }).click();
  await expect(dialog.getByRole('heading', { name: /Krok 3 ze 3/ })).toBeFocused();
  await dialog.getByRole('button', { name: 'Vydat a začít' }).click();
  await expect(dialog).toBeHidden();
  await naMedvidcich();

  const karta = page.locator('article, section, li').filter({ has: page.getByText('Ema, 6 let', { exact: true }) }).first();
  await expect(karta).toBeVisible();
  await expect(karta.getByText('Odběr krve')).toBeVisible();
  await expect(karta).not.toContainText('?');

  // „zima na nohy“ od medvídka → krátká prosba na kartě, ne odstavec (simulátor ji pošle v rozhovoru)
  const prosba = karta.getByText('Chce deku, je mu zima', { exact: true });
  await expect(prosba).toBeVisible({ timeout: 60_000 });
  await expect(karta).not.toContainText('což je');

  // velké tlačítko: Začít: Příprava → Další krok: … → Hotovo → Odepnout pacienta
  const hlavni = karta.getByRole('button', { name: /^(Začít|Další krok|Hotovo)/ });
  const videno: string[] = [];
  for (let i = 0; i < 10; i++) {
    if ((await hlavni.count()) === 0) break;
    const text = (await hlavni.innerText()).trim();
    videno.push(text);
    const box = await hlavni.boundingBox();
    expect(box?.height ?? 0, `„${text}“ musí mít aspoň 56 px`).toBeGreaterThanOrEqual(56);
    await hlavni.click();
    // počkat přes „Posílám…“, až je velké tlačítko na dalším kroku, nebo z něj po Hotovo bylo „Odepnout pacienta“ (pak jsou na kartě dvě)
    await expect.poll(async () => {
      if (await hlavni.count()) { const t = (await hlavni.innerText()).trim(); return t !== text ? 'dalsi' : ''; }
      return (await karta.getByRole('button', { name: 'Odepnout pacienta' }).count()) >= 2 ? 'konec' : '';
    }, { timeout: 20_000 }).not.toBe('');
    await naMedvidcich();
  }
  expect(videno[0]).toMatch(/^Začít/);
  expect(videno.some((t) => t.startsWith('Další krok'))).toBe(true);
  expect(videno.at(-1)).toMatch(/^Hotovo/);

  // Odepnout pacienta → potvrzení → medvídek zase volný
  await karta.getByRole('button', { name: 'Odepnout pacienta' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /smazat údaje/ }).click();
  await expect(page.getByText('Ema, 6 let', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Vydat: ${MEDVIDEK.nazev}` })).toBeVisible();
  await naMedvidcich();
});
