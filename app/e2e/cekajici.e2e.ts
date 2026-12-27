/** Celé předání od přípravy doma po vrácení medvídka ve zkušební ordinaci. */
import { expect, test, type Page } from '@playwright/test';
import { MEDVIDEK, ODDELENI, SESTRA, pripravit, prihlasitUI, rodic } from './pomocnici';

let medvidek: string;
test.beforeAll(async () => { medvidek = (await pripravit()).medvidek; });

async function zalozit(page: Page, jmeno: string) {
  const odpoved = await page.request.post('/api/navstevy', {
    data: { jmeno, vek: '8', oddeleni: ODDELENI, vysetreni: 'odber', cas: new Date().toISOString() },
  });
  expect(odpoved.ok(), await odpoved.text()).toBe(true);
  return (await odpoved.json()).id as string;
}

async function vydani(page: Page) {
  const okno = page.getByRole('dialog', { name: 'Vydat medvídka' });
  await expect(okno).toContainText('Eliška');
  await expect(okno.getByLabel('Křestní jméno dítěte')).toHaveCount(0);
  await okno.getByRole('button', { name: 'Další' }).click();
  await okno.getByRole('button', { name: 'Další' }).click();
  await okno.getByRole('checkbox', { name: /Začít hned/ }).uncheck();
  await expect(okno).toContainText(MEDVIDEK.nazev);
  return okno;
}

async function uklidit(page: Page, id: string) {
  const stav = await (await page.request.get('/api/stav')).json();
  if (stav.navstevy?.[medvidek]?.id === id) {
    await page.request.post('/api/zarizeni/' + medvidek + '/vratit', { data: { navsteva: id } });
  } else {
    await page.request.post('/api/navstevy/' + id + '/uzavrit');
  }
}

test('čekárna najde dítě bez diakritiky a při vydání zachová jeho domácí přípravu', async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const id = await zalozit(page, 'Eliška');
  const druhe = await zalozit(page, 'Anna');
  try {
    const { kod } = await (await page.request.post('/api/navstevy/' + id + '/rodic')).json();
    const { token } = await (await page.request.post(rodic + '/pripojit', { data: { kod } })).json();
    const headers = { authorization: 'Bearer ' + token };
    const plan = 'Chci držet mámu za ruku a počítat do pěti.';
    const priprava = await page.request.post(rodic + '/priprava', { headers, data: { pripraveno: ['priprava', 'gumicka'], plan } });
    expect(priprava.status()).toBe(200);
    await page.reload();
    const anna = page.getByRole('heading', { name: /Anna/ });
    await expect(anna).toBeVisible();
    await page.keyboard.press('/');
    const hledat = page.getByRole('searchbox', { name: /Hledat na oddělení/ });
    await expect(hledat).toBeFocused();
    await hledat.fill('eliska');
    await expect(anna).toHaveCount(0);
    expect(await page.evaluate(() => location.href + JSON.stringify(localStorage))).not.toContain('eliska');
    await page.getByText('Připraveno 2/5').click();
    await expect(page.getByText('Gumička').locator('..')).toContainText('vysvětleno');
    await expect(page.getByText(plan)).toBeVisible();
    await page.getByRole('button', { name: 'Vydat medvídka pro dítě Eliška' }).click();
    const okno = await vydani(page);
    await okno.getByRole('button', { name: 'Vydat medvídka' }).click();
    await expect(okno).toBeHidden();
    const karta = page.locator('article').filter({ hasText: 'Eliška' }).first();
    await expect(karta).toContainText(plan);
    await expect(anna).toBeVisible();
    const stav = await (await page.request.get('/api/stav')).json();
    expect(stav.navstevy[medvidek]).toMatchObject({ id, plan: { text: plan }, rodic: { pripojen: true } });
    expect(await (await page.request.get(rodic + '/navsteva', { headers })).json()).toMatchObject({ jmeno: 'Eliška', plan: { text: plan }, max: { online: true } });
    await karta.getByRole('button', { name: 'Odepnout pacienta' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /smazat údaje/ }).click();
    await expect(page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev })).toBeVisible();
    expect((await page.request.get(rodic + '/navsteva', { headers })).status()).toBe(401);
  } finally {
    await uklidit(page, id);
    await uklidit(page, druhe);
  }
});

