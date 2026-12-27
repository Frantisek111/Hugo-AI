import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Device, Snapshot } from '../src/shared/schema';
import { MEDVIDEK, SESTRA, SPRAVCE, dorucitSnimek, pripravit, prihlasitUI, riditSnimky } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

async function otevrit(page: Page, kdo: typeof SPRAVCE, tab = 'zarizeni', rizene = false) {
  await prihlasitUI(page, kdo);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  if (rizene) await riditSnimky(page);
  await page.goto('/zarizeni?zarizeni=' + id + '&tab=' + tab);
  const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
  await expect(panel).toBeVisible();
  return {
    panel,
    mistnost: panel.getByRole('textbox', { name: /Místnost/ }),
    poznamka: panel.getByRole('textbox', { name: /Poznámka/ }),
    ulozit: panel.getByRole('button', { name: 'Uložit', exact: true }),
    zpet: panel.getByRole('button', { name: 'Vrátit zpět' }),
    ulozeno: panel.getByText('Změny jsou uložené.', { exact: true }),
    zavrit: panel.getByRole('button', { name: 'Zavřít oznámení' }),
    udaje: panel.getByRole('tab', { name: 'Údaje', exact: true }),
  };
}

// Kontrola sama neposouvá stránku ani nezaostřuje další tlačítko.
async function viditelnyFokus(cil: Locator) {
  await expect(cil).toBeFocused();
  await expect(cil).toBeInViewport({ ratio: 1 });
  await expect.poll(() => cil.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'
      && el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  })).toBe(true);
}

async function stav(page: Page) {
  const s: Snapshot = await (await page.request.get('/api/stav')).json();
  const d = s.zarizeni.find((d) => d.id === id);
  if (!d || d.mac !== MEDVIDEK.mac || s.navstevy?.[id]) throw new Error('Zkouška vyžaduje volného simulovaného medvídka.');
  return d;
}

// Upravujeme jen dočasná data simulátoru a vždy s původní hodnotou příslušného pole.
async function zmenit(page: Page, pred: Device, zmena: Partial<Pick<Device, 'umisteni' | 'poznamka' | 'VOICE_SPEED' | 'DEFAULT_VOLUME'>>) {
  const hodnoty = Object.fromEntries(Object.keys(zmena).map((k) => [k, pred[k as keyof typeof zmena]]));
  const vysledek = await page.request.put('/api/zarizeni/' + id, {
    data: { ...zmena, navsteva: null, pred_zmenou: { mac: pred.mac, oddeleni: pred.oddeleni, hodnoty } },
  });
  expect(vysledek.status()).toBe(200);
}

