/** Předání medvídka ve dvou oknech, s izolovanými účty a bez údajů skutečných dětí. */
import { expect, test } from '@playwright/test';
import { MEDVIDEK, SESTRA, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

test('zámek z jiné karty zruší i otevřené formuláře a potvrzení', async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  await page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev }).click();
  const jmeno = page.getByLabel('Křestní jméno dítěte');
  await jmeno.fill('Kristýnka');
  const druha = await page.context().newPage();
  await druha.goto('/');
  await druha.getByRole('button', { name: SESTRA.jmeno }).click();
  await druha.getByRole('menuitem', { name: 'Zamknout obrazovku' }).click();
  await expect(druha.getByRole('dialog', { name: 'Obrazovka je zamčená' })).toBeVisible();
  await druha.close();
  await page.bringToFront();
  const zamek = page.getByRole('dialog', { name: 'Obrazovka je zamčená' });
  await expect(zamek).toBeVisible();
  await expect(page.locator('#aplikace > *')).toHaveCount(0);
  await expect(zamek.getByLabel('Heslo', { exact: true })).toBeVisible();
  await expect(jmeno).toHaveCount(0);
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('input'), (pole) => pole.value))).not.toContain('Kristýnka');
  await zamek.getByLabel('Heslo', { exact: true }).fill(SESTRA.heslo);
  await zamek.getByRole('button', { name: 'Odemknout', exact: true }).click();
  await expect(zamek).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('zastaralé potvrzení neodpojí nové dítě na stejném medvídkovi', async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const url = '/api/zarizeni/' + id;
  const vydat = async (jmeno: string) => {
    const r = await page.request.post(url + '/vydat', { data: { jmeno, vek: '7', vysetreni: 'odber', zacit: false } });
    expect(r.status(), await r.text()).toBe(200);
    return (await (await page.request.get('/api/stav')).json()).navstevy[id].id as string;
  };
  let aktivni = await vydat('Martina');
  try {
    await page.locator('article').filter({ hasText: 'Martina' }).getByRole('button', { name: 'Odepnout pacienta' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Martina');
    const puvodni = aktivni;
    expect((await page.request.post(url + '/vratit', { data: { navsteva: puvodni } })).ok()).toBe(true);
    aktivni = await vydat('Vojtěch');
    await expect(dialog).toContainText('Návštěva se mezitím změnila');
    await expect(dialog).not.toContainText('Martina');
    await expect(dialog.getByRole('button', { name: /smazat údaje/ })).toBeDisabled();
    expect((await page.request.post(url + '/vratit', { data: { navsteva: puvodni } })).status()).toBe(409);
    expect((await (await page.request.get('/api/stav')).json()).navstevy[id].id).toBe(aktivni);
  } finally {
    await page.request.post(url + '/vratit', { data: { navsteva: aktivni } });
  }
});

test('rozepsaná zpráva nepřejde na další návštěvu stejnojmenného dítěte', async ({ page, browser }) => {
  await prihlasitUI(page, SESTRA);
  const druha = await browser.newPage();
  const url = '/api/zarizeni/' + id;
  let aktivni: string | null = null;
  const vydat = async () => {
    const r = await druha.request.post(url + '/vydat', { data: { jmeno: 'Tereza', vek: '9', vysetreni: 'odber', zacit: false } });
    expect(r.status(), await r.text()).toBe(200);
    aktivni = (await (await druha.request.get('/api/stav')).json()).navstevy[id].id as string;
    return aktivni;
  };
  try {
    await prihlasitUI(druha, SPRAVCE);
    await expect(druha.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
    const puvodni = await vydat();
    await page.bringToFront();
    const otevrit = page.locator('article').filter({ hasText: 'Tereza' }).getByRole('button', { name: /Říct dítěti/ });
    await otevrit.click();
    const dialog = page.getByRole('dialog');
    const pole = dialog.getByLabel('Zpráva pro dítě');
    await pole.fill('Pohádku o louce si dočteme doma.');
    await expect(dialog.getByRole('button', { name: 'Poslat medvídkovi' })).toBeEnabled();

    expect((await druha.request.post(url + '/vratit', { data: { navsteva: puvodni } })).ok()).toBe(true);
    expect(await vydat()).not.toBe(puvodni);
    await expect(dialog).toContainText('Návštěva se mezitím změnila');
    await expect(pole).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Poslat medvídkovi' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Zavřít', exact: true }).last().click();
    await otevrit.click();
    await expect(pole).toHaveValue('');
    const zpozdena = await page.request.post(url + '/rict', { data: { text: 'Tuto větu nečti.', hlas: 'hugo', navsteva: puvodni } });
    expect(zpozdena.status()).toBe(409);
    expect((await zpozdena.json()).chyba).toContain('Návštěva se mezitím změnila');
  } finally {
    if (aktivni) await druha.request.post(url + '/vratit', { data: { navsteva: aktivni } });
    await druha.close();
  }
});
