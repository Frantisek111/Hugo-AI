import { expect, test, type Locator, type Page } from '@playwright/test';
import { MEDVIDEK, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

const uzky = { width: 320, height: 820 };
const siroky = { width: 1440, height: 900 };
test.use({ viewport: uzky, contextOptions: { reducedMotion: 'reduce' } });

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });
test.beforeEach(async ({ page }) => {
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
});

function sipky(oblast: Locator) {
  return {
    vlevo: oblast.getByRole('button', { name: 'Posunout záložky doleva', exact: true }),
    vpravo: oblast.getByRole('button', { name: 'Posunout záložky doprava', exact: true }),
  };
}

// Viditelnost v Playwrightu sama o sobě nezaručuje, že okraj řady neořízl popisek.
async function cela(zalozka: Locator) {
  await expect.poll(() => zalozka.evaluate((el) => {
    const radek = el.closest('[role="tablist"]')!.parentElement!.getBoundingClientRect();
    const polozka = el.getBoundingClientRect();
    return polozka.left >= Math.max(0, radek.left) - 1 && polozka.right <= Math.min(innerWidth, radek.right) + 1
      && el.scrollWidth <= el.clientWidth + 1;
  })).toBe(true);
}

// I jediný viditelný konec neaktivního popisku znamená, že řada není správně zarovnaná.
async function celePopisky(radek: Locator) {
  await expect.poll(() => radek.evaluate((el) => {
    const pane = el.parentElement!.getBoundingClientRect();
    const viditelne = Array.from(el.querySelectorAll<HTMLElement>('[role="tab"]')).filter((tab) => {
      const box = tab.getBoundingClientRect();
      return box.right > pane.left + 1 && box.left < pane.right - 1;
    });
    if (!viditelne.length) return ['prázdná řada'];
    return viditelne.filter((tab) => {
      const box = tab.getBoundingClientRect();
      const style = getComputedStyle(tab);
      return box.left < pane.left - 1 || box.right > pane.right + 1 || tab.scrollWidth > tab.clientWidth + 1
        || style.visibility !== 'visible' || style.opacity === '0' || style.pointerEvents === 'none';
    }).map((tab) => tab.textContent);
  })).toEqual([]);
}