for (const sirka of [320, 1280]) {
  test(`dvě stanice při šířce ${sirka} px zachovají jiné úpravy a zabrání vrácení cizí opravy`, async ({ page, browser, contextOptions }, info) => {
    await page.setViewportSize({ width: sirka, height: 850 });
    const sestra = await otevrit(page, SESTRA);
    const pred = await stav(page);
    const druha = await browser.newPage({ ...contextOptions, viewport: { width: sirka, height: 850 } });
    try {
      const spravce = await otevrit(druha, SPRAVCE);
      await sestra.mistnost.fill('Ordinace 2');
      await sestra.poznamka.fill('Zkontrolovat nabití');
      await spravce.mistnost.fill('Ordinace 3');
      await spravce.ulozit.click();
      await expect(spravce.zpet).toBeVisible();
      await page.bringToFront();
      const varovani = sestra.panel.getByRole('alert').filter({ hasText: 'Pole „Místnost“ se mezitím změnilo.' });
      await expect(varovani).toBeVisible();
      await expect(sestra.ulozit).toBeDisabled();
      await expect(sestra.poznamka).toBeFocused();
      await expect(sestra.poznamka).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath(`spor-${sirka}.png`), animations: 'disabled' });
      await sestra.mistnost.press('Enter');
      await expect(sestra.mistnost).toBeFocused();
      await expect(sestra.mistnost).toHaveValue('Ordinace 2');
      await expect(sestra.poznamka).toHaveValue('Zkontrolovat nabití');
      expect((await stav(page)).umisteni).toBe('Ordinace 3');
      await sestra.panel.getByRole('button', { name: 'Načíst aktuální hodnoty' }).click();
      await expect(sestra.mistnost).toHaveValue('Ordinace 3');
      await expect(sestra.poznamka).toHaveValue('Zkontrolovat nabití');
      await expect(varovani).toHaveCount(0);
      const zapis = page.waitForRequest((req) => req.method() === 'PUT' && req.url().endsWith('/api/zarizeni/' + id));
      await sestra.ulozit.press('Enter');
      expect((await zapis).postDataJSON()).toEqual({
        poznamka: 'Zkontrolovat nabití', navsteva: null,
        pred_zmenou: { mac: pred.mac, oddeleni: pred.oddeleni, hodnoty: { poznamka: pred.poznamka } },
      });
      await viditelnyFokus(sestra.ulozeno);
      await expect(sestra.ulozeno).toHaveAttribute('tabindex', '-1');
      await page.screenshot({ path: info.outputPath(`ulozeno-${sirka}.png`), animations: 'disabled' });
      await page.keyboard.press('Enter');
      await viditelnyFokus(sestra.ulozeno);
      await expect(sestra.zpet).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Tab');
      await viditelnyFokus(sestra.zpet);
      await druha.bringToFront();
      await expect(spravce.poznamka).toHaveValue('Zkontrolovat nabití');
      await spravce.poznamka.fill('Nabito');
      await spravce.ulozit.press('Enter');
      await viditelnyFokus(spravce.ulozeno);
      await page.bringToFront();
      await expect(sestra.poznamka).toHaveValue('Nabito');
      await viditelnyFokus(sestra.zpet);
      await page.keyboard.press('Enter');
      const spor = sestra.panel.getByRole('alert').filter({ hasText: 'Nastavení medvídka se mezitím změnilo.' });
      await viditelnyFokus(spor.locator('p'));
      await expect(sestra.zpet).toHaveCount(0);
      expect(await stav(page)).toMatchObject({ poznamka: 'Nabito', umisteni: 'Ordinace 3' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`zpet-${sirka}.png`), animations: 'disabled' });
      await page.keyboard.press('Tab');
      await viditelnyFokus(sestra.zavrit);
      await page.keyboard.press('Enter');
      await expect(spor).toHaveCount(0);
      await viditelnyFokus(sestra.udaje);

      await druha.bringToFront();
      await druha.keyboard.press('Tab');
      await viditelnyFokus(spravce.zpet);
      await druha.keyboard.press('Enter');
      await viditelnyFokus(spravce.panel.getByText('Změny jsou vrácené zpět.', { exact: true }));
      await druha.keyboard.press('Tab');
      await viditelnyFokus(spravce.zavrit);
      await druha.keyboard.press('Enter');
      await viditelnyFokus(spravce.udaje);
      await expect(sestra.poznamka).toHaveValue('Zkontrolovat nabití');

      // Enter přímo z pole zakáže i toto pole. K vrácení musí vést až další Tab.
      await page.bringToFront();
      await sestra.mistnost.fill('Ordinace 4');
      await expect(sestra.ulozit).toBeEnabled();
      await sestra.mistnost.press('Enter');
      await viditelnyFokus(sestra.ulozeno);
      expect((await stav(page)).umisteni).toBe('Ordinace 4');
      await page.keyboard.press('Tab');
      await viditelnyFokus(sestra.zpet);
      await page.keyboard.press('Enter');
      await viditelnyFokus(sestra.panel.getByText('Změny jsou vrácené zpět.', { exact: true }));
      expect((await stav(page)).umisteni).toBe('Ordinace 3');
    } finally {
      await druha.close();
      await zmenit(page, await stav(page), { umisteni: pred.umisteni, poznamka: pred.poznamka });
    }
  });
}

