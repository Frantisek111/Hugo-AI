/** Chyby vkládáme do zkušební stránky. Do Centra se neukládá žádné přivolání. */
import { expect, test, type Page } from '@playwright/test';
import { pripravit, SESTRA } from './pomocnici';

let medvidek: string;
test.beforeAll(async () => { medvidek = (await pripravit()).medvidek; });

const telefon = '/mobile-v2/web/';
const obnova = 'Otevřít Centrum znovu';
const varovani = 'Použijte náhradní postup oddělení.';
const osobni = 'CHYBA_S_OSOBNIM_UDAJEM';
const varianty = [
  { nazev: 'počítač', url: '/', modul: '**/src/client/screens/Medvidci/MedvidciScreen.tsx*' },
  { nazev: 'výsledky', url: '/vysledky', modul: '**/src/client/screens/Vysledky/VysledkyScreen.tsx*' },
  { nazev: 'telefon', url: telefon, modul: '**/mobile-v2/web/screens/Oddeleni.tsx*' },
  { nazev: 'prezentace', url: '/prezentace', modul: '**/src/client/screens/Prezentace/PrezentaceScreen.tsx*' },
];

async function prihlasit(page: Page) {
  const odpoved = await page.request.post('/api/ucet/prihlasit', {
    data: { osobni_cislo: SESTRA.osobni_cislo, heslo: SESTRA.heslo },
  });
  expect(odpoved.status()).toBe(200);
}

async function porucha(page: Page, modul: string) {
  await page.route(modul, (route) => route.fulfill({
    contentType: 'application/javascript',
    // Modul Oddeleni má navíc pojmenované exporty pro detail medvídka.
    body: `
      export const chybaMedvidka = () => null, diteText = () => '', stavKruhu = () => 'offline';
      export default function Obrazovka() { throw new Error('${osobni}'); }
      export { Obrazovka as Brana, Obrazovka as UcetBrana };
    `,
  }));
}

async function overitObnovu(page: Page, cil: string) {
  const odkaz = page.getByRole('link', { name: obnova });
  await expect(odkaz).toBeVisible();
  await expect(odkaz).toHaveAttribute('href', cil);
  await expect(page.locator('body')).not.toContainText(/Unexpected Application Error|CHYBA_S_OSOBNIM_UDAJEM|at Obrazovka/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await odkaz.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await odkaz.focus();
  await expect(odkaz).toBeFocused();
}

for (const { nazev, url, modul } of varianty) {
  test(nazev + ' při chybě stránky zachová ovládání zámku i přivolání', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await prihlasit(page);
    await porucha(page, modul);
    await page.addInitScript((zarizeni) => {
      // Přivolání doplníme teprve do zamčeného snímku. Test nesmí na počítači zvonit.
      Object.defineProperty(window, 'AudioContext', { value: undefined });
      Object.defineProperty(window, 'webkitAudioContext', { value: undefined });
      window.EventSource = class extends EventSource {
        constructor(adresa: string | URL, moznosti?: EventSourceInit) {
          super(adresa, moznosti);
          this.addEventListener('snapshot', (e) => {
            const obsah = JSON.parse((e as MessageEvent).data);
            if (!obsah.zamceno) return;
            obsah.upozorneni = [{
              id: 'zkouska', zarizeni, nazev_zarizeni: 'Bruno', umisteni: 'Odběry', cas: new Date().toISOString(),
              uroven: 'nalehave', popis: '', citace: '', zdroj: 'medvidek', stav: 'nove', volat: true,
              eskalovano: false, ponechat: false,
            }];
            Object.defineProperty(e, 'data', { value: JSON.stringify(obsah) });
          });
        }
      };
    }, medvidek);
    await page.goto(url + '?zarizeni=drivejsi');
    await expect(page.getByRole('heading', { name: 'Tuto obrazovku se nepodařilo zobrazit' })).toBeVisible();
    await overitObnovu(page, url === telefon ? telefon : '/');
    if (url === '/') await expect(page.getByRole('navigation', { name: 'Hlavní navigace' })).toBeVisible();
    await expect(page.locator('[data-hugo-volani]')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('obnova.png'), fullPage: true });
    await page.getByRole('button', { name: 'Zamknout obrazovku' }).click();
    const volani = page.getByRole('alertdialog');
    await expect(volani).toBeVisible();
    await expect(volani.getByRole('button', { name: 'Jdu tam' })).toBeVisible();
    await expect(page.getByRole('link', { name: obnova })).toHaveCount(0);
  });
}