async function bezPreteceni(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('řadu medvídka lze posunout až na konec bez změny otevřené záložky', async ({ page }, info) => {
  await page.goto('/zarizeni?zarizeni=' + id + '&tab=stav');
  const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
  const radek = panel.getByRole('tablist', { name: 'Podrobnosti medvídka' });
  const prvni = radek.getByRole('tab', { name: 'Přehled', exact: true });
  const druha = radek.getByRole('tab', { name: 'Vyšetření', exact: true });
  const posledni = radek.getByRole('tab', { name: 'Export', exact: true });
  const { vlevo, vpravo } = sipky(panel);
  await expect(radek).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(radek.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await expect(vlevo).toBeDisabled();
  await expect(vpravo).toBeEnabled();
  await cela(prvni);
  await celePopisky(radek);
  await bezPreteceni(page);
  const prostor = await radek.evaluate(async (el) => {
    await document.fonts.ready;
    const { left, right, top } = el.parentElement!.getBoundingClientRect();
    return { left, right, top };
  });
  for (const sipka of [vlevo, vpravo]) {
    await expect(sipka).toHaveAttribute('type', 'button');
    const rozmer = (await sipka.boundingBox())!;
    expect(rozmer.width).toBeGreaterThanOrEqual(44);
    expect(rozmer.height).toBeGreaterThanOrEqual(44);
    if (sipka === vlevo) expect(rozmer.x + rozmer.width).toBeLessThan(prostor.left);
    else expect(rozmer.x).toBeGreaterThan(prostor.right);
  }

  const adresa = page.url();
  await vpravo.click();
  await expect(vlevo).toBeEnabled();
  await celePopisky(radek);
  await expect(prvni).toHaveAttribute('aria-selected', 'true');
  await vlevo.click();
  await expect(vlevo).toBeDisabled();
  await cela(prvni);
  await celePopisky(radek);
  // Neúplný ruční posun se zarovná, aniž by vybral jinou záložku.
  await radek.evaluate((el) => {
    const pane = el.parentElement!;
    pane.scrollBy({ left: pane.clientWidth * 0.75 });
  });
  await expect(vlevo).toBeEnabled();
  await celePopisky(radek);
  await expect(prvni).toHaveAttribute('aria-selected', 'true');
  await vlevo.click();
  await expect(vlevo).toBeDisabled();
  const pocet = await radek.getByRole('tab').count();
  for (let i = 0; i < pocet && await vpravo.isEnabled(); i++) {
    await vpravo.click();
    await celePopisky(radek);
  }
  await expect(vpravo).toBeDisabled();
  await cela(posledni);
  await expect(prvni).toHaveAttribute('aria-selected', 'true');
  expect(page.url()).toBe(adresa);
  expect(await radek.evaluate((el) => el.parentElement!.getBoundingClientRect().top)).toBeCloseTo(prostor.top, 0);
  await posledni.click();
  await expect(posledni).toHaveAttribute('aria-selected', 'true');
  await cela(posledni);
  await celePopisky(radek);
  await bezPreteceni(page);
  await page.screenshot({ path: info.outputPath('zalozky-320.png'), animations: 'disabled' });

  await posledni.press('Home');
  await expect(prvni).toBeFocused();
  await cela(prvni);
  await prvni.press('ArrowRight');
  await expect(druha).toBeFocused();
  await druha.press('ArrowLeft');
  await expect(prvni).toBeFocused();
  await prvni.press('End');
  await expect(posledni).toBeFocused();
  await cela(posledni);

  await page.setViewportSize(siroky);
  await expect(radek).toHaveAttribute('aria-orientation', 'vertical');
  await expect(vlevo).toHaveCount(0);
  await expect(vpravo).toHaveCount(0);
  await posledni.press('ArrowDown');
  await expect(prvni).toBeFocused();
  await prvni.press('ArrowUp');
  await expect(posledni).toBeFocused();
  await expect(posledni).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize(uzky);
  await expect(radek).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(vpravo).toBeDisabled();
  await expect(vlevo).toBeEnabled();
  await cela(posledni);
  await celePopisky(radek);
  await bezPreteceni(page);
});

test('Údaje, Zvuk a Diagnostika nemají vedle šipek útržky sousedních záložek', async ({ page }, info) => {
  await page.goto('/zarizeni?zarizeni=' + id + '&tab=zarizeni');
  const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
  const radek = panel.getByRole('tablist', { name: 'Podrobnosti medvídka' });
  const { vlevo, vpravo } = sipky(panel);
  const aktivni = radek.getByRole('tab', { selected: true });
  await expect(aktivni).toHaveAccessibleName('Údaje');
  await expect(vlevo).toBeEnabled();
  await cela(aktivni);
  await celePopisky(radek);
  await aktivni.focus();
  for (const nazev of ['Nastavení medvídka', 'Hlas', 'Zvuk', 'Chování rozhovoru', 'Diagnostika']) {
    await aktivni.press('ArrowRight');
    await expect(aktivni).toHaveAccessibleName(nazev);
    await expect(aktivni).toBeFocused();
    await cela(aktivni);
    await celePopisky(radek);
  }
  await page.screenshot({ path: info.outputPath('diagnostika-zalozky-320.png'), animations: 'disabled' });
  await vlevo.click();
  await celePopisky(radek);
  await vpravo.click();
  await celePopisky(radek);
  await expect(aktivni).toHaveAccessibleName('Diagnostika');
  await cela(aktivni);
  await bezPreteceni(page);
});

test('posunutí zachová rozepsanou hodnotu i počet změn, na široké obrazovce šipky zmizí', async ({ page }) => {
  await page.goto('/nastaveni');
  const sekce = page.getByRole('region', { name: 'Výchozí nastavení medvídků' });
  const radek = sekce.getByRole('tablist', { name: 'Části výchozích hodnot' });
  const hlavni = radek.getByRole('tab', { name: /Hlavní/ });
  const { vlevo, vpravo } = sipky(sekce);
  const pole = sekce.getByRole('textbox', { name: 'Hlasitost', exact: true });
  const zmena = (await pole.inputValue()) === '61' ? '62' : '61';
  await pole.fill(zmena);
  await expect(hlavni).toContainText('1');
  await celePopisky(radek);
  await vpravo.click();
  await expect(vlevo).toBeEnabled();
  await celePopisky(radek);
  await vlevo.click();
  await celePopisky(radek);
  await expect(hlavni).toHaveAttribute('aria-selected', 'true');
  await expect(pole).toHaveValue(zmena);
  await cela(hlavni);
  await page.setViewportSize(siroky);
  await expect(radek).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(vlevo).toHaveCount(0);
  await expect(vpravo).toHaveCount(0);
  await page.setViewportSize(uzky);
  await expect(vlevo).toBeDisabled();
  await expect(vpravo).toBeEnabled();
  await expect(pole).toHaveValue(zmena);
  await cela(hlavni);
  await celePopisky(radek);
});
