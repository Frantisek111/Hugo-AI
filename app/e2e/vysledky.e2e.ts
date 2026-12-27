import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Vysledky } from '../src/shared/vysetreni';
import { ODDELENI, prihlasitUI, pripravit, SESTRA, SPRAVCE } from './pomocnici';

let medvidek: string;
test.beforeAll(async () => {
  ({ medvidek } = await pripravit());
});

test.beforeEach(async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
});

test('stažení se spustí až po potvrzení a dodrží oddělení i typ vyšetření', async ({ page }) => {
  const cesta = `/api/zarizeni/${medvidek}`;
  const vydani = await page.request.post(cesta + '/vydat', { data: { jmeno: 'Zkušební Ema', vek: '7', vysetreni: 'ekg', zacit: false } });
  expect(vydani.ok()).toBe(true);
  const stav = await (await page.request.get('/api/stav')).json();
  const navsteva = stav.navstevy[medvidek].id;
  expect((await page.request.post(cesta + '/vratit', { data: { navsteva } })).ok()).toBe(true);

  const exporty: URL[] = [];
  const pohledy: (string | undefined)[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/vysledky' && url.searchParams.get('format') === 'csv') {
      exporty.push(url);
      pohledy.push(r.headers()['x-hugo-pohled']);
    }
  });
  await page.goto('/vysledky?obdobi=vse&vysetreni=ekg');
  const stahnout = page.getByRole('button', { name: 'Stáhnout CSV' });
  const dialog = page.getByRole('dialog', { name: /Stáhnout výsledky/ });
  await stahnout.click();
  await expect(dialog).toContainText('jména, věk dětí a text předání');
  await expect(dialog).toContainText(ODDELENI);
  await expect(dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(stahnout).toBeFocused();
  expect(exporty).toHaveLength(0);

  await stahnout.click();
  const soubor = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
  const csv = await soubor;
  expect(csv.suggestedFilename()).toBe('vysledky.csv');
  expect(await readFile(await csv.path(), 'utf8')).toContain(`;Zkušební Ema, 7 let;EKG;${ODDELENI};`);
  expect(exporty).toHaveLength(1);
  expect(stav.revize_pohledu).toBeTruthy();
  expect(pohledy).toEqual([stav.revize_pohledu]);
  expect(Object.fromEntries(exporty[0].searchParams)).toEqual({ obdobi: 'vse', vysetreni: 'ekg', oddeleni: ODDELENI, format: 'csv' });
});

test('úzká obrazovka rozliší nulu i neúplná měření a při chybě skryje stará data', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const odpoved: Vysledky = {
    obdobi: 'tyden', pocet_vysetreni: 4, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
    snizeni_body: null, snizeni_procent: null,
    radky: [0, 1, 2, null].map((pred, i) => ({
      navsteva: String(i), pred, po: null, popisek: 'Zkušební návštěva ' + i,
      cas: '2026-03-01T10:00:00Z', oddeleni: ODDELENI, jazyk: 'cs', vysetreni: 'odber', souhrn: null,
    })),
  };
  let chyba = false;
  await page.route('**/api/vysledky*', (route) => {
    const csv = new URL(route.request().url()).searchParams.get('format') === 'csv';
    return chyba || csv
      ? route.fulfill({ status: 500, json: { chyba: 'TypeError: test' } })
      : route.fulfill({ json: odpoved });
  });
  await page.goto('/vysledky');
  await expect(page.getByRole('region', { name: 'Souhrn období' })).toContainText('Nelze porovnat');
  await expect(page.getByRole('img', { name: /Zkušební návštěva 0.*před 0, po nezměřeno/ })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const stahnout = page.getByRole('button', { name: 'Stáhnout CSV' });
  let stazeno = false;
  page.on('download', () => { stazeno = true; });
  await stahnout.click();
  await page.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
  await expect(page.getByRole('dialog')).toContainText('Centrum nemohlo připravit soubor');
  await page.keyboard.press('Escape');
  expect(stazeno).toBe(false);
  await stahnout.click();
  chyba = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Výsledky se nenačetly')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(stahnout).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Zkušební návštěva|TypeError/);
  chyba = false;
  await page.getByRole('button', { name: 'Zkusit znovu' }).click();
  await expect(stahnout).toBeVisible();
});

