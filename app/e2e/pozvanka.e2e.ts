import { expect, test, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import type { Upozorneni } from '../src/shared/udalosti';
import { ODDELENI, SESTRA, dorucitSnimek, pripravit, prihlasitUI, riditSnimky, rodic, ukliditCekajici } from './pomocnici';

test.beforeAll(async () => { await pripravit(); });

async function navsteva(page: Page) {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const r = await page.request.post('/api/navstevy', {
    data: { jmeno: 'Tereza', vek: '9', oddeleni: ODDELENI, vysetreni: 'odber' },
  });
  const { id } = await r.json();
  await page.goto('/navstevy');
  const otevrit = page.locator('li').filter({ has: page.getByRole('heading', { name: /Tereza/ }) })
    .getByRole('button', { name: 'Pozvat rodiče' });
  await expect(otevrit).toBeVisible();
  const okno = page.getByRole('dialog', { name: 'Pozvat rodiče' });
  return { id, otevrit, okno, url: '/api/navstevy/' + id, kod: okno.getByText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/) };
}

test('první kód vidí sestra jednou, nahrazení i ukončení přístupu vyžadují potvrzení', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  const { id, otevrit, kod, okno } = await navsteva(page);
  try {
    await otevrit.click();
    await expect(okno).toContainText('Tereza, 9 let');
    const puvodni = await kod.innerText();
    await expect(okno.getByText(new URL(rodic).origin, { exact: true })).toBeVisible();
    await expect(okno.getByRole('img', { name: /QR kód/ })).toBeVisible();
    expect(await okno.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const { token } = await (await page.request.post(rodic + '/pripojit', { data: { kod: puvodni } })).json();
    const headers = { authorization: 'Bearer ' + token };
    await okno.getByRole('button', { name: 'Zavřít' }).click();
    await expect(okno).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage]))).not.toContain(puvodni.replace('-', ''));
    await otevrit.click();
    await expect(kod).toHaveCount(0);
    await expect(okno.getByText(new URL(rodic).origin, { exact: true })).toHaveCount(0);
    await okno.getByRole('button', { name: 'Nový kód' }).click();
    await expect(okno.getByRole('button', { name: 'Ponechat přístup' })).toBeFocused();
    await page.keyboard.press('Enter');
    expect((await page.request.get(rodic + '/navsteva', { headers })).status()).toBe(200);
    await okno.getByRole('button', { name: 'Nový kód' }).click();
    await okno.getByRole('button', { name: 'Nahradit kód' }).click();
    await expect(kod).toBeVisible();
    expect(await kod.innerText()).not.toBe(puvodni);
    expect((await page.request.get(rodic + '/navsteva', { headers })).status()).toBe(401);
    const novyKod = await kod.innerText();
    await okno.getByRole('button', { name: 'Zneplatnit' }).click();
    await expect(okno.getByRole('button', { name: 'Ponechat přístup' })).toBeFocused();
    await okno.getByRole('button', { name: 'Odebrat přístup' }).click();
    await expect(okno.getByRole('status')).toContainText('Přístup rodiče skončil');
    expect((await page.request.post(rodic + '/pripojit', { data: { kod: novyKod } })).status()).toBe(404);
  } finally {
    await ukliditCekajici(page, id);
  }
});

test('starší potvrzení nemůže nahradit ani zrušit novější kód jiné stanice', async ({ page }) => {
  const { id, otevrit, okno, url, kod } = await navsteva(page);
  try {
    const cesta = url + '/rodic';
    const prvni = page.waitForResponse((r) => r.url().endsWith(cesta) && r.request().method() === 'POST');
    await otevrit.click();
    const { revize } = await (await prvni).json();
    await expect(kod).toBeVisible();
    await okno.getByRole('button', { name: 'Zneplatnit' }).click();
    const nova = await page.request.post(cesta, { data: { revize } });
    expect(nova.status()).toBe(200);
    expect((await page.request.post(cesta, { data: { revize } })).status()).toBe(409);
    expect((await page.request.delete(cesta, { data: { revize } })).status()).toBe(409);
    expect((await page.request.post(cesta)).status()).toBe(409);
    expect((await page.request.post(url + '/uzavrit', { data: { revize } })).status()).toBe(409);
    expect((await page.request.post(url + '/uzavrit')).status()).toBe(409);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(okno.getByRole('alert')).toContainText('mezitím změnil');
    await expect(okno.getByRole('button', { name: 'Odebrat přístup' })).toHaveCount(0);
    await expect(kod).toHaveCount(0);
    expect((await page.request.post(rodic + '/pripojit', { data: { kod: (await nova.json()).kod } })).status()).toBe(200);
    await page.keyboard.press('Escape');
    await expect(otevrit).toBeFocused();
  } finally {
    await ukliditCekajici(page, id);
  }
});

