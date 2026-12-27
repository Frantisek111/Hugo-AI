import { expect, test, type Page } from '@playwright/test';
import type { Lekce, StavUceni } from '../src/shared/uceni';
import type { Snapshot } from '../src/shared/schema';
import { dorucitSnimek, pripravit, riditSnimky, SESTRA, SPRAVCE } from './pomocnici';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test.beforeAll(async () => { await pripravit(); });

const revize = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const lekce: Lekce = {
  id: 'e87f2189c469', druh: 'fungovalo', skupina: 'ekg', text: 'nálepky nejdřív medvídkovi',
  pocet_rozhovoru: 3, efekt: { s: -0.5, bez: null }, zapnuto: true,
};
const navrh = '- Při EKG nabídni, že si nálepky nejdřív vyzkoušíš ty.';
const puvodni: StavUceni = {
  demo: false, vynechano: false, hodnoceni: { celkem: 4, dulezite: 1, posledni: '2026-04-04T08:30:00Z' },
  lekce: [lekce], navrh, revize: revize(1), schvaleno: null, historie: [],
};
const prvni = { cislo: 1, kdo: SPRAVCE.jmeno, cas: '2026-04-04T08:31:00Z' };
const druha = { ...prvni, cislo: 2, cas: '2026-04-04T08:32:00Z', odvolano: true as const };
const schvaleno = { ...prvni, text: navrh };
const platny = { ...puvodni, revize: revize(2), schvaleno, historie: [prvni] };
const vypnuto = { ...platny, revize: revize(3), lekce: [{ ...lekce, zapnuto: false }], navrh: '' };
const odvolano = { ...vypnuto, revize: revize(4), schvaleno: null, historie: [druha, prvni] };
const uprava = '/api/uceni/lekce/' + lekce.id;
const potvrzeni = '/api/uceni/schvalit';
const schvalit = 'Schválit a poslat';
const odvolat = 'Odvolat všechny rady';

type Odpoved = { stav: StavUceni; kod?: number; telo?: unknown };
async function otevrit(page: Page, stav: StavUceni, odpovedi: Odpoved[], kdo = SPRAVCE) {
  const { osobni_cislo, heslo } = kdo;
  const r = await page.request.post('/api/ucet/prihlasit', { data: { osobni_cislo, heslo } });
  expect(r.status()).toBe(200);
  const pohled = (await r.json()).revize_pohledu;
  expect(pohled).toBeTruthy();
  const zapisy: unknown[] = [];
  await page.route(/\/api\/uceni(?:\/|$)/, async route => {
    const req = route.request();
    const cesta = new URL(req.url()).pathname;
    const metoda = req.method();
    if (metoda === 'GET') {
      if (cesta === '/api/uceni') return route.fulfill({ json: stav });
      if (cesta === '/api/uceni/verze/1') return route.fulfill({ json: schvaleno });
      return route.fulfill({ status: 404 });
    }
    const dalsi = odpovedi[zapisy.length];
    zapisy.push([metoda, cesta, req.postDataJSON(), req.headers()['x-hugo-pohled'] === pohled]);
    if (!dalsi) return route.fulfill({ status: 500 });
    stav = dalsi.stav;
    return route.fulfill({ status: dalsi.kod ?? 200, json: dalsi.telo ?? stav });
  });
  await page.goto('/nastaveni/uceni');
  const prepinac = page.getByRole('switch', { name: 'EKG – nálepky nejdřív medvídkovi', exact: true });
  await expect(prepinac).toBeVisible();
  return { prepinac, zapisy, pohled };
}

async function kontrola(page: Page, akce: typeof schvalit | typeof odvolat) {
  await page.getByRole('button', { name: akce, exact: true }).click();
  const souhlas = akce === schvalit;
  const dialog = page.getByRole('dialog', { name: souhlas ? 'Schválit rady pro medvídky?' : 'Odvolat všechny rady?' });
  await expect(dialog.getByRole('region', { name: souhlas ? 'Rady ke schválení' : 'Rady k odvolání' })).toHaveText(navrh);
  await expect(dialog.getByRole('button', { name: 'Zpět k návrhu' })).toBeFocused();
  return dialog.getByRole('button', { name: akce, exact: true });
}

const stavovyText = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

test('správce kontroluje znění i odvolání zvlášť, vypnutí lekce nemění platnou verzi', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const { prepinac, zapisy } = await otevrit(page, puvodni, [{ stav: platny }, { stav: vypnuto }, { stav: odvolano }]);
  await expect(page.getByText('S postupem −0,5 bodu. Pro srovnání chybí údaje bez postupu.')).toBeVisible();
  await kontrola(page, schvalit);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: schvalit })).toBeFocused();
  expect(zapisy).toEqual([]);

  const potvrdit = await kontrola(page, schvalit);
  await expect(potvrdit).toBeInViewport({ ratio: 0.99 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('rady-kontrola-320.png'), animations: 'disabled' });
  await page.keyboard.press('Tab');
  await expect(potvrdit).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(stavovyText(page, 'Verze 1 je schválená.')).toBeVisible();
  await prepinac.click();
  await expect(stavovyText(page, 'Výběr je uložený.')).toBeVisible();
  await expect(prepinac).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('region', { name: 'Schválená verze' })).toContainText(navrh);
  expect(zapisy).toHaveLength(2);
  const odebrat = await kontrola(page, odvolat);
  await odebrat.click();
  await expect(stavovyText(page, 'Rady jsou v Centru odvolané.')).toBeVisible();
  await expect(page.getByText('Odvolání všech rad', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Verze 1.*Zobrazit text/ }).click();
  await expect(page.getByRole('region', { name: 'Text verze 1' })).toHaveText(navrh);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(zapisy).toEqual([
    ['POST', potvrzeni, { text: navrh, revize: revize(1) }, true],
    ['PUT', uprava, { zapnuto: false, revize: revize(2) }, true],
    ['POST', potvrzeni, { text: '', revize: revize(3) }, true],
  ]);
});

