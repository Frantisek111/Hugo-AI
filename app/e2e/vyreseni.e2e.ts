/** Skutečné přihlášení. Prosby, odezvy a zastavené načítání existují jen v této kartě. */
import { expect, test, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import { ZMENA_UPOZORNENI, type Upozorneni } from '../src/shared/udalosti';
import { MEDVIDEK, SESTRA, dorucitSnimek, pripravit, prihlasitUI, riditSnimky } from './pomocnici';

let medvidek: string;
test.beforeAll(async () => { medvidek = (await pripravit()).medvidek; });

const prvni = 'a'.repeat(64);
const druha = 'b'.repeat(64);
const id = 'zkusebni-zprava';
type Zapis = { cesta: string; pohled: string; telo?: { revize: string; poznamka?: string } };

function pozastavit() {
  let uvolnit!: () => void;
  const ceka = new Promise<void>((hotovo) => { uvolnit = hotovo; });
  return { ceka, uvolnit };
}

async function pripravitZpravu(page: Page, zmena: Partial<Upozorneni> = {}) {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const s: Snapshot = await (await page.request.get('/api/stav')).json();
  expect(s.revize_pohledu).toBeTruthy();
  const d = s.zarizeni.find((d) => d.id === medvidek)!;
  Object.assign(d, { CHILD_NAME: 'Ema', CHILD_AGE: '7', PROCEDURE: 'odber' });
  s.zarizeni = [d];
  s.navstevy = {};
  const cas = new Date().toISOString();
  let u: Upozorneni = {
    id, cas, zarizeni: medvidek, nazev_zarizeni: MEDVIDEK.nazev, umisteni: MEDVIDEK.umisteni, zdroj: 'medvidek',
    stav: 'jde', uroven: 'dulezite', volat: true, eskalovano: false, ponechat: false, revize_vyreseni: prvni,
    popis: 'Prosí o deku.', citace: '', ...zmena,
  };
  if (u.stav === 'jde') Object.assign(u, { jde_kdo: SESTRA.jmeno, jde_cas: cas });
  const zapisy: Zapis[] = [];
  const rizeni = { historie: Promise.resolve(), odpoved: Promise.resolve(), cteni: 0 };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined });
    for (const klic of ['AudioContext', 'webkitAudioContext', 'Notification']) {
      Object.defineProperty(window, klic, { value: undefined });
    }
  });
  await riditSnimky(page, { ...s, upozorneni: [u] });
  await page.route('**/api/upozorneni', async (r) => {
    const zobrazeno = u;
    rizeni.cteni++;
    await rizeni.historie;
    await r.fulfill({ json: [zobrazeno] });
  });
  await page.route('**/api/upozorneni/**', async (r) => {
    const req = r.request();
    const cesta = new URL(req.url()).pathname;
    const telo = req.postData() ? req.postDataJSON() : undefined;
    zapisy.push({ cesta, pohled: req.headers()['x-hugo-pohled'], telo });
    const zobrazeno = u;
    await rizeni.odpoved;
    const ted = new Date().toISOString();
    const potvrzeni = cesta.endsWith('/jdu')
      ? { stav: 'jde', jde_kdo: SESTRA.jmeno, jde_cas: ted }
      : { stav: 'vyreseno', vyreseno_kdo: SESTRA.jmeno, vyreseno_cas: ted, poznamka: telo?.poznamka };
    await r.fulfill({ json: { ...zobrazeno, ...potvrzeni, revize_vyreseni: undefined } });
  });
  async function zmenit(hodnoty: Partial<Upozorneni>) {
    u = { ...u, ...hodnoty };
    await dorucitSnimek(page, { ...s, upozorneni: [u] });
  }
  return { zapisy, zmenit, rizeni, pohled: s.revize_pohledu };
}

const upravy = (page: Page) => page.getByRole('dialog', { name: 'Vyřešit přivolání' });
const kontrola = (page: Page) => page.getByRole('dialog', { name: 'Zkontrolujte upozornění' });
const pruh = (page: Page) => page.locator('[data-prubeh-privolani]');

