import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Settings, Snapshot } from '../src/shared/schema';
import { ODDELENI, prihlasitUI, pripravit, SPRAVCE } from './pomocnici';

test.beforeAll(async () => { await pripravit(); });
test.beforeEach(async ({ page }) => {
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
});

async function nastaveni(page: Page) {
  const stav: Snapshot = await (await page.request.get('/api/stav')).json();
  return stav.nastaveni;
}

async function zapsat(page: Page, data: Partial<Settings>) {
  const odpoved = await page.request.put('/api/nastaveni', { data });
  expect(odpoved.ok()).toBe(true);
}

async function snimek(page: Page, cil: Locator, nazev: string) {
  if (!process.env.E2E_SHOTS) return;
  await cil.evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
    const horni = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    window.scrollBy(0, Math.min(0, el.getBoundingClientRect().top - horni - 8));
  });
  await page.screenshot({ path: join(process.env.E2E_SHOTS, nazev + '.png'), animations: 'disabled' });
}

const bezPreteceni = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test('výchozí hodnoty uchovají vyšetření i hlasitost a nepřevezmou údaje dítěte', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { vychozi } = await nastaveni(page);
  try {
    // Testovací Centrum bez produkčního režimu přijme i starší nastavení.
    await zapsat(page, { vychozi: { ...vychozi, CHILD_NAME: 'Zkušební Jitka', CHILD_AGE: '9' } });
    await page.goto('/nastaveni');
    const sekce = page.getByRole('region', { name: 'Výchozí nastavení medvídků' });
    const ulozit = sekce.getByRole('button', { name: /Uložit změny/ });
    await expect(sekce).toContainText('Starší nastavení obsahuje údaje dítěte');
    await expect(sekce).not.toContainText('Zkušební Jitka');
    await sekce.getByRole('textbox', { name: 'Hlasitost', exact: true }).fill('62');
    const rychlost = sekce.getByRole('textbox', { name: 'Rychlost řeči', exact: true });
    await rychlost.fill('1,5');
    await expect(ulozit).toBeDisabled();
    await expect(rychlost).toHaveAttribute('aria-invalid', 'true');
    await rychlost.fill('1,1');
    await sekce.getByRole('tab', { name: /Hlavní/ }).press('ArrowRight');
    const vysetreni = sekce.getByRole('combobox', { name: 'Vyšetření' });
    await expect(sekce.getByRole('tab', { name: 'Vyšetření' })).toBeFocused();
    await expect(sekce.getByRole('textbox')).toHaveCount(0);
    await vysetreni.selectOption({ label: 'EKG' });
    for (const tab of await sekce.getByRole('tab').all()) {
      await tab.click();
      await expect(sekce.getByLabel(/Jméno dítěte|Věk dítěte/)).toHaveCount(0);
      await expect(sekce.locator('input[value="Zkušební Jitka"]')).toHaveCount(0);
    }
    await sekce.getByRole('tab', { name: /Vyšetření/ }).click();
    const odeslano = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/nastaveni'));
    await ulozit.click();
    const nove = { ...vychozi, CHILD_NAME: '', CHILD_AGE: '', DEFAULT_VOLUME: 62, VOICE_SPEED: 1.1, PROCEDURE: 'ekg' };
    const req = await odeslano;
    expect(req.postDataJSON()).toEqual({ vychozi: nove });
    expect(JSON.parse(req.headers()['x-hugo-nastaveni'])).toEqual({ vychozi: expect.stringMatching(/^[0-9a-f]{64}$/) });
    await expect(sekce).not.toContainText(/Neuložené změny|Čekáme na odpověď|Uložení není ověřené/);
    expect((await nastaveni(page)).vychozi).toEqual(nove);
    await expect(vysetreni.locator('option:checked')).toHaveText('EKG');
    await page.reload();
    await sekce.getByRole('tab', { name: 'Vyšetření' }).click();
    await expect(vysetreni.locator('option:checked')).toHaveText('EKG');
    await snimek(page, sekce, 'vychozi-pocitac');
    await page.setViewportSize({ width: 320, height: 800 });
    await bezPreteceni(page);
    await snimek(page, sekce, 'vychozi-telefon');
  } finally {
    await zapsat(page, { vychozi });
  }
});

