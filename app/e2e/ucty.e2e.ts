import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { ODDELENI, pripravit, SPRAVCE } from './pomocnici';

// Ani při chybě neukládat odpověď s dočasným heslem do stopy nebo snímku.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test.beforeAll(async () => { await pripravit(); });
test.beforeEach(async ({ page }) => {
  const { osobni_cislo, heslo } = SPRAVCE;
  const r = await page.request.post('/api/ucet/prihlasit', { data: { osobni_cislo, heslo } });
  expect(r.status()).toBe(200);
});

const cesta = '/nastaveni/uzivatele';
const jmeno = 'Zkušební Eva';
const noveCislo = () => 'U' + randomUUID().slice(0, 8);
const predani = (page: Page) => page.getByRole('dialog', { name: 'Dočasné heslo', exact: true });
const kod = (page: Page) => page.locator('code[aria-label="Dočasné heslo"]');

async function zalozit(page: Page) {
  const osobni_cislo = noveCislo();
  const r = await page.request.post('/api/uzivatele', { data: { jmeno, osobni_cislo, role: 'sestra', oddeleni: [ODDELENI] } });
  expect(r.status()).toBe(200);
  return { id: (await r.json()).uzivatel.id as string, cislo: osobni_cislo };
}

async function reset(page: Page, cislo: string) {
  await page.getByRole('button', { name: `Vystavit dočasné heslo: ${jmeno} (${cislo})`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vystavit dočasné heslo' });
  await expect(dialog).toContainText(cislo);
  await expect(dialog).toContainText('Původní heslo i PIN přestanou platit.');
  await expect(dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Vystavit dočasné heslo' }).click();
}

async function skryt(page: Page, stav: boolean) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, stav);
}

test('na úzké obrazovce správce zkontroluje příjemce a heslo zobrazí jen na vyžádání', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(cesta);
  await page.getByRole('button', { name: 'Přidat uživatele' }).click();
  const okno = page.getByRole('dialog', { name: 'Přidat uživatele' });
  const cislo = noveCislo();
  const pole = okno.getByLabel('Osobní číslo', { exact: true });
  await okno.getByLabel('Jméno a příjmení').fill(jmeno);
  await pole.fill('S'.repeat(31));
  await okno.getByRole('checkbox', { name: ODDELENI }).check();
  await okno.getByRole('button', { name: 'Vytvořit uživatele' }).click();
  await expect(pole).toHaveValue('S'.repeat(31));
  await expect(okno.getByRole('alert')).toContainText('2 až 30 znaků');
  await pole.fill(cislo);
  await okno.getByRole('button', { name: 'Vytvořit uživatele' }).click();
  const ok = predani(page);
  await expect(ok).toContainText(jmeno);
  await expect(ok).toContainText(cislo);
  await expect(ok.getByRole('button', { name: 'Zavřít' })).toBeFocused();
  await expect(ok.locator('code, input')).toHaveCount(0);
  await expect(ok.getByRole('button', { name: 'Kopírovat' })).toHaveCount(0);
  expect(await ok.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('overeni-prijemce-320.png'), animations: 'disabled' });
  const kontrola = page.waitForRequest((r) => r.method() === 'GET' && r.url().endsWith('/api/uzivatele'));
  await ok.getByRole('button', { name: 'Zobrazit heslo' }).click();
  expect((await kontrola).headers()['x-hugo-pohled']).toBeTruthy();
  await expect.poll(() => kod(page).evaluateAll((prvky) => prvky.length === 1 && prvky[0].textContent?.length === 12)).toBe(true);
  await expect(ok.getByRole('button', { name: 'Hotovo' })).toBeFocused();
  await skryt(page, true);
  await expect(kod(page)).toHaveCount(0);
  await skryt(page, false);
  const radek = page.getByRole('row').filter({ hasText: cislo });
  await expect(radek).toBeVisible();
  await expect(ok).toHaveCount(0);
  expect(await radek.evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
  await page.getByRole('searchbox', { name: 'Hledat uživatele' }).fill(cislo);
  await page.screenshot({ path: info.outputPath('ucet-320.png'), animations: 'disabled' });
});

