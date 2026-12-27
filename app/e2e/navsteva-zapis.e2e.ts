import { expect, test, type Page } from '@playwright/test';
import type { Navsteva } from '../src/shared/vysetreni';
import { ODDELENI, SESTRA, pripravit, prihlasitUI, ukliditCekajici } from './pomocnici';

test.beforeAll(async () => { await pripravit(); });
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
});

const cekarna = async (page: Page) => (await (await page.request.get('/api/navstevy?stav=ceka')).json()) as Navsteva[];

async function otevritUzavreni(page: Page) {
  const r = await page.request.post('/api/navstevy', {
    data: { jmeno: 'Patricie', vek: '9', oddeleni: ODDELENI, vysetreni: 'odber' },
  });
  const { id } = await r.json() as Navsteva;
  await page.goto('/navstevy');
  const radek = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /Patricie/ }) });
  await radek.getByRole('button', { name: 'Uzavřít', exact: true }).click();
  const okno = page.getByRole('dialog', { name: 'Uzavřít čekající návštěvu?' });
  await expect(okno.getByRole('button', { name: 'Zrušit' })).toBeFocused();
  return { id, radek, okno, url: '/api/navstevy/' + id };
}

for (const odkud of ['nástěnka', 'čekárna']) {
  test(odkud + ' po ztrátě odpovědi nabídne kontrolu čekárny bez druhého zápisu', async ({ page }, info) => {
    if (odkud === 'čekárna') {
      await page.goto('/navstevy');
      await page.getByRole('tab', { name: /Hotovo/ }).click();
      await page.getByRole('searchbox').fill('Jiný dotaz');
    }
    const ids: string[] = [];
    await page.route('**/api/navstevy', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      // Centrum návštěvu opravdu přijalo. Prohlížeč dostane jen prázdné potvrzení.
      const r = await route.fetch();
      ids.push((await r.json()).id);
      await route.fulfill({ status: 204 });
    });
    try {
      await page.getByRole('button', { name: 'Nová návštěva' }).click();
      const nova = page.getByRole('dialog', { name: 'Nová návštěva' });
      await nova.getByLabel('Křestní jméno dítěte').fill('Milena');
      await nova.getByLabel('Věk').fill('7');
      await nova.getByRole('button', { name: 'Založit návštěvu' }).click();
      const overit = page.getByRole('dialog', { name: 'Ověřte návštěvu v čekárně' });
      await expect(overit.getByRole('alert')).toContainText('Centrum nepotvrdilo založení návštěvy');
      await expect(overit).not.toContainText('Milena');
      await expect(page.getByText('Návštěva byla založena.')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Založit návštěvu' })).toHaveCount(0);
      const tlacitko = overit.getByRole('button', { name: 'Zkontrolovat čekárnu' });
      await expect(tlacitko).toBeFocused();
      await expect(tlacitko).toBeInViewport({ ratio: 1 });
      expect(await overit.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      if (odkud === 'nástěnka') await page.screenshot({ path: info.outputPath('overeni-navstevy-320.png'), animations: 'disabled' });
      await page.keyboard.press(odkud === 'nástěnka' ? 'Enter' : 'Escape');
      await expect(page.getByRole('heading', { name: 'Návštěvy', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab', { name: /Čeká/ })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('heading', { name: /Milena/ })).toHaveCount(1);
      expect(ids).toHaveLength(1);
      expect((await cekarna(page)).filter((n) => n.dite_jmeno === 'Milena').map((n) => n.id)).toEqual(ids);
      expect(page.url()).not.toContain('Milena');
      expect(page.url()).not.toContain(ids[0]);
    } finally {
      for (const id of ids) await ukliditCekajici(page, id);
    }
  });
}

test('cizí potvrzení nevyřadí čekající návštěvu ani neohlásí úspěch', async ({ page }) => {
  const { id, radek, okno, url } = await otevritUzavreni(page);
  try {
    let pocet = 0;
    await page.route('**' + url + '/uzavrit', (route) => {
      pocet++;
      return route.fulfill({ json: {
        id: '00000000-0000-4000-8000-000000000001', stav: 'uzavreno', konec: new Date().toISOString(),
        zarizeni: '', anonymizovano: false,
      } });
    });
    await okno.getByRole('button', { name: 'Uzavřít návštěvu' }).click();
    await expect(page.getByText(/Centrum nepotvrdilo uzavření návštěvy/)).toBeVisible();
    await expect(page.getByText('Návštěva byla uzavřena.')).toHaveCount(0);
    await expect(radek).toBeVisible();
    expect((await cekarna(page)).some((n) => n.id === id)).toBe(true);
    expect(pocet).toBe(1);
  } finally { await ukliditCekajici(page, id); }
});

test('novější pozvánka zruší staré potvrzení a uzavření vyžaduje novou kontrolu', async ({ page }) => {
  const { id, radek, okno, url } = await otevritUzavreni(page);
  try {
    const { revize } = await (await page.request.post(url + '/rodic')).json();
    expect((await page.request.post(url + '/uzavrit', { data: { revize: null } })).status()).toBe(409);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(okno).toHaveCount(0);
    const kontrola = page.getByRole('dialog', { name: 'Zkontrolujte návštěvu' });
    await expect(kontrola).not.toContainText('Patricie');
    await expect(kontrola.getByRole('button', { name: 'Uzavřít návštěvu' })).toHaveCount(0);
    await expect(kontrola.getByRole('button', { name: 'Zkontrolovat čekárnu' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(radek).toContainText('Rodič má pozvánku');
    await radek.getByRole('button', { name: 'Uzavřít', exact: true }).click();
    const zapis = page.waitForRequest((r) => r.url().endsWith(url + '/uzavrit') && r.method() === 'POST');
    await okno.getByRole('button', { name: 'Uzavřít návštěvu' }).click();
    expect((await zapis).postDataJSON()).toEqual({ revize });
    await expect(page.getByText('Návštěva byla uzavřena.')).toBeVisible();
    await expect(radek).toHaveCount(0);
    expect((await cekarna(page)).some((n) => n.id === id)).toBe(false);
  } finally { await ukliditCekajici(page, id); }
});