test('oddělení s medvídkem nelze změnit, po souběžném přiřazení lze návrh opravit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const { oddeleni } = await nastaveni(page);
  const puvodni = 'Zkušební ordinace';
  const novy = 'Zkušební příjem';
  let id = '';
  try {
    await zapsat(page, { oddeleni: [...oddeleni, puvodni] });
    await page.goto('/nastaveni');
    const sekce = page.getByRole('region', { name: 'Oddělení', exact: true });
    const radky = sekce.getByRole('textbox');
    const ulozit = sekce.getByRole('button', { name: /Uložit změny/ });
    const pridat = sekce.getByRole('button', { name: 'Přidat oddělení' });
    const obsazene = radky.nth(oddeleni.indexOf(ODDELENI));
    await expect(obsazene).not.toBeEditable();
    expect(await obsazene.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await expect(obsazene).toHaveAccessibleDescription(/přesuňte všechny medvídky/);
    await expect(sekce.getByRole('button', { name: 'Odebrat oddělení ' + ODDELENI })).toBeDisabled();
    await snimek(page, sekce, 'oddeleni-telefon');
    await pridat.tap();
    await expect(radky.last()).toBeFocused();
    await radky.last().fill('  ' + puvodni + ' ');
    await expect(ulozit).toBeDisabled();
    await expect(radky.last()).toHaveAttribute('aria-invalid', 'true');
    await radky.last().fill(novy);
    await radky.nth(oddeleni.length).fill('Nová ordinace');

    // Jiný správce mezitím přiřadí i odpojeného medvídka. Odpověď 409 vrátí skutečný server.
    await page.route('**/api/nastaveni', async (route) => {
      const r = await page.request.post('/api/zarizeni', { data: { nazev: 'Zkušební Hugo', oddeleni: puvodni } });
      id = (await r.json()).id;
      await route.continue();
    }, { times: 1 });
    const ulozeni = page.waitForResponse('**/api/nastaveni');
    await ulozit.click();
    expect((await ulozeni).status()).toBe(409);
    await expect(sekce.getByRole('alert')).toContainText('medvíd');
    await expect(sekce.getByRole('alert')).toContainText('Rozpracované změny zůstaly ve formuláři');
    await expect(radky.last()).toHaveValue(novy);
    await expect(radky.nth(oddeleni.length)).toHaveValue('Nová ordinace');
    await bezPreteceni(page);
    await snimek(page, sekce.getByRole('alert'), 'oddeleni-stret');
    await sekce.getByRole('button', { name: 'Vrátit oddělení ' + puvodni }).press('Enter');
    await expect(radky.last()).toHaveValue(puvodni);
    await expect(radky.last()).toBeFocused();
    await expect(sekce.getByRole('alert')).toHaveCount(0);
    await ulozit.click();
    await expect(sekce).not.toContainText(/Neuložené změny|Čekáme na odpověď|Uložení není ověřené/);
    expect((await nastaveni(page)).oddeleni).toEqual([...oddeleni, 'Nová ordinace', novy, puvodni]);
    await pridat.click();
    await radky.last().fill('Místní úprava');
    await zapsat(page, { oddeleni: [...oddeleni, puvodni, 'Jiný správce'] });
    await expect(sekce.getByRole('alert')).toContainText('Seznam oddělení se mezitím změnil');
    await expect(ulozit).toBeDisabled();
    await expect(radky.last()).toHaveValue('Místní úprava');
    await sekce.getByRole('button', { name: /Zahodit změny/ }).click();
    await expect(radky.last()).toHaveValue('Jiný správce');
  } finally {
    if (id) await page.request.delete('/api/zarizeni/' + id);
    await zapsat(page, { oddeleni });
  }
});

test('výchozí hlas obnoví až uložení a jen pro zvolené oddělení, i bez klíče', async ({ page }) => {
  const { oddeleni, hlas_oddeleni } = await nastaveni(page);
  const cil = 'Zkušební rehabilitace';
  const zustane = { ...hlas_oddeleni, [ODDELENI]: { voice_id: 'PuvodniHlas000000', rychlost: 1 } };
  const hlasy = { ...zustane, [cil]: { voice_id: 'VybranyHlas000000', rychlost: 0.8 } };
  try {
    await zapsat(page, { oddeleni: [...oddeleni, cil], hlas_oddeleni: hlasy });
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/nastaveni');
    const odebrat = page.getByRole('button', { name: 'Odebrat oddělení ' + cil });
    await expect(odebrat).toBeDisabled();
    await expect(odebrat).toHaveAccessibleDescription(/Hlas Huga/);
    await page.route('**/api/hlasy', (r) => r.fulfill({ json: { klic: false, hlasy: [] } }));
    await page.goto('/nastaveni/hlas');
    const sekce = page.getByRole('region', { name: 'Hlas Huga', exact: true });
    await sekce.getByRole('combobox', { name: 'Oddělení', exact: true }).selectOption(cil);
    const obnovit = sekce.getByRole('button', { name: 'Obnovit výchozí hlas' });
    await obnovit.click();
    await sekce.getByRole('button', { name: 'Zrušit obnovení' }).click();
    expect((await nastaveni(page)).hlas_oddeleni).toEqual(hlasy);
    await obnovit.click();
    await bezPreteceni(page);
    const potvrdit = sekce.getByRole('button', { name: 'Uložit obnovení hlasu' });
    await snimek(page, potvrdit, 'hlas-telefon');
    await zapsat(page, { hlas_oddeleni: { ...hlasy, [cil]: { ...hlasy[cil], rychlost: 1.1 } } });
    await expect(sekce.getByRole('alert').filter({ hasText: 'Hlas oddělení se mezitím změnil' })).toBeVisible();
    await expect(potvrdit).toBeDisabled();
    await sekce.getByRole('button', { name: 'Zrušit obnovení' }).click();
    await obnovit.click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await snimek(page, sekce, 'hlas-pocitac');
    await potvrdit.click();
    await expect(sekce.getByText('Uloženo', { exact: true })).toBeVisible();
    expect((await nastaveni(page)).hlas_oddeleni).toEqual(zustane);
    await page.goto('/nastaveni');
    await expect(odebrat).toBeEnabled();
  } finally {
    await zapsat(page, { hlas_oddeleni });
    await zapsat(page, { oddeleni });
  }
});

