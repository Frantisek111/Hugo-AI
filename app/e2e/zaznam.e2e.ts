import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type Request } from '@playwright/test';
import { pripravit, SPRAVCE } from './pomocnici';

const cesta = '/nastaveni/zaznam';
const zaznam = '**/api/zaznam-cinnosti*';
const radek = {
  cas: '2026-03-16T08:13:59.000Z', uzivatel: { id: 'zkouska', jmeno: 'Zkušební správce' },
  akce: 'jdu_tam', popis: 'Zkušební převzetí', zarizeni: 'hugo-01', reakce_s: 18,
};
const stahnout = (page: Page) => page.getByRole('button', { name: 'Stáhnout CSV', exact: true });
const potvrzeni = (page: Page) => page.getByRole('dialog', { name: 'Stáhnout záznam činností' });

test.beforeAll(async () => { await pripravit(); });

async function prihlasit(page: Page) {
  const { osobni_cislo, heslo } = SPRAVCE;
  const r = await page.request.post('/api/ucet/prihlasit', { data: { osobni_cislo, heslo } });
  expect(r.status()).toBe(200);
  return await r.json() as { uzivatel: { id: string }; revize_pohledu: string };
}

async function skryt(page: Page, skryto: boolean) {
  await page.evaluate((stav) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: stav });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: stav ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, skryto);
}