test('nepotvrzená změna nenabídne vrácení a desetinný počet pokusů má českou chybu', async ({ page }) => {
  const { mistnost, ulozit, zpet, panel } = await otevrit(page, SPRAVCE);
  const puvodni = await stav(page);
  let pocet = 0;
  await page.route('**/api/zarizeni/' + id, (route) => {
    pocet++;
    return route.fulfill({ status: 204 });
  });
  await mistnost.fill('Ordinace 4');
  await ulozit.press('Enter');
  await expect(panel.getByRole('alert')).toContainText('Centrum nepotvrdilo uložení.');
  await viditelnyFokus(panel.getByRole('alert'));
  await expect(mistnost).toHaveValue('Ordinace 4');
  await expect(zpet).toHaveCount(0);
  expect((await stav(page)).umisteni).toBe(puvodni.umisteni);
  await panel.getByRole('button', { name: 'Zahodit' }).click();
  await panel.getByRole('tab', { name: 'Chování rozhovoru', exact: true }).click();
  const pocetPokusu = panel.getByRole('textbox', { name: /Kolikrát pokračovat sám/ });
  await pocetPokusu.fill('1,5');
  await ulozit.click();
  await expect(pocetPokusu).toBeFocused();
  await expect(panel.getByText('Zadejte celé číslo.', { exact: true })).toBeVisible();
  expect(pocet).toBe(1);
});

test('rozepsaná rychlost hlasu nepřepíše cizí změnu uloženou po otevření záložky', async ({ page }) => {
  await page.route('**/api/hlasy', (route) => route.fulfill({ json: { klic: true, hlasy: [] } }));
  await page.route('**/api/zarizeni/*/hlas-stav', (route) => route.fulfill({ json: { hlasChybi: false } }));
  const { panel } = await otevrit(page, SPRAVCE, 'hlas');
  const pred = await stav(page);
  const prepinac = panel.getByRole('switch', { name: /Vlastní hlas pro tohoto medvídka/ });
  if (!pred.hlas_vlastni) await prepinac.click();
  const rychlost = panel.getByRole('slider', { name: 'Rychlost řeči' });
  await rychlost.fill(pred.VOICE_SPEED === 0.8 ? '0.85' : '0.8');
  const ulozit = panel.getByRole('button', { name: 'Uložit hlas' });
  await expect(ulozit).toBeEnabled();
  const rozpracovana = await rychlost.inputValue();
  await panel.getByRole('tab', { name: 'Údaje', exact: true }).click();
  await expect(panel.getByText('Změny hlasu nejsou uložené.')).toBeVisible();
  await page.keyboard.press('Escape');
  const varovani = page.getByRole('dialog', { name: 'Zahodit neuložené změny?' });
  await varovani.getByRole('button', { name: 'Zpět k úpravám' }).click();
  await panel.getByRole('button', { name: 'Přejít k hlasu' }).click();
  await expect(rychlost).toHaveValue(rozpracovana);
  await panel.getByRole('tab', { name: 'Nastavení medvídka', exact: true }).click();
  await expect(rychlost).toHaveValue(rozpracovana);
  await panel.getByRole('tab', { name: 'Hlas', exact: true }).click();
  const jina = pred.VOICE_SPEED === 1.15 ? 1.1 : 1.15;
  try {
    await zmenit(page, pred, { VOICE_SPEED: jina });
    await expect(ulozit).toBeDisabled();
    await expect(panel.getByText(/Hlas se mezitím změnil/)).toBeVisible();
    await panel.getByRole('button', { name: 'Načíst aktuální nastavení' }).click();
    await expect(ulozit).toHaveCount(0);
    expect((await stav(page)).VOICE_SPEED).toBe(jina);
  } finally {
    await zmenit(page, await stav(page), { VOICE_SPEED: pred.VOICE_SPEED });
  }
});

test('snímek před ztracenou odpovědí neumlčí upozornění na nejasný výsledek', async ({ page }) => {
  const { mistnost, panel, ulozit, zpet } = await otevrit(page, SPRAVCE);
  const pred = await stav(page);
  let pocet = 0;
  try {
    await page.route('**/api/zarizeni/' + id, async (route) => {
      pocet++;
      const odpoved = await route.fetch();
      expect(odpoved.status()).toBe(200);
      await expect(panel.getByText(/^Ordinace 5, /)).toBeVisible();
      await route.abort();
    });
    await mistnost.fill('Ordinace 5');
    await ulozit.click();
    await expect(panel.getByRole('alert')).toContainText('Centrum nepotvrdilo uložení.');
    await expect(zpet).toHaveCount(0);
    await expect(ulozit).toHaveCount(0);
    await panel.getByRole('button', { name: 'Zavřít upozornění' }).click();
    expect((await stav(page)).umisteni).toBe('Ordinace 5');
    expect(pocet).toBe(1);
  } finally {
    await zmenit(page, await stav(page), { umisteni: pred.umisteni });
  }
});