test('po konfliktu i ztrátě potvrzení čeká na ruční kontrolu a neodesílá změnu znovu', async ({ page }, info) => {
  const { prepinac, zapisy } = await otevrit(page, platny, [
    { stav: vypnuto, kod: 409, telo: { chyba: 'Conflict from gateway' } },
    { stav: odvolano, telo: {} },
  ]);
  const obnovit = page.getByRole('button', { name: 'Obnovit návrh', exact: true });
  await prepinac.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('alert').filter({ hasText: 'Návrh se mezitím změnil.' })).toBeVisible();
  await expect(page.getByText('Conflict from gateway')).toHaveCount(0);
  await expect(obnovit).toBeFocused();
  await expect(prepinac).toBeDisabled();
  await expect(prepinac).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: info.outputPath('rady-spor.png'), animations: 'disabled' });
  await page.keyboard.press('Enter');
  await expect(stavovyText(page, 'Návrh je obnovený.')).toBeVisible();
  await expect(prepinac).toHaveAttribute('aria-checked', 'false');
  await kontrola(page, odvolat);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(zapisy).toHaveLength(1);
  const odebrat = await kontrola(page, odvolat);
  await odebrat.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Změnu se nepodařilo ověřit.' })).toBeVisible();
  await expect(obnovit).toBeFocused();
  await expect(page.getByRole('button', { name: odvolat })).toBeDisabled();
  await expect(stavovyText(page, 'Rady jsou v Centru odvolané.')).toHaveCount(0);
  await expect(page.getByText('Odvolání všech rad', { exact: true })).toHaveCount(0);
  await obnovit.click();
  await expect(stavovyText(page, 'Návrh je obnovený.')).toBeVisible();
  await expect(page.getByText('Odvolání všech rad', { exact: true })).toBeVisible();
  await expect(stavovyText(page, 'Rady jsou v Centru odvolané.')).toHaveCount(0);
  expect(zapisy).toEqual([
    ['PUT', uprava, { zapnuto: false, revize: revize(2) }, true],
    ['POST', potvrzeni, { text: '', revize: revize(3) }, true],
  ]);
});

test('sestra může rady číst, změny odmítne i skutečné Centrum', async ({ page }) => {
  const { prepinac, zapisy, pohled } = await otevrit(page, vypnuto, [], SESTRA);
  await expect(prepinac).toBeDisabled();
  await expect(page.getByText('Lekce vybírá a schvaluje správce.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /Schválit a poslat|Odvolat všechny rady|Přidat ukázková/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Schválená verze' })).toContainText(navrh);
  // page.request jde přímo do zkušebního Centra, mimo náhradu prohlížeče.
  const headers = { 'X-Hugo-Pohled': pohled };
  expect((await page.request.put(uprava, { headers, data: { zapnuto: true, revize: vypnuto.revize } })).status()).toBe(403);
  expect((await page.request.post(potvrzeni, { headers, data: { text: '', revize: vypnuto.revize } })).status()).toBe(403);
  expect(zapisy).toHaveLength(0);
});

test('naléhavé přivolání má přednost i v posledním kroku kontroly rad', async ({ page }) => {
  const { zapisy } = await otevrit(page, puvodni, []);
  const stav = await (await page.request.get('/api/stav')).json() as Snapshot;
  await riditSnimky(page, stav);
  await page.reload();
  const odeslat = await kontrola(page, schvalit);
  await page.keyboard.press('Tab');
  await expect(odeslat).toBeFocused();
  await dorucitSnimek(page, {
    ...stav,
    upozorneni: [{
      id: 'zkouska-rady', zarizeni: stav.zarizeni[0].id, nazev_zarizeni: 'Bruno', umisteni: 'Odběry',
      cas: new Date().toISOString(), uroven: 'nalehave', popis: 'Zkušební přivolání', citace: '',
      zdroj: 'medvidek', stav: 'nove', volat: true, eskalovano: false, ponechat: false,
    }],
  });
  const volani = page.getByRole('alertdialog');
  await expect(volani.locator('[data-prvni]').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(volani).toBeVisible();
  // Ani zpožděná událost z překrytého ovládacího prvku nesmí potvrdit návrh.
  await odeslat.dispatchEvent('click');
  await dorucitSnimek(page, stav);
  await expect(volani).toHaveCount(0);
  await expect(odeslat).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(zapisy).toEqual([]);
});
