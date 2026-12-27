import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { PEVNE_TAJNE, type Snapshot, type StavTajne } from '../src/shared/schema';
import { SPRAVCE, dorucitSnimek, pripravit, prihlasitUI, riditSnimky } from './pomocnici';

test.beforeAll(async () => { await pripravit(); });

const nazev = 'Heslo k Wi-Fi „Odběr“';
const puvodni = 'a'.repeat(64);
const ukazka = '  pouze syntetický příklad  ';

async function otevrit(page: Page, odpoved = 200) {
  const profil = { nazev: 'Odběr', ssid: 'Hugo-Test' };
  const wifi: StavTajne = { klic: 'WIFI_PASS_ODBER', profil, maska: '', nastaveno: false, revize: puvodni };
  const pevne = PEVNE_TAJNE.map((klic) => ({ ...wifi, klic, profil: null }));
  const cteni: string[] = [];
  const zapisy: { cesta: string; revize: string; telo: unknown }[] = [];
  // Žádný dotaz ani zápis klíčů z této zkoušky nesmí dojít k úložišti Centra.
  await page.context().route(/\/api\/tajne(?:[/?].*)?$/, async (route) => {
    const req = route.request();
    const cesta = new URL(req.url()).pathname;
    if (req.method() === 'GET' && cesta === '/api/tajne') {
      cteni.push(cesta);
      return route.fulfill({ json: [...pevne, wifi] });
    }
    if (req.method() !== 'PUT') return route.abort();
    zapisy.push({ cesta, revize: req.headers()['x-hugo-tajne'], telo: req.postDataJSON() });
    if (odpoved === 409) return route.fulfill({ status: 409, json: { chyba: 'Chyba ' + ukazka } });
    Object.assign(wifi, { revize: 'b'.repeat(64), nastaveno: true, maska: '•••••' });
    if (odpoved === 204) return route.fulfill({ status: 204 });
    return route.fulfill({ json: wifi });
  });
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const stav: Snapshot = await (await page.request.get('/api/stav')).json();
  stav.nastaveni.wifi_profily = [profil];
  await riditSnimky(page, stav);
  await page.goto('/nastaveni');
  const sekce = page.getByRole('region', { name: 'Klíče a hesla' });
  const zadat = sekce.getByRole('button', { name: 'Zadat – ' + nazev });
  const zmenit = sekce.getByRole('button', { name: 'Změnit – ' + nazev });
  const ulozit = sekce.getByRole('button', { name: 'Uložit – ' + nazev });
  const pole = sekce.getByLabel(nazev, { exact: true });
  await expect(zadat).toBeEnabled();
  return { cteni, zapisy, stav, profil, sekce, pole, zadat, zmenit, ulozit };
}

test('na úzkém telefonu potvrdí vybranou síť, přenese heslo beze změny a vrátí fokus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const s = await otevrit(page);
  await s.zadat.click();
  await expect(s.pole).toBeFocused();
  await expect(s.pole).toHaveAttribute('type', 'password');
  await expect(s.pole).toHaveAccessibleDescription(/Síť „Hugo-Test“/);
  await expect(s.sekce.getByRole('button', { name: /Zadat – Klíč Soniox/ })).toBeDisabled();
  await s.ulozit.click();
  await expect(s.pole).toBeFocused();
  await expect(s.sekce.getByRole('alert')).toContainText('Zadejte novou hodnotu.');
  expect(s.zapisy).toEqual([]);
  expect(await s.sekce.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  if (process.env.E2E_SHOTS) {
    await s.pole.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ animations: 'disabled', path: join(process.env.E2E_SHOTS, 'heslo-sit-320.png') });
  }
  await s.pole.fill(ukazka);
  await s.ulozit.evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });
  await expect(s.sekce.getByRole('status')).toContainText('Centrum potvrdilo uložení.');
  await expect(s.zmenit).toBeFocused();
  await expect(s.pole).toHaveCount(0);
  await expect(s.sekce).not.toContainText(ukazka.trim());
  expect(s.zapisy).toEqual([{ cesta: '/api/tajne/WIFI_PASS_ODBER', revize: puvodni, telo: { hodnota: ukazka } }]);
  await s.zmenit.click();
  await expect(s.pole).toHaveValue('');
  await s.sekce.getByRole('button', { name: 'Zrušit' }).click();
  await expect(s.zmenit).toBeFocused();
});

for (const status of [204, 409]) {
  test('po odpovědi ' + status + ' zavře zadání a nabídne jen kontrolu stavu bez dalšího zápisu', async ({ page }) => {
    const s = await otevrit(page, status);
    await s.zadat.click();
    await s.pole.fill(ukazka);
    const pred = s.cteni.length;
    await s.ulozit.click();
    const znovu = s.sekce.getByRole('button', { name: 'Načíst stav' });
    await expect(znovu).toBeFocused();
    await expect(s.pole).toHaveCount(0);
    await expect(s.sekce.getByRole('alert')).toContainText(status === 409 ? 'mezitím změnily' : 'Centrum nepotvrdilo uložení');
    await expect(s.sekce).not.toContainText(ukazka.trim());
    await expect(s.sekce.getByRole('button')).toHaveCount(1);
    expect(s.cteni).toHaveLength(pred);
    await znovu.click();
    await expect(status === 409 ? s.zadat : s.zmenit).toBeFocused();
    await expect(s.sekce.getByRole('status')).toContainText('Její obsah nelze ověřit.');
    expect(s.cteni).toHaveLength(pred + 1);
    expect(s.zapisy).toHaveLength(1);
  });
}

test('změna uložené sítě i skrytí okna zahodí rozepsané heslo', async ({ page }) => {
  const s = await otevrit(page);
  await s.zadat.click();
  await s.pole.fill(ukazka);
  s.profil.ssid = 'Zkušební B';
  await dorucitSnimek(page, s.stav);
  await expect(s.pole).toHaveCount(0);
  await expect(s.sekce).toContainText('Síť „Zkušební B“');
  await s.zadat.click();
  await expect(s.pole).toHaveValue('');
  await s.pole.fill(ukazka);
  const skryt = (hidden: boolean) => page.evaluate((skryto) => {
    Object.defineProperty(document, 'hidden', { value: skryto, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await skryt(true);
  await expect(s.pole).toHaveCount(0);
  await skryt(false);
  await s.zadat.click();
  await expect(s.pole).toHaveValue('');
  expect(s.zapisy).toEqual([]);
});

test('při neuloženém profilu počká se změnou hesla a zachová přesný název sítě', async ({ page }) => {
  const s = await otevrit(page);
  const site = page.getByRole('region', { name: 'Wi-Fi profily' });
  const ssid = '  Testovací síť  ';
  const pole = site.getByRole('textbox', { name: /Název sítě/ });
  await pole.fill(ssid);
  await expect(s.zadat).toBeDisabled();
  await page.route('**/api/nastaveni', async (route) => {
    if (route.request().method() !== 'PUT') return route.abort();
    const { wifi_profily } = route.request().postDataJSON();
    s.profil.ssid = wifi_profily[0].ssid;
    await route.fulfill({ json: s.stav.nastaveni });
    await dorucitSnimek(page, s.stav);
  });
  await site.getByRole('button', { name: /Uložit změny/ }).click();
  await expect(s.zadat).toBeEnabled();
  await expect(pole).toHaveValue(ssid);
  expect(s.profil.ssid).toBe(ssid);
  expect(s.zapisy).toEqual([]);
});