test('návštěva bez vyšetření zachová kontakt s rodičem bez kroků výkonu na obou obrazovkách', async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  await page.getByRole('button', { name: 'Nová návštěva' }).click();
  const nova = page.getByRole('dialog', { name: 'Nová návštěva' });
  await nova.getByLabel('Křestní jméno dítěte').fill('Eliška');
  await nova.getByLabel('Věk').fill('8');
  await expect(nova.getByLabel('Vyšetření', { exact: true })).toHaveValue('');
  const odpoved = page.waitForResponse((r) => r.url().endsWith('/api/navstevy') && r.request().method() === 'POST');
  await nova.getByRole('button', { name: 'Založit návštěvu' }).click();
  const { id } = await (await odpoved).json();
  const mobil = await page.context().newPage();
  try {
    await expect(nova).toBeHidden();
    await expect(page.getByText('Bez vyšetření', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Vydat medvídka pro dítě Eliška' }).click();
    const okno = await vydani(page);
    await expect(okno).toContainText('bez vyšetření');
    await okno.getByRole('button', { name: 'Vydat medvídka' }).click();
    const karta = page.locator('article').filter({ hasText: 'Eliška' }).first();
    await expect(karta.getByRole('button', { name: 'Pozvat rodiče' })).toBeVisible();
    await expect(karta.getByText('Bez vyšetření')).toBeVisible();
    await expect(karta.getByText(/odběr krve|připraveno 0\/0|začít: příprava|vpich/i)).toHaveCount(0);
    await expect(karta.getByRole('button', { name: /Říct dítěti/ })).toBeEnabled();

    const { kod } = await (await page.request.post('/api/navstevy/' + id + '/rodic')).json();
    const { token, navsteva } = await (await page.request.post(rodic + '/pripojit', { data: { kod } })).json();
    expect(navsteva).toMatchObject({ vysetreni: '', stav: 'probiha' });
    const headers = { authorization: 'Bearer ' + token };
    expect(await (await page.request.get(rodic + '/navsteva', { headers })).json()).toMatchObject({
      vysetreni: '', kroky: [], pripraveno: [], krok: null, max: { online: true },
    });

    await mobil.setViewportSize({ width: 320, height: 710 });
    await mobil.goto('/mobile-v2/web/#/medvidek/' + medvidek);
    await expect(mobil.getByRole('button', { name: /Odepnout pacienta/ })).toBeEnabled();
    await expect(mobil.getByText(/Bez vyšetření/).first()).toBeVisible();
    await expect(mobil.getByText(/odběr krve|zahájit vyšetření|vyšetření je hotové|vpich/i)).toHaveCount(0);
    expect(await mobil.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await karta.getByRole('button', { name: 'Odepnout pacienta' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /smazat údaje/ }).click();
    await expect(page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev })).toBeVisible();
    expect((await page.request.get(rodic + '/navsteva', { headers })).status()).toBe(401);
  } finally {
    await mobil.close();
    await uklidit(page, id);
  }
});

test('při uzavření na jiné stanici se rozpracované vydání nepřepne na jiné dítě', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const id = await zalozit(page, 'Eliška');
  const druhe = await zalozit(page, 'Anna');
  try {
    await page.goto('/navstevy');
    await page.getByRole('button', { name: 'Vydat medvídka pro dítě Eliška' }).click();
    const okno = await vydani(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect((await page.request.post('/api/navstevy/' + id + '/uzavrit')).ok()).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const overeni = page.getByRole('dialog', { name: 'Zkontrolujte výběr' });
    await expect(overeni.getByRole('alert')).toContainText('Návštěva se mezitím změnila nebo už nečeká na vydání.');
    await expect(okno).toHaveCount(0);
    await expect(overeni).not.toContainText(/Eliška|Anna/);
    await expect(overeni.getByRole('button', { name: 'Vydat medvídka' })).toHaveCount(0);
    await expect(overeni.getByRole('button', { name: 'Zavřít', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: /Anna/ })).toBeVisible();
    expect((await (await page.request.get('/api/stav')).json()).navstevy[medvidek]).toBeUndefined();
  } finally {
    await uklidit(page, id);
    await uklidit(page, druhe);
  }
});