for (const sirka of [320, 1440]) {
  test('změna pod stejným číslem zruší poznámku a vyžádá novou kontrolu, šířka ' + sirka, async ({ page }, info) => {
    const { zapisy, zmenit, pohled } = await pripravitZpravu(page);
    await page.setViewportSize({ width: sirka, height: sirka === 320 ? 680 : 900 });
    await page.goto('/');
    const otevrit = pruh(page).getByRole('button', { name: 'Vyřešeno' });
    await otevrit.click();
    const pole = upravy(page).getByLabel('Poznámka');
    await pole.fill('Pouze k první zprávě');
    await zmenit({ popis: 'Prosí také o polštář.', revize_vyreseni: druha });
    const varovani = kontrola(page);
    await expect(varovani.getByRole('alert')).toHaveText(ZMENA_UPOZORNENI);
    await expect(varovani.getByLabel('Poznámka')).toHaveCount(0);
    await expect(varovani.getByRole('button')).toHaveCount(1);
    await expect(varovani.getByRole('button', { name: 'Zavřít' })).toBeFocused();
    expect(await varovani.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('vyreseni-zmena-' + sirka + '.png'), animations: 'disabled' });
    await page.keyboard.press('Enter');
    await expect(varovani).toHaveCount(0);
    expect(zapisy).toEqual([]);

    await otevrit.click();
    await expect(upravy(page)).toContainText('Prosí také o polštář.');
    await expect(pole).toHaveValue('');
    await pole.fill('Přinesen i polštář.');
    await pole.press('Enter');
    await expect(upravy(page)).toHaveCount(0);
    expect(zapisy).toEqual([{ cesta: '/api/upozorneni/' + id + '/vyreseno', pohled, telo: { revize: druha, poznamka: 'Přinesen i polštář.' } }]);
  });
}