test('potvrzení klávesnicí stáhne jen vybrané období a uživatele s aktuálním pohledem', async ({ page }, info) => {
  const { uzivatel, revize_pohledu } = await prihlasit(page);
  const exporty: Request[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/zaznam-cinnosti' && url.searchParams.get('format') === 'csv') exporty.push(r);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(cesta);
  await page.getByLabel('Od data').fill('1. 1. 2020');
  await page.getByLabel('Do data').fill('31122099');
  await page.getByLabel('Uživatel', { exact: true }).selectOption(uzivatel.id);
  await expect(page.getByRole('table')).toContainText(SPRAVCE.jmeno);
  await page.screenshot({ path: info.outputPath('zaznam-desktop.png') });

  const dialog = potvrzeni(page);
  await stahnout(page).press('Enter');
  await expect(dialog).toContainText(/2020.*2099/);
  await expect(dialog).toContainText(SPRAVCE.jmeno);
  await expect(dialog).toContainText('Počet načtených záznamů');
  await expect(dialog).toContainText('jména zaměstnanců');
  await expect(dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(stahnout(page)).toBeFocused();
  expect(exporty).toHaveLength(0);

  await page.keyboard.press('Enter');
  const cekani = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Potvrdit a stáhnout' }).press('Enter');
  const csv = await cekani;
  expect(csv.suggestedFilename()).toBe('zaznam-cinnosti.csv');
  const obsah = await readFile(await csv.path(), 'utf8');
  expect(obsah).toContain('Čas;Uživatel;Akce;Popis;Medvídek;Reakce (s)');
  expect(obsah).toContain(';' + SPRAVCE.jmeno + ';prihlaseni;');
  expect(exporty).toHaveLength(1);
  expect(Object.fromEntries(new URL(exporty[0].url()).searchParams)).toEqual({
    od: '2020-01-01', do: '2099-12-31', uzivatel: uzivatel.id, format: 'csv',
  });
  expect(await exporty[0].headerValue('X-Hugo-Pohled') === revize_pohledu).toBe(true);
});

test('změna výběru zahodí opožděné řádky a obrácené období nenačte nic', async ({ page }) => {
  await prihlasit(page);
  let uvolnit!: () => void;
  const cekani = new Promise<void>((resolve) => { uvolnit = resolve; });
  const dotazy: string[] = [];
  await page.route(zaznam, async (r) => {
    const url = new URL(r.request().url());
    dotazy.push(url.search);
    if (url.searchParams.get('od') === '2026-03-01') {
      await cekani;
      return r.fulfill({ json: [{ ...radek, popis: 'Opožděný záznam' }] });
    }
    return r.fulfill({ json: url.search ? [] : [radek] });
  });
  await page.goto(cesta);
  await expect(page.getByRole('table')).toContainText(radek.popis);
  const dotaz = page.waitForRequest(/zaznam-cinnosti\?od=2026-03-01/);
  await page.getByLabel('Od data').fill('1. 3. 2026');
  await dotaz;
  await expect(page.getByText('Načítám záznam činností…')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(radek.uzivatel.jmeno);
  await expect(stahnout(page)).toHaveCount(0);
  // Rozpracované datum a neplatný den nesmějí znovu načíst libovolné období.
  const od = page.getByLabel('Od data');
  for (const datum of ['1. 3. 20', '31022026', ' ']) {
    await od.fill(datum);
    await expect(od).toHaveAccessibleDescription('Doplňte platné datum.');
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(stahnout(page)).toHaveCount(0);
  }
  await od.fill('01032026');
  await page.getByLabel('Do data').fill('28. 2. 2026');
  await expect(page.getByText('Konec období nesmí být před začátkem.')).toBeVisible();
  const pocet = dotazy.length;
  uvolnit();
  await expect(stahnout(page)).toHaveCount(0);
  await page.getByLabel('Od data').fill('01022026');
  await expect(page.getByText('Žádné záznamy')).toBeVisible();
  // StrictMode může první požadavek při připojení nové tabulky zrušit a zopakovat.
  expect([...new Set(dotazy)]).toEqual(['', '?od=2026-03-01', '?od=2026-02-01&do=2026-02-28']);
  expect(dotazy.slice(pocet)).not.toContain('');
  await expect(page.locator('body')).not.toContainText('Opožděný záznam');
  await expect(stahnout(page)).toHaveCount(0);
});

test('změna uživatele zavře potvrzení a odpověď pro jiného pracovníka nezobrazí', async ({ page }) => {
  const { uzivatel } = await prihlasit(page);
  const dotazy: string[] = [];
  await page.route(zaznam, (r) => {
    dotazy.push(new URL(r.request().url()).search);
    return r.fulfill({ json: [radek] });
  });
  await page.goto(cesta);
  await stahnout(page).click();
  await expect(potvrzeni(page)).toBeVisible();
  // Simulace programové změny výběru pod otevřeným dialogem.
  await page.getByLabel('Uživatel', { exact: true }).evaluate((pole: HTMLSelectElement, id) => {
    pole.value = id;
    pole.dispatchEvent(new Event('change', { bubbles: true }));
  }, uzivatel.id);
  await expect(page.getByText('Centrum vrátilo neúplný seznam. Načtěte ho znovu.')).toBeVisible();
  await expect(potvrzeni(page)).toBeHidden();
  await expect(stahnout(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(radek.uzivatel.jmeno);
  expect([...new Set(dotazy)]).toEqual(['', '?uzivatel=' + uzivatel.id]);
});

test('na úzké obrazovce vysvětlí limit, po skrytí a zamčení smaže řádky i potvrzení', async ({ page }, info) => {
  await prihlasit(page);
  await page.setViewportSize({ width: 320, height: 760 });
  let poNavratu = false;
  await page.route(zaznam, (r) => r.fulfill({ json: poNavratu
    ? [{ ...radek, popis: 'Nový záznam' }] : Array(5000).fill(radek) }));
  await page.goto(cesta);
  const omezeni = /nejvýše 5\s?000 nejnovějších záznamů/;
  await expect(page.getByText(omezeni)).toBeVisible();
  await expect(page.getByText(/Zobrazeno 100 z 5\s?000/)).toBeVisible();
  const bunka = page.getByRole('table').getByRole('cell').first();
  await expect(bunka).toContainText(radek.popis);
  await expect(bunka).toContainText('Reakce za 18 s');
  await bunka.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('zaznam-telefon.png') });
  await stahnout(page).click();
  await expect(potvrzeni(page)).toContainText(omezeni);
  await skryt(page, true);
  await expect(page.locator('body')).not.toContainText(/Zkušební správce|Zkušební převzetí|Potvrdit a stáhnout/);
  await expect(page.getByLabel('Uživatel', { exact: true })).toHaveCount(0);
  poNavratu = true;
  await skryt(page, false);
  await expect(page.getByRole('table')).toContainText('Nový záznam');
  await expect(page.locator('body')).not.toContainText(radek.popis);
  await expect(potvrzeni(page)).toBeHidden();
  await stahnout(page).click();
  await expect(potvrzeni(page)).toBeVisible();
  expect((await page.request.post('/api/ucet/zamknout')).ok()).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('dialog', { name: 'Obrazovka je zamčená' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Zkušební správce|Nový záznam|Potvrdit a stáhnout/);
});

test('po vypršení času je stažení dostupné až po úspěšném opakování', async ({ page }) => {
  await prihlasit(page);
  let cekat = true;
  await page.route(zaznam, (r) => {
    if (!cekat) return r.fulfill({ json: [radek] });
  });
  await page.goto(cesta);
  await expect(page.getByText(/Centrum do 10 sekund neodpovědělo/)).toBeVisible({ timeout: 20_000 });
  await expect(stahnout(page)).toHaveCount(0);
  cekat = false;
  await page.getByRole('button', { name: 'Zkusit znovu' }).click();
  await expect(page.getByRole('table')).toContainText(radek.popis);
  await expect(stahnout(page)).toBeEnabled();
});