test('u dvou jmenovkyň se po změně účtu nezobrazí dříve vystavené heslo', async ({ page }) => {
  const prvni = await zalozit(page);
  const druha = await zalozit(page);
  await page.goto(cesta);
  await reset(page, druha.cislo);
  const okno = predani(page);
  await expect(okno).toContainText(druha.cislo);
  await expect(okno).not.toContainText(prvni.cislo);
  // Zápis mezi vystavením a zobrazením hesla. Pro staršího klienta platí původní formát.
  const r = await page.request.put('/api/uzivatele/' + druha.id, { data: { jmeno: 'Zkušební Iva' } });
  expect(r.status()).toBe(200);
  await okno.getByRole('button', { name: 'Zobrazit heslo' }).click();
  await expect(page.getByText(/Účet se mezitím změnil\. Heslo nelze zobrazit/)).toBeVisible();
  await expect(okno).toHaveCount(0);
  await expect(kod(page)).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: druha.cislo })).toContainText('Zkušební Iva');
});

test('zavřený reset neotevře okno po pozdním potvrzení ani nevystaví druhé heslo', async ({ page }) => {
  const { cislo } = await zalozit(page);
  // Přenos může doběhnout i po požadavku na přerušení.
  await page.addInitScript(() => {
    const puvodni = window.fetch;
    window.fetch = (url, init) => typeof url === 'string' && url.endsWith('/reset-hesla')
      ? puvodni(url, { ...init, signal: undefined }) : puvodni(url, init);
  });
  let potvrdit!: () => void;
  let dokonceno!: () => void;
  let pocet = 0;
  const cekani = new Promise<void>((ok) => { potvrdit = ok; });
  const hotovo = new Promise<void>((ok) => { dokonceno = ok; });
  await page.route('**/api/uzivatele/*/reset-hesla', async (route) => {
    pocet++;
    const vysledek = await route.fetch();
    expect(vysledek.status()).toBe(200);
    dokonceno();
    await cekani;
    await route.fulfill({ response: vysledek });
  });
  await page.goto(cesta);
  await reset(page, cislo);
  await hotovo;
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Okno jste zavřeli před potvrzením/)).toBeVisible();
  const doruceno = page.waitForResponse(/\/reset-hesla$/);
  potvrdit();
  await (await doruceno).finished();
  await page.getByRole('searchbox', { name: 'Hledat uživatele' }).fill(cislo);
  await expect(page.getByRole('row').filter({ hasText: cislo })).toContainText('Čeká na změnu dočasného hesla');
  await expect(predani(page)).toHaveCount(0);
  await expect(kod(page)).toHaveCount(0);
  expect(pocet).toBe(1);
});

test('po probuzení za dvě minuty už správce heslo nezobrazí', async ({ page }) => {
  const { cislo } = await zalozit(page);
  const cas = Date.now();
  await page.clock.setFixedTime(new Date(cas));
  await page.goto(cesta);
  await reset(page, cislo);
  await expect(predani(page)).toBeVisible();
  await page.clock.setFixedTime(new Date(cas + 121_000));
  await predani(page).getByRole('button', { name: 'Zobrazit heslo' }).click();
  await expect(page.getByText(/Okno pro předání hesla se zavřelo/)).toBeVisible();
  await expect(predani(page)).toHaveCount(0);
  await expect(kod(page)).toHaveCount(0);
});

