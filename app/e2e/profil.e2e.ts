import { expect, test, type Locator, type Page } from '@playwright/test';
import { MEDVIDEK, ODDELENI, SESTRA, prihlasitUI, pripravit } from './pomocnici';

const JMENO = 'Ž'.repeat(40);
type Pokus = Window & { odpovedi: { pacient: string; vyber: string; poslat: (text: string) => void; signal: AbortSignal }[] };
const prvni = '00000000-0000-4000-8000-000000000001';
const druha = '00000000-0000-4000-8000-000000000002';

test.beforeAll(async () => { await pripravit(); });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.route('**/api/iris/pacienti*', (route) => route.fulfill({ json: { zapnuto: true, dalsi: false, nejednoznacne: false, pacienti: [
    { id: 'a', fhir_vyber: prvni, jmeno: JMENO, vek: 7, jazyk: 'cs', oddeleni: ODDELENI },
    { id: 'b', fhir_vyber: druha, jmeno: 'Tereza', vek: 8, jazyk: 'cs', oddeleni: ODDELENI },
    { id: 'c', jmeno: 'Jiné oddělení', vek: 8, jazyk: 'cs', oddeleni: 'Jiné oddělení' },
  ] } }));
  // Úmyslně dokončíme odpověď i po přerušení. Ověříme také ochranu v aplikaci, kdy už přerušení sítě nepomůže.
  await page.addInitScript(() => {
    const puvodni = window.fetch;
    const pokus = window as unknown as Pokus;
    pokus.odpovedi = [];
    window.fetch = (input, init) => {
      if (input !== '/api/iris/profil') return puvodni(input, init);
      const { patient, fhir_vyber } = JSON.parse(String(init?.body));
      return new Promise<Response>((resolve) => pokus.odpovedi.push({
        pacient: patient, vyber: fhir_vyber, signal: init?.signal as AbortSignal,
        poslat: (text: string) => resolve(Response.json({ text, zdroje: [], zpusob: 'sablona' })),
      }));
    };
  });
  // Skutečné kliknutí a tělo požadavku, beze změny v kartě simulovaného medvídka.
  await page.route('**/api/zarizeni/*/vydat', (route) => route.fulfill({ status: 409, json: { chyba: 'Zkouška odeslání' } }));
  await prihlasitUI(page, SESTRA);
  await page.getByRole('button', { name: `Vydat: ${MEDVIDEK.nazev}` }).click();
});

async function dorucit(page: Page, pacient: string, text: string, zruseno: boolean) {
  const zrusene = await page.evaluate(async ({ pacient, text, vyber }) => {
    const zvolene = (window as unknown as Pokus).odpovedi.filter((r) => r.pacient === pacient);
    if (!zvolene.length) throw new Error('Chybí dotaz na profil.');
    if (zvolene.some((r) => r.vyber !== vyber)) throw new Error('Nesouhlasí výběr dítěte.');
    for (const r of zvolene) r.poslat(text);
    await new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
    return zvolene.every((r) => r.signal?.aborted);
  }, { pacient, text, vyber: pacient === 'a' ? prvni : druha });
  expect(zrusene).toBe(zruseno);
}

async function bezPresahu(dialog: Locator) {
  const presah = await dialog.evaluate((okno) => [okno, ...okno.querySelectorAll('ul, section, fieldset, p')]
    .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1).map((e) => e.tagName));
  expect(presah).toEqual([]);
}

async function posledniKrok(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Další' }).click();
  await dialog.getByRole('button', { name: 'Další' }).click();
  await expect(dialog.getByRole('heading', { name: /Krok 3/ })).toBeVisible();
}

test('opožděný návrh prvního dítěte nepřepíše profil druhého, změna ruší potvrzení', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: new RegExp(JMENO) }).check();
  await expect(dialog.getByRole('radio', { name: /Jiné oddělení/ })).toHaveCount(0);
  await bezPresahu(dialog);
  await dialog.getByRole('radio', { name: /Tereza/ }).check();
  await posledniKrok(dialog);
  await dorucit(page, 'b', 'Ráda kreslí.', false);
  await dorucit(page, 'a', 'Jiné dítě.', true);
  const pole = dialog.getByLabel('Text profilu pro medvídka');
  await expect(pole).toHaveValue('Ráda kreslí.');
  await bezPresahu(dialog);
  const vydat = dialog.getByRole('button', { name: 'Vydat a začít' });
  const souhlas = dialog.getByRole('checkbox', { name: /profil/i });
  await expect(vydat).toBeDisabled();
  await souhlas.check();
  await expect(vydat).toBeEnabled();
  await pole.fill('Ráda maluje.');
  await expect(souhlas).not.toBeChecked();
  await expect(vydat).toBeDisabled();
  await souhlas.check();
  const odeslano = page.waitForRequest('**/api/zarizeni/*/vydat');
  await vydat.click();
  expect((await odeslano).postDataJSON()).toMatchObject({ jmeno: 'Tereza', fhir_patient: 'b', fhir_vyber: druha, kontext: 'Ráda maluje.' });
});

test('přepnutí na ruční zadání nedovolí přenos údajů do nového profilu', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: new RegExp(JMENO) }).check();
  await dialog.getByRole('radio', { name: 'Nové dítě' }).check();
  await dialog.getByLabel('Křestní jméno dítěte').fill(JMENO);
  await posledniKrok(dialog);
  await dorucit(page, 'a', 'Obsah starého profilu.', true);
  await expect(dialog.getByLabel('Co má Hugo o dítěti vědět')).toHaveValue('');
  await bezPresahu(dialog);
  const odeslano = page.waitForRequest('**/api/zarizeni/*/vydat');
  await dialog.getByRole('button', { name: 'Vydat a začít' }).click();
  const telo = (await odeslano).postDataJSON();
  expect(telo).not.toHaveProperty('kontext');
  expect(telo).not.toHaveProperty('fhir_patient');
  expect(telo).not.toHaveProperty('fhir_vyber');
});

test('rozepsaná úprava ruší čekající návrh, jiné vyšetření začíná s čistým profilem', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /Tereza/ }).check();
  await posledniKrok(dialog);
  const pole = dialog.getByLabel('Text profilu pro medvídka');
  await pole.fill('Pohádka o lišce.');
  await dorucit(page, 'b', 'Jiný návrh.', true);
  await expect(pole).toHaveValue('Pohádka o lišce.');
  await dialog.getByRole('button', { name: 'Zpět' }).click();
  await dialog.getByRole('radio', { name: 'EKG' }).check();
  await dialog.getByRole('button', { name: 'Další' }).click();
  await expect(pole).toHaveValue('');
  await dialog.getByRole('button', { name: 'Pokračovat bez profilu' }).click();
  await dorucit(page, 'b', 'Ani druhý návrh.', true);
  await expect(pole).toHaveValue('');
});