test('dvě stanice zachovají rozpracovanou síť, jinou sekci lze uložit', async ({ page, browser }) => {
  const { wifi_profily, hlasy } = await nastaveni(page);
  const druha = await browser.newPage();
  const wifi = (p: Page) => p.getByRole('region', { name: 'Wi-Fi profily', exact: true });
  const pridat = async (p: Page, jmeno: string) => {
    const sekce = wifi(p);
    await sekce.getByRole('button', { name: 'Přidat Wi-Fi profil' }).click();
    const nazev = sekce.getByRole('textbox', { name: /^Název profilu/ }).last();
    await expect(nazev).toBeFocused();
    await nazev.fill(jmeno);
    await sekce.getByRole('textbox', { name: /^Název sítě/ }).last().fill('Test-' + jmeno);
    return nazev;
  };
  try {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/nastaveni');
    await prihlasitUI(druha, SPRAVCE);
    await expect(druha.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
    await druha.goto('/nastaveni');
    const moje = await pridat(page, 'Pozorování');
    const mojeHlasy = page.getByRole('region', { name: 'Hlasy pro nové medvídky' });
    await mojeHlasy.getByRole('button', { name: 'Přidat hlas', exact: true }).click();
    const nazevHlasu = mojeHlasy.getByRole('textbox', { name: /^Název hlasu/ }).last();
    await expect(nazevHlasu).toBeFocused();
    await nazevHlasu.fill('Zkouška');
    const novyHlas = { nazev: 'Zkouška', id: 'ZkusebniHlas00000' };
    await mojeHlasy.getByRole('textbox', { name: /^ID hlasu/ }).last().fill(novyHlas.id);

    await pridat(druha, 'Ordinace');
    const zapis = druha.waitForResponse('**/api/nastaveni');
    await wifi(druha).getByRole('button', { name: /Uložit změny/ }).click();
    expect((await zapis).status()).toBe(200);
    const chyba = wifi(page).getByRole('alert');
    await expect(chyba).toContainText('Nastavení se mezitím změnilo');
    await expect(moje).toHaveValue('Pozorování');
    await expect(wifi(page).getByRole('button', { name: /Uložit změny/ })).toBeDisabled();
    await bezPreteceni(page);
    await snimek(page, chyba, 'souběh-sítí-320');

    const hlas = page.waitForRequest('**/api/nastaveni');
    await mojeHlasy.getByRole('button', { name: /Uložit změny/ }).click();
    expect(JSON.parse((await hlas).headers()['x-hugo-nastaveni'])).toEqual({ hlasy: expect.stringMatching(/^[0-9a-f]{64}$/) });
    await expect(mojeHlasy.getByRole('status')).toHaveCount(0);
    expect((await nastaveni(page)).hlasy).toEqual([...hlasy, novyHlas]);
    await expect(moje).toHaveValue('Pozorování');
    await wifi(page).getByRole('button', { name: /Zahodit změny/ }).click();
    await expect(moje).toHaveValue('Ordinace');
    await expect(chyba).toHaveCount(0);
    expect((await nastaveni(page)).wifi_profily).toEqual([...wifi_profily, { nazev: 'Ordinace', ssid: 'Test-Ordinace' }]);
  } finally {
    await druha.close();
    await zapsat(page, { wifi_profily, hlasy });
  }
});

test('ztracené potvrzení upozornění se ověří čtením bez opakovaného uložení', async ({ page }) => {
  const { upozorneni, brana } = await nastaveni(page);
  const doba = upozorneni.retence_hodin === 48 ? 24 : 48;
  const zapisy: string[] = [];
  try {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/nastaveni');
    const sekce = page.getByRole('region', { name: 'Upozornění a soukromí', exact: true });
    const ulozit = sekce.getByRole('button', { name: /Uložit změny/ });
    const server = sekce.getByRole('textbox', { name: 'Server ntfy' });
    const ntfy = sekce.getByRole('switch', { name: /Posílat upozornění na telefon/ });
    if (await ntfy.getAttribute('aria-checked') === 'false') await ntfy.click();
    await server.fill('http://nemocnice.example');
    await expect(server).toHaveAttribute('aria-invalid', 'true');
    await expect(ulozit).toBeDisabled();
    await sekce.getByRole('button', { name: /Zahodit změny/ }).click();

    const hodiny = sekce.getByRole('textbox', { name: 'Doba uchování rozhovorů' });
    await hodiny.fill(String(doba));
    await page.route('**/api/nastaveni', async (route) => {
      zapisy.push(route.request().headers()['x-hugo-nastaveni']);
      const odpoved = await route.fetch();
      expect(odpoved.status()).toBe(200);
      await route.fulfill({ status: 204 });
    });
    await ulozit.click();
    const kontrola = sekce.getByRole('button', { name: /Zkontrolovat změny/ });
    await expect(kontrola).toBeVisible();
    await expect(ulozit).toHaveCount(0);
    await expect(hodiny).toHaveValue(String(doba));
    await expect(hodiny).toBeDisabled();
    await expect(sekce.getByRole('alert')).toContainText('Centrum nepotvrdilo uložení');
    await bezPreteceni(page);
    await snimek(page, kontrola, 'kontrola-ulozeni-320');
    const cteni = page.waitForRequest((r) => r.method() === 'GET' && r.url().endsWith('/api/stav'));
    await kontrola.press('Enter');
    await cteni;
    await expect(sekce.getByRole('alert')).toHaveCount(0);
    await expect(ulozit).toBeDisabled();
    await expect(hodiny).toBeEnabled();
    await expect(hodiny).toHaveValue(String(doba));
    expect(zapisy).toHaveLength(1);
    expect(Object.keys(JSON.parse(zapisy[0])).sort()).toEqual(['brana', 'upozorneni']);
    expect((await nastaveni(page)).upozorneni.retence_hodin).toBe(doba);
  } finally {
    await zapsat(page, { upozorneni, brana });
  }
});

test('hlas a rychlost náleží jedinému oddělení, české ukázky jsou dostupné i na úzké obrazovce', async ({ page }) => {
  const { hlas_oddeleni } = await nastaveni(page);
  const hlas = { voice_id: 'TerezaUkazka00001', jmeno: 'Tereza', pohlavi: 'female', vek: 'young',
    prizvuk: 'czech', popis: 'unsupported text', preview_url: null };
  try {
    await page.setViewportSize({ width: 320, height: 780 });
    await page.route('**/api/hlasy', (r) => r.fulfill({ json: { klic: true, hlasy: [hlas] } }));
    await page.goto('/nastaveni/hlas');
    const sekce = page.getByRole('region', { name: 'Hlas Huga', exact: true });
    const oddeleni = sekce.getByRole('combobox', { name: 'Oddělení', exact: true });
    await oddeleni.selectOption(ODDELENI);
    const vybrat = sekce.getByRole('combobox', { name: 'Hlas oddělení' });
    await vybrat.selectOption(hlas.voice_id);
    await expect(oddeleni).toBeDisabled();
    const ulozit = sekce.getByRole('button', { name: 'Uložit hlas oddělení' });
    await expect(ulozit).toBeEnabled();
    const seznam = page.getByRole('list', { name: 'Ukázky hlasů' });
    await expect(seznam.getByRole('button', { name: 'Přehrát česky – Tereza' })).toBeVisible();
    await expect(seznam).toContainText('český přízvuk');
    await expect(seznam).not.toContainText(hlas.popis);
    await bezPreteceni(page);
    await snimek(page, seznam, 'hlasy-320');
    const zapis = page.waitForRequest('**/api/nastaveni/hlas-oddeleni');
    await ulozit.click();
    const req = await zapis;
    expect(req.postDataJSON()).toMatchObject({ oddeleni: ODDELENI, voice_id: hlas.voice_id });
    expect(Object.keys(JSON.parse(req.headers()['x-hugo-nastaveni']))).toEqual(['hlas_oddeleni']);
    await expect(sekce.getByText('Uloženo', { exact: true })).toBeVisible();
    await expect(oddeleni).toBeEnabled();
    expect((await nastaveni(page)).hlas_oddeleni).toEqual({
      ...hlas_oddeleni, [ODDELENI]: { voice_id: hlas.voice_id, rychlost: req.postDataJSON().rychlost },
    });
  } finally {
    await zapsat(page, { hlas_oddeleni });
  }
});
