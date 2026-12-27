/** Skutečné Centrum a simulovaný medvídek v dočasné složce. Telefon rodiče nemá cookie personálu. */
import { expect, test, type Page } from '@playwright/test';
import type { PrehledDomova } from '../src/shared/domov';
import { MEDVIDEK, ODDELENI, SESTRA, pripravit, prihlasitUI, rodic } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

const prehled = async (page: Page): Promise<PrehledDomova> => (await page.request.get('/api/domov')).json();
const tlacitko = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

async function otevrit(page: Page) {
  await prihlasitUI(page, SESTRA);
  await page.getByRole('link', { name: 'Zápůjčky domů' }).click();
  await expect(page.getByRole('heading', { name: 'Zápůjčky domů' })).toBeVisible();
  await expect(tlacitko(page, 'Nový účet rodiče')).toBeEnabled();
}

async function uklidit(page: Page, dite: string) {
  const stav = await prehled(page);
  const u = stav.ucty.find((ucet) => ucet.dite === dite);
  if (!u) return;
  if (u.zarizeni === id) {
    await page.request.post('/api/zarizeni/' + id + '/domov/konec', { data: { ucet: u.id, od: stav.zapujcky[id].od } });
  }
  const po = (await prehled(page)).ucty.find((ucet) => ucet.id === u.id);
  if (po) await page.request.delete('/api/domov/ucty/' + u.id, { data: { revize: po.revize } });
}

test('zápůjčka přes aktivovaný telefon končí až potvrzeným vrácením medvídka', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await otevrit(page);
  const okno = page.getByRole('dialog');
  const dite = 'Jáchym';
  try {
    await tlacitko(page, 'Nový účet rodiče').click();
    await okno.getByLabel('Jméno a příjmení rodiče').fill('Věra Dvořáková');
    await okno.getByLabel('Křestní jméno dítěte').fill(dite);
    await expect(okno.getByLabel('Oddělení')).toHaveValue(ODDELENI);
    await tlacitko(page, 'Vytvořit účet').click();
    await tlacitko(page, 'Vystavit kód').click();
    await expect(okno).toContainText('„Můj Hugo“');
    await expect(okno).toContainText('„Hugo domů“');
    const kod = await okno.getByText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/).innerText();
    await expect(okno.getByRole('img', { name: /Aktivační QR kód/ })).toBeVisible();
    await expect(okno.getByText(new URL(rodic).origin, { exact: true })).toBeVisible();
    expect(await okno.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect(await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage]))).not.toContain(kod.replace('-', ''));
    expect((await request.get('/api/domov')).status()).toBe(401);
    const aktivace = await request.post(rodic + '/aktivovat', { data: { kod, pin: '482673' } });
    expect(aktivace.status()).toBe(200);
    const { token } = await aktivace.json();
    const headers = { authorization: 'Bearer ' + token };
    await expect(okno).toHaveCount(0);
    await expect(page.getByText(kod)).toHaveCount(0);
    await page.getByRole('searchbox').fill('dvor jach');
    await tlacitko(page, /^Půjčit domů/).click();
    const pujcit = tlacitko(page, 'Potvrdit zápůjčku');
    await expect(pujcit).toBeDisabled();
    await okno.getByLabel('Medvídek', { exact: true }).selectOption(id);
    const stav = await prehled(page);
    const termin = okno.getByLabel('Vrátit do');
    await expect(termin).toHaveValue(stav.vychoziDo);
    await termin.fill('2020-03-29');
    await expect(pujcit).toBeDisabled();
    await termin.fill(stav.vychoziDo);
    expect(await okno.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await pujcit.click();
    await expect(okno).toHaveCount(0);
    await expect(tlacitko(page, /^Převzít zpět/)).toBeVisible();
    const zapujcka = (await prehled(page)).zapujcky[id];
    expect(zapujcka.den).toBe(stav.vychoziDo);
    const medvidek = await (await request.get(rodic + '/medvidek', { headers })).json();
    expect(medvidek).toMatchObject({ nazev: MEDVIDEK.nazev, zapujcka: { od: zapujcka.od }, online: true });
    const zmena = { headers, data: { od: zapujcka.od, hlasitost: 35 } };
    expect((await request.put(rodic + '/medvidek/nastaveni', zmena)).status()).toBe(200);
    expect((await (await page.request.get('/api/stav')).json()).zarizeni).toEqual([]);
    expect((await page.request.post('/api/zarizeni/' + id + '/vratit', { data: { navsteva: null } })).status()).toBe(409);
    await tlacitko(page, /^Převzít zpět/).click();
    await expect(tlacitko(page, 'Potvrdit vrácení')).toBeDisabled();
    await okno.getByRole('checkbox').check();
    await tlacitko(page, 'Potvrdit vrácení').click();
    await expect(okno).toHaveCount(0);
    await expect(tlacitko(page, /^Půjčit domů/)).toBeVisible();
    expect(await (await request.get(rodic + '/medvidek', { headers })).json()).toEqual({ zapujcka: null });
    expect((await request.put(rodic + '/medvidek/nastaveni', zmena)).status()).toBe(409);
    await tlacitko(page, /^Správa účtu/).click();
    await tlacitko(page, 'Odhlásit telefon').click();
    await expect(tlacitko(page, 'Zrušit')).toBeFocused();
    await tlacitko(page, 'Odhlásit telefon').click();
    await expect(okno).toHaveCount(0);
    expect((await request.get(rodic + '/ja', { headers })).status()).toBe(401);
    await tlacitko(page, /^Aktivovat telefon/).click();
    await tlacitko(page, 'Smazat účet').click();
    await tlacitko(page, 'Smazat účet').click();
    await expect(okno).toHaveCount(0);
    await expect(page.getByText(dite)).toHaveCount(0);
    expect((await prehled(page)).ucty).toEqual([]);
    const navigace = page.getByRole('navigation', { name: 'Hlavní navigace' });
    const zprava = page.getByRole('status').filter({ hasText: 'Účet rodiče je smazaný' });
    await expect(zprava).toBeVisible();
    const poloha = await zprava.boundingBox();
    expect(poloha!.y + poloha!.height).toBeLessThan((await navigace.boundingBox())!.y);
    await navigace.getByRole('link', { name: 'Medvídci' }).click();
    await expect(tlacitko(page, 'Vydat: ' + MEDVIDEK.nazev)).toBeEnabled();
  } finally {
    await uklidit(page, dite);
  }
});