async function dorucit(page: Page, ceka = false) {
  const s: Snapshot = await (await page.request.get('/api/stav')).json();
  if (ceka) s.spojeni![id].nepotvrzeno = 'vratit';
  await dorucitSnimek(page, s);
}

test('blokace zachová Vrátit zpět a opožděné potvrzení nechá fokus v nové poznámce', async ({ page }) => {
  const { mistnost, poznamka, panel, ulozit, zpet, ulozeno } = await otevrit(page, SPRAVCE, 'zarizeni', true);
  const pred = await stav(page);
  try {
    await mistnost.fill('Ordinace 6');
    await ulozit.press('Enter');
    await viditelnyFokus(ulozeno);
    await page.keyboard.press('Tab');
    await viditelnyFokus(zpet);
    await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-vypadek')));
    await expect(zpet).toBeDisabled();
    await expect(panel.getByText(/Počkejte na spojení s Centrem/)).toBeVisible();
    await viditelnyFokus(panel.getByRole('status').filter({ hasText: 'Počkejte na spojení' }).locator('p'));
    await dorucit(page, true);
    await expect(panel.getByText(/Počkejte na potvrzení předchozího příkazu/)).toBeVisible();
    await expect(zpet).toBeDisabled();
    expect((await stav(page)).umisteni).toBe('Ordinace 6');
    await dorucit(page);
    await expect(zpet).toBeEnabled();
    await page.keyboard.press('Tab');
    await viditelnyFokus(zpet);
    await page.route('**/api/zarizeni/' + id, async (route) => {
      const odpoved = await route.fetch();
      await viditelnyFokus(panel.getByText('Vracím změny…'));
      await poznamka.fill('Ověřit nabití');
      await route.fulfill({ response: odpoved });
    }, { times: 1 });
    await page.keyboard.press('Enter');
    await expect(panel.getByText('Změny jsou vrácené zpět.')).toBeVisible();
    await expect(poznamka).toBeFocused();
    await expect(poznamka).toHaveValue('Ověřit nabití');
    await page.setViewportSize({ width: 1180, height: 620 });
    await expect(poznamka).toBeInViewport({ ratio: 1 });
    expect((await stav(page)).umisteni).toBe(pred.umisteni);
  } finally {
    await zmenit(page, await stav(page), { umisteni: pred.umisteni });
  }
});

test('nový snímek během tahu nepřepíše potvrzený posun při dalším stisku klávesy', async ({ page }) => {
  const { panel } = await otevrit(page, SPRAVCE, 'nastaveni', true);
  const pred = await stav(page);
  const ovladac = panel.getByRole('slider', { name: 'Hlasitost' });
  const cil = pred.DEFAULT_VOLUME === 40 ? 44 : 40;
  const zapsano = () => page.waitForResponse((res) => res.request().method() === 'PUT' && res.url().endsWith('/api/zarizeni/' + id));
  try {
    // „input“ odpovídá pohybu, „change“ teprve puštění. Mezitím přijde nový objekt stejné konfigurace.
    await ovladac.evaluate((el, hodnota) => {
      const zapis = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      zapis.call(el, String(hodnota));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, cil);
    await expect(ovladac).toHaveValue(String(cil));
    await dorucit(page);
    const prvni = zapsano();
    await ovladac.dispatchEvent('change');
    expect((await prvni).status()).toBe(200);
    await expect(ovladac).toBeEnabled();
    await expect(ovladac).toHaveValue(String(cil));
    const druhy = zapsano();
    await ovladac.press('ArrowRight');
    const odpoved = await druhy;
    expect(odpoved.request().postDataJSON().pred_zmenou.hodnoty).toEqual({ DEFAULT_VOLUME: cil });
    expect(odpoved.status()).toBe(200);
    await expect(ovladac).toHaveValue(String(cil + 1));
    await dorucit(page);
    await expect(ovladac).toHaveValue(String(cil + 1));
    await zmenit(page, await stav(page), { DEFAULT_VOLUME: pred.DEFAULT_VOLUME });
    await dorucit(page);
    await expect(ovladac).toHaveValue(String(pred.DEFAULT_VOLUME));
  } finally {
    await zmenit(page, await stav(page), { DEFAULT_VOLUME: pred.DEFAULT_VOLUME });
  }
});