test('obnovení přístupu uživatele vyžaduje kontrolu role a oddělení', async ({ page }) => {
  const { cislo } = await zalozit(page);
  await page.goto(cesta);
  const radek = page.getByRole('row').filter({ hasText: cislo });
  await radek.getByRole('button', { name: /^Deaktivovat/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deaktivovat' }).click();
  await radek.getByRole('button', { name: /^Znovu aktivovat/ }).click();
  const dotaz = page.getByRole('dialog', { name: 'Znovu aktivovat uživatele' });
  await expect(dotaz).toContainText(cislo);
  await expect(dotaz).toContainText('Sestra');
  await expect(dotaz).toContainText(ODDELENI);
  await page.keyboard.press('Escape');
  await expect(radek).toContainText('Deaktivovaný');
  await radek.getByRole('button', { name: /^Znovu aktivovat/ }).click();
  await dotaz.getByRole('button', { name: 'Aktivovat', exact: true }).click();
  await expect(radek.getByRole('button', { name: /^Deaktivovat/ })).toBeVisible();
});

test('při návratu z předání se zaměří původní řádek po dokončení, Escape i změně okna', async ({ page }) => {
  const { cislo } = await zalozit(page);
  await page.goto(cesta);
  const tlacitko = page.getByRole('button', { name: `Vystavit dočasné heslo: ${jmeno} (${cislo})`, exact: true });
  for (const akce of ['hotovo', 'escape', 'okno']) {
    await reset(page, cislo);
    const okno = predani(page);
    await expect(okno).toBeVisible();
    const seznam = page.waitForResponse((r) => r.url().endsWith('/api/uzivatele') && r.request().method() === 'GET');
    if (akce === 'hotovo') {
      await okno.getByRole('button', { name: 'Zobrazit heslo' }).click();
      await okno.getByRole('button', { name: 'Hotovo' }).click();
    } else if (akce === 'escape') {
      await page.keyboard.press('Escape');
    } else {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    }
    await expect(okno).toHaveCount(0);
    await (await seznam).finished();
    await expect(tlacitko).toBeFocused();
    await expect(kod(page)).toHaveCount(0);
  }
});

test('zápis dokončený až po návratu do seznamu lze ověřit bez opakování', async ({ page }) => {
  const cislo = noveCislo();
  let povolit!: () => void;
  let zastavit!: () => void;
  const cekani = new Promise<void>((ok) => { povolit = ok; });
  const zachyceno = new Promise<void>((ok) => { zastavit = ok; });
  let pocet = 0;
  await page.addInitScript(() => {
    const puvodni = window.fetch;
    window.fetch = (url, init) => url === '/api/uzivatele' && init?.method === 'POST'
      ? puvodni(url, { ...init, signal: undefined }) : puvodni(url, init);
  });
  await page.route('**/api/uzivatele', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    pocet++;
    zastavit();
    await cekani;
    await route.continue();
  });
  await page.goto(cesta);
  const pridat = page.getByRole('button', { name: 'Přidat uživatele' });
  await pridat.click();
  const okno = page.getByRole('dialog', { name: 'Přidat uživatele' });
  await okno.getByLabel('Jméno a příjmení').fill(jmeno);
  await okno.getByLabel('Osobní číslo', { exact: true }).fill(cislo);
  await okno.getByRole('checkbox', { name: ODDELENI }).check();
  await okno.getByRole('button', { name: 'Vytvořit uživatele' }).click();
  await zachyceno;
  const cteni = page.waitForResponse((r) => r.url().endsWith('/api/uzivatele') && r.request().method() === 'GET');
  await okno.getByRole('button', { name: 'Zavřít' }).click();
  await (await cteni).finished();
  await expect(pridat).toBeFocused();
  const radek = page.getByRole('row').filter({ hasText: cislo });
  await expect(radek).toHaveCount(0);
  const zapis = page.waitForResponse((r) => r.url().endsWith('/api/uzivatele') && r.request().method() === 'POST');
  povolit();
  expect((await zapis).status()).toBe(200);
  await page.getByRole('button', { name: 'Načíst seznam znovu' }).click();
  await expect(radek).toContainText('Čeká na změnu dočasného hesla');
  await expect(predani(page)).toHaveCount(0);
  expect(pocet).toBe(1);
});
