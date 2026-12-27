/** Skutečné Centrum a simulovaný medvídek v dočasné složce. Telefon rodiče nemá cookie personálu. */
import { expect, test, type Page } from '@playwright/test';
import type { PrehledDomova } from '../src/shared/domov';
import type { Snapshot } from '../src/shared/schema';
import { MEDVIDEK, ODDELENI, SESTRA, dorucitSnimek, pripravit, prihlasitUI, riditSnimky, rodic } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

const ceskyDen = (iso: string) => {
  const [rok, mesic, den] = iso.split('-');
  return Number(den) + '. ' + Number(mesic) + '. ' + rok;
};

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
    await expect(okno.getByRole('heading', { name: 'Telefon byl aktivován' })).toBeVisible();
    await expect(okno).not.toContainText(dite);
    await expect(okno.getByRole('img')).toHaveCount(0);
    await expect(page.getByText(kod)).toHaveCount(0);
    await expect(tlacitko(page, 'Zpět k přehledu')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(okno).toHaveCount(0);
    await page.getByRole('searchbox').fill('dvor jach');
    await tlacitko(page, /^Půjčit domů/).click();
    const pujcit = tlacitko(page, 'Potvrdit zápůjčku');
    await expect(pujcit).toBeDisabled();
    await okno.getByLabel('Medvídek', { exact: true }).selectOption(id);
    const stav = await prehled(page);
    const termin = okno.getByLabel('Vrátit do');
    await expect(termin).toHaveValue(ceskyDen(stav.vychoziDo));
    await termin.fill('29. 3. 2020');
    await expect(pujcit).toBeDisabled();
    await termin.fill('31. 4. 2026');
    await expect(termin).toHaveAccessibleDescription('Doplňte platné datum vrácení.');
    await expect(pujcit).toBeDisabled();
    await termin.fill(ceskyDen(stav.dnes));
    const kalendar = tlacitko(page, 'Kalendář vrácení');
    await kalendar.click();
    const volba = page.getByRole('dialog', { name: 'Vyberte datum' });
    await expect(volba).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(volba).toHaveCount(0);
    await expect(termin).toHaveValue(ceskyDen(stav.dnes));
    await expect(kalendar).toBeFocused();
    await termin.fill(ceskyDen(stav.vychoziDo));
    expect(await okno.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    const prikaz = page.waitForRequest((r) => r.url().endsWith('/api/zarizeni/' + id + '/domov'));
    await pujcit.click();
    expect((await prikaz).postDataJSON()).toEqual({
      ucet: stav.ucty[0].id, revize: stav.ucty[0].revize, do: stav.vychoziDo,
      cil: { mac: MEDVIDEK.mac, oddeleni: ODDELENI },
    });
    await expect(okno).toHaveCount(0);
    await expect(tlacitko(page, /^Převzít zpět/)).toBeVisible();
    const zapujcka = (await prehled(page)).zapujcky[id];
    expect(zapujcka.den).toBe(stav.vychoziDo);
    const medvidek = await (await request.get(rodic + '/medvidek', { headers })).json();
    expect(medvidek).toMatchObject({ nazev: MEDVIDEK.nazev, zapujcka: { od: zapujcka.od, do: zapujcka.do, den: stav.vychoziDo }, online: true });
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
    revize: '00000000-0000-4000-8000-000000000001', pripojen: true, aktivace_do: null, zarizeni: null,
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

test('založený účet s prázdnou odpovědí se po kontrole objeví právě jednou', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await otevrit(page);
  const dite = 'Pavlína';
  let pocet = 0;
  try {
    await page.route('**/api/domov/ucty', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      pocet++;
      await route.fetch();
      await route.fulfill({ status: 204 });
    });
    await tlacitko(page, 'Nový účet rodiče').click();
    const okno = page.getByRole('dialog');
    await okno.getByLabel('Jméno a příjmení rodiče').fill('Jana Krátká');
    await okno.getByLabel('Křestní jméno dítěte').fill(dite);
    await tlacitko(page, 'Vytvořit účet').click();
    await expect(okno.getByRole('alert')).toContainText('Centrum nepotvrdilo založení účtu');
    await expect(okno).not.toContainText(/Pavlína|Jana Krátká/);
    await expect(okno.getByRole('button')).toHaveCount(1);
    await expect(tlacitko(page, 'Zkontrolovat přehled')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: dite })).toHaveCount(1);
    expect((await prehled(page)).ucty.filter((u) => u.dite === dite)).toHaveLength(1);
    expect(pocet).toBe(1);
  } finally { await uklidit(page, dite); }
});