test('výpadek čekárny skryje otevřený kód i při běžícím živém spojení', async ({ page }) => {
  const { id, otevrit, kod, okno } = await navsteva(page);
  try {
    await otevrit.click();
    await expect(kod).toBeVisible();
    await expect(okno.getByRole('img')).toBeVisible();
    const dotaz = '**/api/navstevy?stav=ceka';
    await page.route(dotaz, (r) => r.fulfill({ status: 503, json: { chyba: 'Čekárna je dočasně nedostupná.' } }));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(okno.getByRole('alert')).toContainText('návštěvu se nepodařilo ověřit');
    await expect(kod).toHaveCount(0);
    await expect(okno.getByRole('img')).toHaveCount(0);
    await expect(okno.getByRole('button', { name: /Nový kód|Zneplatnit/ })).toHaveCount(0);
    await page.unroute(dotaz);
    await okno.getByRole('button', { name: 'Zkusit znovu' }).click();
    await expect(okno.getByRole('button', { name: 'Nový kód' })).toBeVisible();
    await expect(kod).toHaveCount(0);
    await expect(okno.getByRole('img')).toHaveCount(0);
  } finally {
    await ukliditCekajici(page, id);
  }
});

test('neshodný QR po skutečném vystavení pozvánky nezobrazí ani jeden kód', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 750 });
  const { id, otevrit, url, okno, kod } = await navsteva(page);
  try {
    let pocet = 0;
    await page.route('**' + url + '/rodic', async (route) => {
      pocet++;
      const r = await route.fetch();
      const p = await r.json();
      const jiny = p.kod === 'ABC234' ? 'XYZ789' : 'ABC234';
      await route.fulfill({ json: { ...p, qr: { ...p.qr, kod: jiny } } });
    });
    await otevrit.click();
    await expect(okno.getByRole('alert')).toContainText('Centrum nepotvrdilo pozvánku');
    await expect(kod).toHaveCount(0);
    await expect(okno.getByRole('img')).toHaveCount(0);
    await expect(okno.getByRole('button')).toHaveCount(1);
    await expect(okno.getByRole('button', { name: 'Zavřít' })).toBeFocused();
    expect(await okno.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('overeni-pozvanky-320.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(page.getByText('Rodič má pozvánku')).toBeVisible();
    await otevrit.click();
    await expect(okno).toContainText('Původní kód nelze znovu zobrazit.');
    await expect(kod).toHaveCount(0);
    expect(pocet).toBe(1);
  } finally { await ukliditCekajici(page, id); }
});