test('kód zmizí při odchodu a novější aktivaci nelze zrušit starším formulářem', async ({ page }) => {
  await otevrit(page);
  const data = { oddeleni: ODDELENI, dite: 'Žofie', jmeno: 'Tereza Dvořáková' };
  const u = await (await page.request.post('/api/domov/ucty', { data })).json();
  const cesta = '/api/domov/ucty/' + u.id;
  const okno = page.getByRole('dialog');
  try {
    await tlacitko(page, 'Obnovit zápůjčky').click();
    await tlacitko(page, /^Aktivovat telefon/).click();
    await tlacitko(page, 'Vystavit kód').click();
    const kod = await okno.getByText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/).innerText();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await expect(okno).toHaveCount(0);
    await tlacitko(page, /^Správa účtu/).click();
    await expect(page.getByText(kod)).toHaveCount(0);
    await tlacitko(page, 'Zrušit kód').click();
    const { revize } = (await prehled(page)).ucty.find((x) => x.id === u.id)!;
    const nove = await page.request.post(cesta + '/aktivace', { data: { revize } });
    expect(nove.status()).toBe(200);
    expect((await page.request.delete(cesta, { data: { revize } })).status()).toBe(409);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(okno.getByRole('status')).toContainText('mezitím změnil');
    await expect(tlacitko(page, 'Zrušit kód')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await tlacitko(page, 'Zamknout obrazovku').click();
    const zamek = page.getByRole('dialog', { name: 'Obrazovka je zamčená' });
    await expect(zamek).toBeVisible();
    await expect(page.getByText(data.dite)).toHaveCount(0);
    await zamek.getByLabel('Heslo', { exact: true }).fill(SESTRA.heslo);
    await zamek.getByRole('button', { name: 'Odemknout', exact: true }).click();
    await expect(zamek).toBeHidden();
    await expect(okno).toHaveCount(0);
  } finally {
    await uklidit(page, data.dite);
  }
});

test('dvě shodná jména rozliší číslo účtu, dočasně zamčený telefon nemůže dostat novou zápůjčku', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  const zaklad = {
    jmeno: 'Tereza Dvořáková', dite: 'Žofie', oddeleni: ODDELENI, vytvoreno: '2026-02-01T10:00:00Z',
    revize: 'zmena', pripojen: true, aktivace_do: null, zarizeni: null,
  };
  await page.route('**/api/domov', (r) => r.fulfill({ json: {
    pristup: 'pripojeno', dnes: '2026-02-01', vychoziDo: '2026-02-15', zapujcky: {},
    ucty: [
      { ...zaklad, id: 'afe65526-1111-4111-8111-012345678901', zamceno_do: '2026-02-01T10:15:00Z' },
      { ...zaklad, id: '635ad469-2222-4222-8222-012345678901' },
    ],
  } }));
  await otevrit(page);
  const zamceny = page.locator('li').filter({ hasText: 'AFE65526' });
  await expect(zamceny).toContainText('Telefon zamčený do');
  const pujcit = new RegExp('^Půjčit domů.*' + ODDELENI);
  await expect(zamceny.getByRole('button', { name: pujcit })).toBeDisabled();
  await expect(page.locator('li').filter({ hasText: '635AD469' }).getByRole('button', { name: pujcit })).toBeEnabled();
  await zamceny.getByRole('button', { name: /Správa účtu/ }).click();
  const okno = page.getByRole('dialog');
  await expect(okno).toContainText('AFE65526');
  await expect(okno).toContainText('po chybném PINu');
  expect(await okno.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});