test('novější aktivace na jiné stanici skryje opožděný kód před jeho prvním zobrazením', async ({ page }) => {
  await otevrit(page);
  const dite = 'Robert';
  try {
    const data = { oddeleni: ODDELENI, dite, jmeno: 'Tereza Dvořáková' };
    const u = await (await page.request.post('/api/domov/ucty', { data })).json();
    const cesta = '/api/domov/ucty/' + u.id + '/aktivace';
    await tlacitko(page, 'Obnovit zápůjčky').click();
    await tlacitko(page, /^Aktivovat telefon.*Robert/).click();
    await page.evaluate(() => {
      const o = new MutationObserver(() => {
        if (document.querySelector('[role=dialog] img, [role=dialog] [aria-label^="Aktivační kód"]')) {
          document.body.dataset.ukazanyKod = 'ano';
        }
      });
      o.observe(document.body, { childList: true, subtree: true });
    });
    let potvrzeno = false;
    await page.route('**' + cesta, async (route) => {
      const prvni = await route.fetch();
      const { revize } = await prvni.json();
      const druha = await page.request.post(cesta, { data: { revize } });
      potvrzeno = druha.status() === 200;
      await route.fulfill({ response: prvni });
    });
    await tlacitko(page, 'Vystavit kód').click();
    const okno = page.getByRole('dialog');
    await expect(okno.getByRole('alert')).toContainText('Platnost aktivačního kódu se nepodařilo ověřit');
    await expect(okno.getByRole('img')).toHaveCount(0);
    expect(potvrzeno).toBe(true);
    expect(await page.evaluate(() => document.body.dataset.ukazanyKod)).toBeUndefined();
    await tlacitko(page, 'Zkontrolovat přehled').click();
    await expect(tlacitko(page, /^Správa účtu.*Robert/)).toBeVisible();
  } finally { await uklidit(page, dite); }
});