test('změna zjištěná až při zápisu zabrání opakování i před příchodem snímku', async ({ page }) => {
  await pripravitZpravu(page);
  const zapisy: unknown[] = [];
  await page.route('**/api/upozorneni/' + id + '/vyreseno', (r) => {
    zapisy.push(r.request().postDataJSON());
    return r.fulfill({ status: 409, json: { chyba: ZMENA_UPOZORNENI } });
  });
  await page.goto('/');
  await pruh(page).getByRole('button', { name: 'Vyřešeno' }).click();
  await upravy(page).getByLabel('Poznámka').fill('Původní poznámka');
  await upravy(page).getByRole('button', { name: 'Vyřešeno' }).click();
  await expect(kontrola(page).getByRole('alert')).toHaveText(ZMENA_UPOZORNENI);
  await expect(kontrola(page).getByLabel('Poznámka')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(kontrola(page)).toHaveCount(0);
  expect(zapisy).toEqual([{ revize: prvni, poznamka: 'Původní poznámka' }]);
});

test('opožděné potvrzení nezavře novou poznámku ani ji neodešle', async ({ page }) => {
  const { zapisy, zmenit, rizeni } = await pripravitZpravu(page);
  const odpoved = pozastavit();
  rizeni.odpoved = odpoved.ceka;
  await page.goto('/');
  const otevrit = pruh(page).getByRole('button', { name: 'Vyřešeno' });
  const pole = upravy(page).getByLabel('Poznámka');
  try {
    await otevrit.click();
    await pole.fill('První zpráva');
    await pole.press('Enter');
    await expect.poll(() => zapisy.length).toBe(1);
    await expect(pole).toHaveAttribute('readonly', '');
    await zmenit({ popis: 'Prosí o vodu.', revize_vyreseni: druha });
    await kontrola(page).getByRole('button', { name: 'Zavřít' }).click();
    await otevrit.click();
    await expect(pole).toHaveValue('');
    await pole.fill('Nová zpráva');
    const dokonci = page.waitForResponse('**/api/upozorneni/' + id + '/vyreseno');
    odpoved.uvolnit();
    await (await dokonci).finished();
    await expect(pole).toHaveValue('Nová zpráva');
    await expect(pole).toBeEditable();
    await expect(upravy(page).getByRole('alert')).toHaveCount(0);
    expect(zapisy.map((z) => z.telo)).toEqual([{ revize: prvni, poznamka: 'První zpráva' }]);
  } finally { odpoved.uvolnit(); }
});

test('dokud se načítá historie, platí už nové znění tiché informace', async ({ page }) => {
  const { zapisy, zmenit, pohled, rizeni } = await pripravitZpravu(page, { stav: 'nove', uroven: 'info', volat: false });
  await page.goto('/upozorneni');
  const seznam = page.getByRole('region', { name: /Informace bez převzetí/ });
  await expect(seznam).toContainText('Prosí o deku.');
  const cteni = rizeni.cteni;
  const historie = pozastavit();
  rizeni.historie = historie.ceka;
  try {
    await zmenit({ popis: 'Deku už má.', revize_vyreseni: druha });
    await expect.poll(() => rizeni.cteni).toBeGreaterThan(cteni);
    await expect(seznam).toContainText('Deku už má.');
    await expect(seznam).not.toContainText('Prosí o deku.');
    await seznam.getByRole('button', { name: 'Označit jako přečtené' }).click();
    await expect.poll(() => zapisy).toEqual([{ cesta: '/api/upozorneni/' + id + '/vyreseno', pohled, telo: { revize: druha } }]);
  } finally { historie.uvolnit(); }
});

test('historie bez revize nenabídne zápis a nedoplní revizi do starého okna', async ({ page }) => {
  const { zapisy, zmenit } = await pripravitZpravu(page, { revize_vyreseni: undefined });
  await page.goto('/upozorneni');
  const seznam = page.getByRole('region', { name: /Někdo už jde/ });
  const otevrit = seznam.getByRole('button', { name: 'Vyřešeno' });
  await otevrit.click();
  await expect(kontrola(page).getByRole('alert')).toHaveText(ZMENA_UPOZORNENI);
  await zmenit({ popis: 'Prosí o vodu.', revize_vyreseni: druha });
  await expect(pruh(page)).toContainText('Prosí o vodu.');
  await expect(kontrola(page).getByRole('button')).toHaveCount(1);
  await kontrola(page).getByRole('button', { name: 'Zavřít' }).click();
  await expect(seznam).toContainText('Prosí o vodu.');
  await otevrit.click();
  await expect(upravy(page).getByLabel('Poznámka')).toHaveValue('');
  expect(zapisy).toEqual([]);
});

test('Jdu tam zůstává jediným krokem i bez revize pro vyřešení', async ({ page }) => {
  const { zapisy, pohled } = await pripravitZpravu(page, { stav: 'nove', uroven: 'nalehave', revize_vyreseni: undefined });
  const ted = Date.now();
  await page.clock.setFixedTime(new Date(ted));
  await page.goto('/');
  const jit = page.getByRole('alertdialog').getByRole('button', { name: 'Jdu tam' });
  await expect(jit).toBeVisible();
  await page.clock.setFixedTime(new Date(ted + 801));
  await jit.click();
  await expect.poll(() => zapisy).toEqual([{ cesta: '/api/upozorneni/' + id + '/jdu', pohled, telo: undefined }]);
});

for (const misto of ['pruh', 'karta', 'prezentace', 'historie']) {
  test('ochrana před nechtěným převzetím po změně tiché prosby na přivolání – ' + misto, async ({ page }) => {
    const { zapisy, zmenit, pohled } = await pripravitZpravu(page, { stav: 'nove', uroven: 'info', prosba: true, volat: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    const ted = Date.now();
    await page.clock.setFixedTime(new Date(ted));
    await page.goto(misto === 'prezentace' ? '/prezentace' : misto === 'historie' ? '/upozorneni' : '/');
    const oblast = misto === 'pruh' ? pruh(page)
      : misto === 'karta' ? page.getByRole('list', { name: 'Prosby a upozornění' })
      : misto === 'historie' ? page.getByRole('region', { name: /Čekají na reakci/ })
      : page.getByRole('article', { name: 'Dítě prosí' });
    await expect(oblast.getByRole('button', { name: /přečten/i })).toBeVisible();
    if (misto === 'pruh') await expect(page.getByRole('link', { name: 'Upozornění, 1 čeká' })).toBeVisible();
    await page.clock.setFixedTime(new Date(ted + 1000));
    await zmenit({ volat: true, revize_vyreseni: druha });
    const prevzit = oblast.getByRole('button', { name: /^Vyřizuji/ });
    await prevzit.click();
    await expect(prevzit).toBeEnabled();
    expect(zapisy).toEqual([]);
    await page.clock.setFixedTime(new Date(ted + 1801));
    await prevzit.click();
    await expect.poll(() => zapisy).toEqual([{ cesta: '/api/upozorneni/' + id + '/jdu', pohled, telo: undefined }]);
  });
}
