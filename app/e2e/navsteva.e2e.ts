/**
 * FÁZE 11, „Hotovo, když“: nový člověk vydá medvídka, proklikne odběr od přípravy po hotovo a vrátí ho,
 * aniž by opustil obrazovku Medvídci. Plus: menu sestry má 4 položky, správce vidí ⚙.
 */
import { expect, test, type Page } from '@playwright/test';
import { MEDVIDEK, SESTRA, SPRAVCE, WEB, pripravit } from './pomocnici';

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

test('sestra: 4 položky v menu, žádné ⚙, s jedním oddělením žádný výběr oddělení', async ({ page }) => {
  await prihlasit(page, SESTRA);
  const menu = page.getByRole('navigation', { name: 'Hlavní navigace' }).first();
  await expect(menu.getByRole('link')).toHaveText([/Medvídci/, /Návštěvy/, /Upozornění/, /Výsledky/]);
  await expect(page.locator('summary[title="Správa"]')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Oddělení' })).toHaveCount(0);
});

test('správce: ⚙ vpravo nahoře s Dnes, Historie, Zařízení, Prezentace, Nastavení', async ({ page }) => {
  await prihlasit(page, SPRAVCE);
  // správce má v hlavním menu navíc Zařízení (poslední), sestra ne
  const menu = page.getByRole('navigation', { name: 'Hlavní navigace' }).first();
  await expect(menu.getByRole('link')).toHaveText([/Medvídci/, /Návštěvy/, /Upozornění/, /Výsledky/, /Zařízení/]);
  await page.locator('summary[title="Správa"]').click();
  const sprava = page.locator('details:has(> summary[title="Správa"])');
  for (const nazev of ['Dnes', 'Historie', 'Zařízení', 'Prezentace', 'Nastavení']) {
    await expect(sprava.getByRole('link', { name: nazev, exact: true })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Prezentace', exact: true })).toBeHidden();
});

test('sestra: Vydat → kroky odběru od přípravy po hotovo → Vrátit medvídka, pořád na obrazovce Medvídci', async ({ page }) => {
  await prihlasit(page, SESTRA);
  const naMedvidcich = () => expect(page).toHaveURL(url => url.origin === WEB && url.pathname === '/' && !url.hash);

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

  // Po posledním kroku se vrácení přesune z nabídky mezi hlavní akce.
  const hlavni = karta.getByRole('button', { name: /^(Začít|Další krok|Hotovo)/ });
  const vratit = karta.getByRole('button', { name: 'Vrátit medvídka', exact: true });
  await expect(vratit).toHaveCount(1);
  const videno: string[] = [];
  for (let i = 0; i < 10; i++) {
    if ((await hlavni.count()) === 0) break;
    const text = (await hlavni.innerText()).trim();
    videno.push(text);
    const box = await hlavni.boundingBox();
    expect(box?.height ?? 0, `„${text}“ musí mít aspoň 56 px`).toBeGreaterThanOrEqual(56);
    await hlavni.click();
    // Po dobu odesílání je vedlejší tlačítko pro vrácení dostupné. Konec musí potvrdit medvídek.
    await expect.poll(async () => {
      if (await hlavni.count()) { const t = (await hlavni.innerText()).trim(); return t !== text ? 'dalsi' : ''; }
      return await karta.getByText('Vyšetření je hotové', { exact: true }).isVisible() ? 'konec' : '';
    }, { timeout: 20_000 }).not.toBe('');
    await naMedvidcich();
  }
  expect(videno[0]).toMatch(/^Začít/);
  expect(videno.some((t) => t.startsWith('Další krok'))).toBe(true);
  expect(videno.at(-1)).toMatch(/^Hotovo/);

  await expect(vratit).toHaveCount(1);
  expect((await vratit.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56);
  await vratit.click();
  const vraceni = page.getByRole('dialog', { name: 'Vrátit medvídka „' + MEDVIDEK.nazev + '“?' });
  await expect(vraceni.getByRole('button', { name: 'Nechat u dítěte' })).toBeFocused();
  await expect(vraceni).toContainText('Ema, 6 let');
  await page.keyboard.press('Enter');
  await expect(vraceni).toHaveCount(0);
  await expect(vratit).toBeFocused();
  await vratit.click();
  await vraceni.getByRole('button', { name: 'Vrátit a smazat údaje' }).click();
  await expect(page.getByText('Ema, 6 let', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Vydat: ${MEDVIDEK.nazev}` })).toBeVisible();
  await naMedvidcich();
});

test('sestra: nová návštěva → Pozvat rodiče → Vydat medvídka k čekající návštěvě → Pozvat rodiče na kartě', async ({ page }) => {
  await prihlasit(page, SESTRA);
  const menu = page.getByRole('navigation', { name: 'Hlavní navigace' }).first();
  await menu.getByRole('link', { name: /^Návštěvy/ }).click();
  await expect(page.getByRole('heading', { name: 'Návštěvy', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Čeká' })).toHaveAttribute('aria-selected', 'true');

  // Nová návštěva: bez nemocničního systému (E2E bez IRIS) rovnou ruční zadání
  await page.getByRole('button', { name: 'Nová návštěva' }).click();
  const nova = page.getByRole('dialog', { name: 'Nová návštěva' });
  await expect(nova.getByText('Nemocniční systém teď děti nenabízí. Zadejte dítě ručně.')).toBeVisible();
  await nova.getByLabel('Křestní jméno dítěte').fill('Tomáš');
  await nova.getByLabel('Věk').fill('6');
  await nova.getByRole('button', { name: 'Založit návštěvu' }).click();
  await expect(nova).toBeHidden();

  const radek = page.locator('li').filter({ has: page.getByRole('heading', { name: /Tomáš/ }) });
  await expect(radek).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Návštěvy, čeká: 1' })).toBeVisible({ timeout: 20_000 });

  // Pozvat rodiče: 6znakový kód
  await radek.getByRole('button', { name: 'Pozvat rodiče' }).click();
  const pozvanka = page.getByRole('dialog', { name: 'Pozvat rodiče' });
  await expect(pozvanka.getByText(/^[A-Z0-9]{3}[- ]?[A-Z0-9]{3}$/)).toBeVisible();
  await pozvanka.getByRole('button', { name: 'Zavřít' }).click();
  await expect(pozvanka).toBeHidden();

  // Vydat medvídka: čekající návštěva nahoře, vybrat ji
  await menu.getByRole('link', { name: /^Medvídci/ }).click();
  await page.getByRole('button', { name: `Vydat: ${MEDVIDEK.nazev}` }).click();
  const vydat = page.getByRole('dialog');
  const cekajici = vydat.getByRole('radio', { name: /Tomáš, 6 let/ });
  await cekajici.check();
  await vydat.getByRole('button', { name: 'Další' }).click();
  await vydat.getByRole('button', { name: 'Další' }).click();
  await vydat.getByRole('button', { name: 'Vydat a začít' }).click();
  await expect(vydat).toBeHidden();

  // karta medvídka: Pozvat rodiče s platným kódem z návštěvy
  const karta = page.locator('article').filter({ has: page.getByText('Tomáš, 6 let', { exact: true }) }).first();
  await expect(karta.getByRole('button', { name: 'Pozvat rodiče' })).toBeVisible();
  await expect(karta.getByText(/Kód platí do/)).toBeVisible();

  // návštěva je teď v záložce Probíhá, s pozvánkou
  await menu.getByRole('link', { name: /^Návštěvy/ }).click();
  await page.getByRole('tab', { name: 'Probíhá' }).click();
  await expect(page.locator('li').filter({ has: page.getByRole('heading', { name: /Tomáš/ }) }).getByRole('button', { name: 'Pozvat rodiče' })).toBeVisible();

  // úklid: medvídek zpátky volný
  await menu.getByRole('link', { name: /^Medvídci/ }).click();
  await karta.getByRole('button', { name: 'Vrátit medvídka' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /smazat údaje/ }).click();
  await expect(page.getByRole('button', { name: `Vydat: ${MEDVIDEK.nazev}` })).toBeVisible();
});