test('jiné párování pod stejným názvem zakáže předání bez odeslání', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await otevrit(page);
  const aktualni = await (await page.request.get('/api/stav')).json() as Snapshot;
  const u = {
    jmeno: 'Jana Krátká', dite: 'Pavlína', oddeleni: ODDELENI, vytvoreno: '2031-02-01T10:00:00Z',
    id: '00000000-0000-4000-8000-000000000001', revize: '00000000-0000-4000-8000-000000000002',
    pripojen: true, aktivace_do: null, zarizeni: null,
  };
  await page.route('**/api/domov', (r) => r.fulfill({ json: {
    pristup: 'pripojeno', dnes: '2031-02-01', vychoziDo: '2031-02-15', zapujcky: {}, ucty: [u],
  } }));
  let pocet = 0;
  await page.route('**/api/zarizeni/' + id + '/domov', (r) => {
    pocet++;
    return r.fulfill({ status: 409 });
  });
  await riditSnimky(page, aktualni);
  await page.goto('/rodice');
  await tlacitko(page, /^Půjčit domů.*Pavlína/).click();
  const okno = page.getByRole('dialog');
  await okno.getByLabel('Medvídek', { exact: true }).selectOption(id);
  await expect(tlacitko(page, 'Potvrdit zápůjčku')).toBeEnabled();
  await expect(okno.getByText(/vrátit do 15\. 2\. 2031/)).toBeVisible();
  await expect(okno.getByText(MEDVIDEK.umisteni, { exact: true })).toBeVisible();
  await expect(okno.getByLabel('Medvídek', { exact: true })).toHaveAccessibleDescription(MEDVIDEK.umisteni);
  await expect(okno.locator('option:checked')).toHaveText(MEDVIDEK.nazev);
  await expect(okno).toHaveCSS('opacity', '1');
  expect(await okno.evaluate((e) => {
    const pozadi = e.parentElement!.previousElementSibling!;
    const barva = getComputedStyle(pozadi).backgroundColor;
    return /^rgb\(/.test(barva) && e.scrollWidth <= e.clientWidth;
  })).toBe(true);
  await page.screenshot({ path: info.outputPath('vyber-domu-320.png'), animations: 'disabled' });
  await dorucitSnimek(page, {
    ...aktualni, zarizeni: aktualni.zarizeni.map((d) => d.id === id ? { ...d, mac: '02:00:00:00:00:07' } : d),
  });
  await expect(okno.getByRole('status')).toContainText('Párování nebo oddělení se mezitím změnilo');
  await dorucitSnimek(page, aktualni);
  await expect(okno.getByRole('status')).toContainText('Párování nebo oddělení se mezitím změnilo');
  await expect(okno).not.toContainText(/Jana Krátká|Pavlína/);
  await expect(tlacitko(page, 'Potvrdit zápůjčku')).toHaveCount(0);
  await expect(tlacitko(page, 'Zkontrolovat přehled')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(okno).toHaveCount(0);
  expect(pocet).toBe(0);
});

test('ztracené potvrzení předání i vrácení vede ke kontrole bez dalšího resetu medvídka', async ({ page, request }, info) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await otevrit(page);
  const dite = 'Bohdan';
  const okno = page.getByRole('dialog');
  const cesta = '/api/zarizeni/' + id + '/domov';
  const predani: number[] = [];
  const vraceni: number[] = [];
  try {
    const data = { oddeleni: ODDELENI, dite, jmeno: 'Tereza Dvořáková' };
    const u = await (await page.request.post('/api/domov/ucty', { data })).json();
    const a = await page.request.post('/api/domov/ucty/' + u.id + '/aktivace', { data: { revize: u.revize } });
    const { kod } = await a.json();
    expect((await request.post(rodic + '/aktivovat', { data: { kod, pin: '482673' } })).status()).toBe(200);
    await tlacitko(page, 'Obnovit zápůjčky').click();
    await page.route('**' + cesta, async (route) => {
      const r = await route.fetch();
      predani.push(r.status());
      await route.fulfill({ status: 204 });
    });
    await page.route('**' + cesta + '/konec', async (route) => {
      const r = await route.fetch();
      vraceni.push(r.status());
      await route.fulfill({ json: { ok: false } });
    });

    await page.getByRole('searchbox').fill('Bohdan');
    await tlacitko(page, /^Půjčit domů.*Bohdan/).click();
    await okno.getByLabel('Medvídek', { exact: true }).selectOption(id);
    await tlacitko(page, 'Potvrdit zápůjčku').click();
    await expect(okno.getByRole('alert')).toContainText('Medvídka zatím nepředávejte');
    await expect(okno.getByRole('button')).toHaveCount(1);
    await expect(tlacitko(page, 'Zkontrolovat přehled')).toBeFocused();
    await expect(page.getByText(/^Zápůjčka je potvrzená/)).toHaveCount(0);
    expect(await okno.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('overeni-zapujcky-320.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('searchbox')).toHaveValue('');
    await tlacitko(page, /^Převzít zpět.*Bohdan/).click();
    await okno.getByRole('checkbox').check();
    await tlacitko(page, 'Potvrdit vrácení').click();
    await expect(okno.getByRole('alert')).toContainText('Centrum nepotvrdilo vrácení');
    await expect(page.getByText('Medvídek je zpátky na oddělení.')).toHaveCount(0);
    await expect(tlacitko(page, 'Zkontrolovat přehled')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tlacitko(page, /^Půjčit domů.*Bohdan/)).toBeVisible();
    expect((await prehled(page)).zapujcky[id]).toBeUndefined();
    expect(predani).toEqual([200]);
    expect(vraceni).toEqual([200]);
  } finally { await uklidit(page, dite); }
});

test('neplatný přehled skryje aktivační kód a obnovení ho samo neodhalí', async ({ page }) => {
  await otevrit(page);
  const dite = 'Běla';
  try {
    await page.request.post('/api/domov/ucty', { data: { oddeleni: ODDELENI, dite, jmeno: 'Tereza Dvořáková' } });
    await tlacitko(page, 'Obnovit zápůjčky').click();
    await tlacitko(page, /^Aktivovat telefon.*Běla/).click();
    await tlacitko(page, 'Vystavit kód').click();
    const okno = page.getByRole('dialog');
    await expect(okno.getByRole('img')).toBeVisible();
    const puvodni = await prehled(page);
    const cesta = '**/api/domov';
    await page.route(cesta, (r) => r.fulfill({ json: { ...puvodni, ucty: [...puvodni.ucty, ...puvodni.ucty] } }));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(okno.getByRole('alert')).toContainText('Kód nepředávejte');
    await expect(okno.getByRole('img')).toHaveCount(0);
    await page.unroute(cesta);
    const obnoveno = page.waitForResponse((r) => r.url().endsWith('/api/domov') && r.status() === 200);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await obnoveno;
    await expect(page.getByText(/Přehled se nepodařilo aktualizovat/)).toHaveCount(0);
    await expect(okno.getByRole('img')).toHaveCount(0);
    await expect(okno.getByText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/)).toHaveCount(0);
    await expect(tlacitko(page, 'Zkontrolovat přehled')).toBeFocused();
  } finally { await uklidit(page, dite); }
});