test('opožděná odpověď nepřepíše nové období a zamčení zastaví rozpracované stahování', async ({ page }) => {
  // I prostředník, který nedokončený dotaz nezruší, smí vrátit jen starý, nepoužitelný výsledek.
  await page.addInitScript(() => {
    const puvodni = window.fetch;
    window.fetch = (url, init) => typeof url === 'string' && url.startsWith('/api/vysledky?obdobi=tyden')
      ? puvodni(url, { ...init, signal: undefined }) : puvodni(url, init);
  });
  let vratitTyden!: () => void;
  let vratitCsv!: () => void;
  const tyden = new Promise<void>((hotovo) => { vratitTyden = hotovo; });
  const csv = new Promise<void>((hotovo) => { vratitCsv = hotovo; });
  const stazene: string[] = [];
  page.on('download', (d) => stazene.push(d.suggestedFilename()));
  await page.route('**/api/vysledky*', async (route) => {
    const param = new URL(route.request().url()).searchParams;
    if (param.get('format') === 'csv') {
      await csv;
      return route.fulfill({ contentType: 'text/csv', headers: { 'Content-Disposition': 'attachment; filename="vysledky.csv"' }, body: 'Dítě;Čas\r\nZkušební řádek;10:00\r\n' });
    }
    const obdobi = param.get('obdobi') === 'den' ? 'den' : 'tyden';
    if (obdobi === 'tyden') await tyden;
    const data: Vysledky = {
      obdobi, pocet_vysetreni: 1, pocet_s_merenim: 1, prumer_pred: 0, prumer_po: 2,
      snizeni_body: -2, snizeni_procent: null,
      radky: [{
        navsteva: 'n1', pred: 0, po: 2, popisek: obdobi === 'den' ? 'Dnešní návštěva' : 'Předchozí výběr',
        cas: '2026-03-01T10:00:00Z', oddeleni: ODDELENI, jazyk: 'cs', vysetreni: 'odber', souhrn: null,
      }],
    };
    return route.fulfill({ json: data });
  });
  const nacitani = page.waitForRequest(/\/api\/vysledky\?obdobi=tyden/);
  await page.goto('/vysledky');
  await nacitani;
  await page.getByText('Dnes', { exact: true }).click();
  await expect(page.getByRole('table')).toContainText('Dnešní návštěva');
  const stara = page.waitForResponse(/\/api\/vysledky\?obdobi=tyden/);
  vratitTyden();
  await stara;
  await expect(page.getByRole('table')).not.toContainText('Předchozí výběr');
  await page.getByRole('button', { name: 'Stáhnout CSV' }).click();
  const cekani = page.waitForRequest(/format=csv/);
  await page.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
  await cekani;
  expect((await page.request.post('/api/ucet/zamknout')).ok()).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('dialog', { name: 'Obrazovka je zamčená' })).toBeVisible();
  vratitCsv();
  await expect(page.locator('body')).not.toContainText(/Dnešní návštěva|Předchozí výběr|Potvrdit a stáhnout/);
  expect(stazene).toEqual([]);
});

test('při přepnutí účtu během přenosu nevydá soubor předchozí sestry', async ({ page }) => {
  const cesta = `/api/zarizeni/${medvidek}`;
  const vydani = await page.request.post(cesta + '/vydat', { data: { jmeno: 'Zkušební Ada', vek: '9', vysetreni: 'ekg', zacit: false } });
  expect(vydani.ok()).toBe(true);
  const stav = await (await page.request.get('/api/stav')).json();
  const navsteva = stav.navstevy[medvidek].id;
  expect((await page.request.post(cesta + '/vratit', { data: { navsteva } })).ok()).toBe(true);

  const stazene: string[] = [];
  page.on('download', (d) => stazene.push(d.suggestedFilename()));
  await page.route('**/api/vysledky*', async (route) => {
    if (!route.request().url().includes('format=csv')) return route.continue();
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('Zkušební Ada');
    const { osobni_cislo, heslo } = SPRAVCE;
    const ucet = await page.request.post('/api/ucet/prihlasit', { data: { osobni_cislo, heslo } });
    expect(ucet.ok()).toBe(true);
    await route.fulfill({ response });
  });

  await page.goto('/vysledky?obdobi=vse&vysetreni=ekg');
  await page.getByRole('button', { name: 'Stáhnout CSV' }).click();
  await page.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
  await expect(page.getByRole('button', { name: SPRAVCE.jmeno })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(stazene).toEqual([]);
});

test('neúplný přehled z nemocnice má vlastní obnovu i při prázdném místním výběru', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.route('**/api/vysledky*', (r) => r.fulfill({ json: {
    obdobi: 'tyden', pocet_vysetreni: 0, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
    snizeni_body: null, snizeni_procent: null, radky: [],
  } }));
  let stav = 0;
  await page.route('**/api/iris/ucinek', (r) => {
    if (!stav) return r.fulfill({ status: 502, json: { chyba: 'Nezobrazovat interní podrobnosti' } });
    return r.fulfill({ json: {
      zdroj: 'fhir', deti: stav === 1 ? 3 : 2, vyresene_prosby: 4, podle_vysetreni: [
        { vysetreni: 'ekg', pocet: 1, prumer_pred: 4, prumer_po: 0 },
        { vysetreni: 'uzv', pocet: 1, prumer_pred: 1, prumer_po: 1 },
      ],
    } });
  });
  await page.goto('/vysledky');
  const chyba = page.getByRole('alert').filter({ hasText: 'Přehled z IRIS není dostupný' });
  const znovu = chyba.getByRole('button', { name: 'Načíst přehled znovu' });
  const prehled = page.getByRole('region', { name: /Přehled z IRIS podle druhu vyšetření/ });
  await expect(chyba).toContainText('Nepodařilo se načíst úplné výsledky');
  await expect(chyba).not.toContainText('Nezobrazovat interní');
  await expect(page.getByRole('heading', { name: 'Tomuto výběru neodpovídá žádné vyšetření' })).toBeVisible();
  stav = 1;
  await znovu.click();
  await expect(chyba).toContainText('nelze ověřit');
  await expect(prehled).toHaveCount(0);
  stav = 2;
  await znovu.click();
  await expect(chyba).toHaveCount(0);
  await expect(prehled).toBeVisible();
  await expect(prehled.locator('dd')).toHaveText(['2', '2,5', '0,5', '4']);
  expect(await prehled.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});