test('prázdná odpověď na odebrání nezakryje trvající přístup ani neumožní opakované odeslání', async ({ page }) => {
  const { id, otevrit, url, okno, kod } = await navsteva(page);
  try {
    await otevrit.click();
    await expect(kod).toBeVisible();
    let pocet = 0;
    await page.route('**' + url + '/rodic', (route) => {
      if (route.request().method() !== 'DELETE') return route.continue();
      pocet++;
      return route.fulfill({ status: 204 });
    });
    await okno.getByRole('button', { name: 'Zneplatnit' }).click();
    await okno.getByRole('button', { name: 'Odebrat přístup' }).click();
    await expect(okno.getByRole('alert')).toContainText('Centrum nepotvrdilo odebrání přístupu');
    await expect(okno.getByText(/Přístup rodiče skončil/)).toHaveCount(0);
    await expect(kod).toHaveCount(0);
    await expect(okno.getByRole('button')).toHaveCount(1);
    await expect(okno.getByRole('button', { name: 'Zavřít' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(okno).toHaveCount(0);
    await expect(page.getByText('Rodič má pozvánku')).toBeVisible();
    await otevrit.click();
    await expect(okno.getByRole('button', { name: 'Zneplatnit' })).toBeVisible();
    expect(pocet).toBe(1);
  } finally { await ukliditCekajici(page, id); }
});

test('opožděná odpověď nepřepíše novější revizi v čekárně ani krátce neukáže starý kód', async ({ page }) => {
  const { id, otevrit, url, okno, kod } = await navsteva(page);
  try {
    await page.evaluate(() => {
      const o = new MutationObserver(() => {
        if (document.querySelector('[role=dialog] img, [role=dialog] [aria-label^="Kód "]')) {
          document.body.dataset.ukazanyKod = 'ano';
        }
      });
      o.observe(document.body, { childList: true, subtree: true });
    });
    let potvrzeno = false;
    await page.route('**' + url + '/rodic', async (route) => {
      const prvni = await route.fetch();
      const { revize } = await prvni.json();
      const dalsi = await page.request.post(url + '/rodic', { data: { revize } });
      potvrzeno = dalsi.status() === 200;
      await route.fulfill({ response: prvni });
    });
    await otevrit.click();
    await expect(okno.getByRole('alert')).toContainText('Přístup rodiče se mezitím změnil.');
    expect(potvrzeno).toBe(true);
    await expect(kod).toHaveCount(0);
    expect(await page.evaluate(() => document.body.dataset.ukazanyKod)).toBeUndefined();
  } finally { await ukliditCekajici(page, id); }
});

test('během předání kódu zůstane volání naléhavé, podrobnosti uvidí až personál', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const { id, otevrit, okno, kod } = await navsteva(page);
  try {
    const stav = await (await page.request.get('/api/stav')).json() as Snapshot;
    await riditSnimky(page, stav);
    await page.reload();
    await otevrit.click();
    await expect(kod).toBeVisible();
    await page.mouse.click(4, 12);
    await expect(kod).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await okno.evaluate((e) => {
      const pozadi = e.parentElement!.previousElementSibling!;
      return /^rgb\(/.test(getComputedStyle(pozadi).backgroundColor);
    })).toBe(true);
    const zmeny: string[] = [];
    await page.route('**/api/upozorneni/**', (r) => {
      zmeny.push(r.request().method());
      return r.fulfill({ status: 409 });
    });
    const prosba: Upozorneni = {
      id: 'zkouska-prosba', zarizeni: stav.zarizeni[0].id, nazev_zarizeni: 'Oliver', umisteni: 'pokoj 15',
      cas: new Date().toISOString(), uroven: 'dulezite', popis: 'Ema čeká na pití', citace: '',
      zdroj: 'medvidek', stav: 'nove', volat: true, prosba: true, eskalovano: false, ponechat: false,
    };
    await dorucitSnimek(page, { ...stav, upozorneni: [prosba] });
    const pruh = page.locator('[data-prubeh-privolani]');
    await expect(pruh.getByRole('alert')).toHaveText('Nová prosba');
    await expect(pruh).not.toContainText(/Ema|Oliver|pokoj 15|pití/);
    await expect(pruh.getByRole('button', { name: 'Zobrazit pro personál' })).toBeVisible();
    await dorucitSnimek(page, { ...stav, upozorneni: [{ ...prosba, uroven: 'nalehave', prosba: false }] });
    const volani = page.getByRole('alertdialog');
    await expect(volani.getByRole('heading', { name: 'Naléhavé přivolání' })).toBeFocused();
    await expect(volani).not.toContainText(/Tereza|Ema|Oliver|pokoj 15|pití/);
    await expect(volani.getByRole('button', { name: 'Jdu tam' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(volani).toBeVisible();
    const zobrazit = volani.getByRole('button', { name: 'Zobrazit přivolání' });
    await expect(zobrazit).toBeEnabled();
    await volani.screenshot({ path: info.outputPath('privolani-pri-kodu-320.png'), animations: 'disabled' });
    await page.keyboard.press('Tab');
    await expect(zobrazit).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(okno).toHaveCount(0);
    await expect(kod).toHaveCount(0);
    await expect(volani).toContainText('Ema čeká na pití');
    await expect(volani.getByRole('button', { name: 'Jdu tam' })).toBeVisible();
    await expect(volani.locator('[data-prvni]')).toBeFocused();
    expect(zmeny).toEqual([]);
  } finally { await ukliditCekajici(page, id); }
});
