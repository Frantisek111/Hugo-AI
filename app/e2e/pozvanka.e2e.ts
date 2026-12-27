import { expect, test, type Page } from '@playwright/test';
import { ODDELENI, SESTRA, pripravit, prihlasitUI, rodic } from './pomocnici';

test.beforeAll(async () => { await pripravit(); });

async function navsteva(page: Page) {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const r = await page.request.post('/api/navstevy', {
    data: { jmeno: 'Tereza', vek: '9', oddeleni: ODDELENI, vysetreni: 'odber' },
  });
  const { id } = await r.json();
  await page.goto('/navstevy');
  const otevrit = page.locator('li').filter({ has: page.getByRole('heading', { name: /Tereza/ }) })
    .getByRole('button', { name: 'Pozvat rodiče' });
  await expect(otevrit).toBeVisible();
  const okno = page.getByRole('dialog', { name: 'Pozvat rodiče' });
  return { otevrit, okno, url: '/api/navstevy/' + id, kod: okno.getByText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/) };
}

test('první kód vidí sestra jednou, nahrazení i ukončení přístupu vyžadují potvrzení', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  const { otevrit, url, kod, okno } = await navsteva(page);
  try {
    await otevrit.click();
    await expect(okno).toContainText('Tereza, 9 let');
    const puvodni = await kod.innerText();
    await expect(okno.getByText(new URL(rodic).origin, { exact: true })).toBeVisible();
    await expect(okno.getByRole('img', { name: /QR kód/ })).toBeVisible();
    expect(await okno.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const { token } = await (await page.request.post(rodic + '/pripojit', { data: { kod: puvodni } })).json();
    const headers = { authorization: 'Bearer ' + token };
    await okno.getByRole('button', { name: 'Zavřít' }).click();
    await expect(okno).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage]))).not.toContain(puvodni.replace('-', ''));
    await otevrit.click();
    await expect(kod).toHaveCount(0);
    await expect(okno.getByText(new URL(rodic).origin, { exact: true })).toHaveCount(0);
    await okno.getByRole('button', { name: 'Nový kód' }).click();
    await expect(okno.getByRole('button', { name: 'Ponechat přístup' })).toBeFocused();
    await page.keyboard.press('Enter');
    expect((await page.request.get(rodic + '/navsteva', { headers })).status()).toBe(200);
    await okno.getByRole('button', { name: 'Nový kód' }).click();
    await okno.getByRole('button', { name: 'Nahradit kód' }).click();
    await expect(kod).toBeVisible();
    expect(await kod.innerText()).not.toBe(puvodni);
    expect((await page.request.get(rodic + '/navsteva', { headers })).status()).toBe(401);
    const novyKod = await kod.innerText();
    await okno.getByRole('button', { name: 'Zneplatnit' }).click();
    await expect(okno.getByRole('button', { name: 'Ponechat přístup' })).toBeFocused();
    await okno.getByRole('button', { name: 'Odebrat přístup' }).click();
    await expect(okno.getByRole('status')).toContainText('Přístup rodiče skončil');
    expect((await page.request.post(rodic + '/pripojit', { data: { kod: novyKod } })).status()).toBe(404);
  } finally {
    await page.request.post(url + '/uzavrit');
  }
});

test('starší potvrzení nemůže nahradit ani zrušit novější kód jiné stanice', async ({ page }) => {
  const { otevrit, okno, url, kod } = await navsteva(page);
  try {
    const cesta = url + '/rodic';
    const prvni = page.waitForResponse((r) => r.url().endsWith(cesta) && r.request().method() === 'POST');
    await otevrit.click();
    const { revize } = await (await prvni).json();
    await expect(kod).toBeVisible();
    await okno.getByRole('button', { name: 'Zneplatnit' }).click();
    const nova = await page.request.post(cesta, { data: { revize } });
    expect(nova.status()).toBe(200);
    expect((await page.request.post(cesta, { data: { revize } })).status()).toBe(409);
    expect((await page.request.delete(cesta, { data: { revize } })).status()).toBe(409);
    expect((await page.request.post(cesta)).status()).toBe(409);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(okno.getByRole('alert')).toContainText('mezitím změnil');
    await expect(okno.getByRole('button', { name: 'Odebrat přístup' })).toHaveCount(0);
    await expect(kod).toHaveCount(0);
    expect((await page.request.post(rodic + '/pripojit', { data: { kod: (await nova.json()).kod } })).status()).toBe(200);
    await page.keyboard.press('Escape');
    await expect(otevrit).toBeFocused();
  } finally {
    await page.request.post(url + '/uzavrit');
  }
});

test('výpadek čekárny skryje otevřený kód i při běžícím živém spojení', async ({ page }) => {
  const { otevrit, url, kod, okno } = await navsteva(page);
  try {
    await otevrit.click();
    await expect(kod).toBeVisible();
    await expect(okno.getByRole('img')).toBeVisible();
    const dotaz = '**/api/navstevy?stav=ceka';
    await page.route(dotaz, (r) => r.fulfill({ status: 503, json: { chyba: 'Čekárna je dočasně nedostupná.' } }));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(okno.getByRole('alert')).toContainText('návštěvu se nepodařilo ověřit');
    await expect(kod).toHaveCount(0);
    await expect(okno.getByRole('img')).toHaveCount(0);
    await expect(okno.getByRole('button', { name: /Nový kód|Zneplatnit/ })).toHaveCount(0);
    await page.unroute(dotaz);
    await okno.getByRole('button', { name: 'Zkusit znovu' }).click();
    await expect(okno.getByRole('button', { name: 'Nový kód' })).toBeVisible();
    await expect(kod).toHaveCount(0);
    await expect(okno.getByRole('img')).toHaveCount(0);
  } finally {
    await page.request.post(url + '/uzavrit');
  }
});
