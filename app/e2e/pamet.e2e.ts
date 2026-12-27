import { expect, test, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import { MEDVIDEK, SESTRA, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

let id: string;
let zalozeno = false;
const fakta = ['Oblíbená barva je zelená.', 'Rád staví hrady z kostek.'];
const cesta = () => '/api/zarizeni/' + id;

test.beforeAll(async () => { id = (await pripravit()).medvidek; });

async function prihlasit(page: Page, kdo: typeof SPRAVCE) {
  await prihlasitUI(page, kdo);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
}

async function stav(page: Page) {
  const s: Snapshot = await (await page.request.get('/api/stav')).json();
  const d = s.zarizeni.find((d) => d.id === id);
  if (!d || d.mac !== MEDVIDEK.mac || s.navstevy?.[id]) throw new Error('Zkouška vyžaduje volného simulovaného medvídka.');
  return { d, revize: s.revize_pameti?.[id] };
}

// Na volném simulátoru připravíme zkušební údaje jen v prázdném seznamu. Existující paměť neměníme.
test.beforeEach(async ({ page }) => {
  zalozeno = false;
  await prihlasit(page, SPRAVCE);
  const { d } = await stav(page);
  expect(d.pamet).toEqual([]);
  const r = await page.request.put(cesta(), {
    data: { pamet: fakta, navsteva: null, pred_zmenou: { mac: d.mac, oddeleni: d.oddeleni, hodnoty: { pamet: [] } } },
  });
  expect(r.status()).toBe(200);
  zalozeno = true;
});

test.afterEach(async ({ page }) => {
  if (!zalozeno) return;
  const { d, revize } = await stav(page);
  if (!d.pamet.length) return;
  expect([fakta, fakta.slice(1)]).toContainEqual(d.pamet);
  expect(revize).toMatch(/^[a-f0-9]{64}$/);
  const r = await page.request.delete(cesta() + '/pamet', { data: { navsteva: null, revize_pameti: revize } });
  expect(r.status()).toBe(200);
});

async function pamet(page: Page) {
  await page.goto('/zarizeni?zarizeni=' + id + '&tab=pamet');
  const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
  await expect(panel.getByText(fakta[0], { exact: true })).toBeVisible();
  return {
    panel,
    prvni: panel.getByRole('button', { name: 'Smazat údaj 1', exact: true }),
    vse: panel.getByRole('button', { name: 'Smazat celou paměť v Centru' }),
    dialog: page.getByRole('dialog', { name: 'Smazat údaj z Centra?' }),
    dialogVse: page.getByRole('dialog', { name: 'Smazat celou paměť v Centru?' }),
  };
}

test('na druhé stanici zmizí potvrzení staré položky a na stejném místě zůstane nový údaj', async ({ page, browser }, info) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const a = await pamet(page);
  const druha = await browser.newPage();
  try {
    await prihlasit(druha, SESTRA);
    const b = await pamet(druha);
    await a.prvni.click();
    await expect(a.dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
    await expect(a.dialog).toContainText(fakta[0]);
    await b.prvni.click();
    const zadost = druha.waitForRequest((req) => req.method() === 'DELETE' && req.url().endsWith(cesta() + '/pamet/0'));
    const pred = await stav(page);
    await b.dialog.getByRole('button', { name: 'Smazat údaj', exact: true }).click();
    expect((await zadost).postDataJSON()).toEqual({ navsteva: null, revize_pameti: pred.revize });
    await expect(b.panel.getByText('Centrum potvrdilo smazání.', { exact: true })).toBeVisible();
    await page.bringToFront();
    await expect(a.dialog.getByRole('alert')).toContainText('Paměť se mezitím změnila.');
    await expect(a.dialog.getByRole('button', { name: 'Smazat údaj' })).toHaveCount(0);
    await expect(a.dialog).not.toContainText(fakta[0]);
    await expect(a.dialog.getByRole('button', { name: 'Zpět k seznamu' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('zmena-pameti-320.png'), animations: 'disabled' });
    await a.dialog.getByRole('button', { name: 'Zpět k seznamu' }).click();
    await expect(a.prvni).toHaveAccessibleDescription(fakta[1]);
    expect((await stav(page)).d.pamet).toEqual(fakta.slice(1));
    await a.vse.click();
    await expect(a.dialogVse).toContainText('(1)');
    await expect(a.dialogVse.getByRole('button', { name: 'Zrušit' })).toBeFocused();
    await a.dialogVse.getByRole('button', { name: 'Smazat vše' }).click();
    await expect(a.panel.getByText('V Centru nejsou uložené žádné údaje z rozhovorů.')).toBeVisible();
    expect((await stav(page)).d.pamet).toEqual([]);
  } finally {
    await druha.close();
  }
});

test('při doručení starého požadavku po změně seznamu server odmítne smazat jiný údaj', async ({ page }) => {
  const a = await pamet(page);
  let pocet = 0;
  await page.route('**' + cesta() + '/pamet/0', async (route) => {
    pocet++;
    const data = route.request().postDataJSON();
    const prvni = await page.request.delete(cesta() + '/pamet/0', { data });
    expect(prvni.status()).toBe(200);
    const druhy = await route.fetch();
    expect(druhy.status()).toBe(409);
    await route.fulfill({ response: druhy });
  });
  await a.prvni.click();
  await a.dialog.getByRole('button', { name: 'Smazat údaj', exact: true }).click();
  await expect(a.panel.getByRole('alert')).toContainText('Paměť se mezitím změnila.');
  expect((await stav(page)).d.pamet).toEqual(fakta.slice(1));
  expect(pocet).toBe(1);
});

test('po ztrátě potvrzení se mazání neopakuje ani po doručení nového snímku', async ({ page }) => {
  const a = await pamet(page);
  let pocet = 0;
  await page.route('**' + cesta() + '/pamet', async (route) => {
    pocet++;
    const odpoved = await route.fetch();
    expect(odpoved.status()).toBe(200);
    await route.abort();
  });
  await a.vse.click();
  await a.dialogVse.getByRole('button', { name: 'Smazat vše' }).click();
  await expect(a.panel.getByRole('alert')).toContainText('Centrum nepotvrdilo smazání.');
  await expect(a.panel.getByText('V Centru nejsou uložené žádné údaje z rozhovorů.')).toBeVisible();
  await expect(a.panel.getByText(/Centrum potvrdilo smazání/)).toHaveCount(0);
  expect((await stav(page)).d.pamet).toEqual([]);
  expect(pocet).toBe(1);
});