for (const url of ['/', telefon]) {
  const mobil = url === telefon;
  const nazev = mobil ? 'telefon' : 'počítač';
  test(nazev + ' převezme přivolání od Androidu jen s živým spojením a funkčním zvukem', async ({ page }, info) => {
    await prihlasit(page);
    if (mobil) await page.setViewportSize({ width: 320, height: 640 });
    await page.addInitScript(() => {
      class TichyVystup extends EventTarget {
        state = 'running';
        constructor() {
          super();
          window.addEventListener('zkusebni-zvuk', (udalost) => {
            this.state = (udalost as CustomEvent<string>).detail;
            this.dispatchEvent(new Event('statechange'));
          });
        }
      }
      Object.defineProperty(window, 'AudioContext', { value: TichyVystup });
      window.EventSource = class extends EventSource {
        constructor(adresa: string | URL, moznosti?: EventSourceInit) {
          super(adresa, moznosti);
          window.addEventListener('zkusebni-odpojeni', () => {
            this.close();
            this.dispatchEvent(new Event('error'));
          }, { once: true });
          window.addEventListener('zkusebni-vada', () => {
            this.dispatchEvent(new MessageEvent('snapshot', { data: '{"upozorneni":null}' }));
            this.dispatchEvent(new MessageEvent('ping', { data: '{}' }));
          }, { once: true });
        }
      };
    });
    await page.goto(url);
    const priznak = page.locator('[data-hugo-volani]');
    await expect(priznak).toHaveCount(1);
    await expect(priznak).toBeHidden();
    await expect(priznak).toHaveText('');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('zkusebni-zvuk', { detail: 'suspended' })));
    await expect(priznak).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('zkusebni-zvuk', { detail: 'running' })));
    await expect(priznak).toHaveCount(1);
    await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-odpojeni')));
    await expect(priznak).toHaveCount(0);
    await expect(priznak).toHaveCount(1);
    await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-vada')));
    const chybaSpojeni = page.getByRole('alert').filter({ hasText: varovani });
    await expect(chybaSpojeni).toBeVisible();
    await expect(priznak).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('neuplny-snimek.png') });
    await expect(priznak).toHaveCount(1);
    await expect(chybaSpojeni).toHaveCount(0);
  });

  test(nazev + ' při chybě celého rozhraní nabídne bezpečný návrat', async ({ page }) => {
    const modul = mobil ? '**/mobile-v2/web/screens/Brana.tsx*' : '**/src/client/ucty/UcetBrana.tsx*';
    await porucha(page, modul);
    await page.goto(url + '?zarizeni=puvodni');
    await expect(page.getByRole('heading', { name: 'Centrum se nepodařilo otevřít' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(varovani);
    await overitObnovu(page, url);
    await page.unroute(modul);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  });

  test(nazev + ' při neúplné odpovědi nabídne opakování kontroly přihlášení', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const cesta = '**/api/ucet/stav';
    await page.route(cesta, (route) => route.fulfill({ json: { prvniSpusteni: true, problem: osobni } }));
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Centrum neodpovídá' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(varovani);
    await expect(page.locator('body')).not.toContainText(osobni);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('nedostupne.png'), fullPage: true });
    await page.unroute(cesta);
    await page.getByRole('button', { name: 'Zkusit znovu' }).click();
    await expect(page.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
  });

  test(nazev + ' nabízí českou obnovu i bez načteného skriptu', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const skript = mobil ? '**/mobile-v2/web/main.tsx*' : '**/src/client/main.tsx*';
    await page.route(skript, (route) => route.abort());
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Otevírám HUGO Centrum…' })).toBeVisible();
    await overitObnovu(page, url);
    await expect(page.getByRole('main')).toContainText(varovani);
  });
}
