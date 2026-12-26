import { expect, test } from '@playwright/test';
import type { IrisStav } from '../src/shared/iris';
import { ODDELENI, SPRAVCE, prihlasitUI, pripravit } from './pomocnici';

test.beforeAll(async () => { await pripravit(); });

test('rozliší čtení od místní ukázky, mění ovládací prvky i při změně režimu', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const stav: IrisStav = {
    zapnuto: true, oddeleni: ODDELENI, demo: false, rezim: 'cteni',
    fhir_url: 'https://dlouhy-zkusebni-nazev-nemocnice.example/oddeleni/klinika/fhir/r4',
    fhir: { ok: false }, sql: { ok: false }, vektory: { ok: false, model: '', dimenze: 384 },
    fronta: { cekajici: 0, chybne: 0 }, operace: [],
  };
  let pokusy = 0;
  let zapisy = 0;
  await page.route('**/api/iris/stav', (r) => r.fulfill({ json: stav }));
  await page.route('**/api/iris/test', (r) => {
    pokusy++;
    stav.fhir = { ok: true, overeno: new Date().toISOString(), ms: 56 };
    return r.fulfill({ json: { fhir: { ok: true, ms: 56 } } });
  });
  await page.route('**/api/iris/seed', (r) => { zapisy++; return r.fulfill({ json: {} }); });
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  await page.goto('/nastaveni');
  const sekce = page.getByRole('combobox', { name: 'Část nastavení' });
  await sekce.selectOption({ label: 'Integrace' });
  await expect(sekce).toHaveValue('/nastaveni/integrace');
  const zapis = page.getByRole('button', { name: 'Přidat ukázkové údaje' });
  const fronta = page.getByRole('heading', { name: 'Fronta zápisů do FHIR' });
  const overit = page.getByRole('button', { name: 'Otestovat spojení' });
  const obnovit = page.getByRole('button', { name: 'Obnovit', exact: true });
  const sirka = () => page.evaluate(() => document.documentElement.scrollWidth);
  await expect(page.getByText('Pouze čtení', { exact: true })).toBeVisible();
  await expect(page.getByText(/Centrum do nemocničního systému nezapisuje/)).toBeVisible();
  await expect(page.getByText('Databáze SQL')).toHaveCount(0);
  await expect(fronta).toHaveCount(0);
  await expect(zapis).toHaveCount(0);
  expect(await sirka()).toBeLessThanOrEqual(320);
  expect(pokusy).toBe(0);
  await overit.click();
  await expect(page.getByText('Spojení ověřeno za 56 ms')).toBeVisible();
  expect(pokusy).toBe(1);

  stav.demo = true;
  stav.rezim = 'ukazka';
  stav.fhir = { ok: false };
  await obnovit.click();
  await expect(page.getByText('Místní ukázka', { exact: true })).toBeVisible();
  await expect(page.getByText('Spojení ověřeno za 56 ms')).toHaveCount(0);
  await expect(fronta).toBeVisible();
  await expect(page.getByText('Databáze SQL')).toBeVisible();
  await zapis.click();
  await expect(page.getByText('Přidat ukázkové údaje do IRIS?')).toBeVisible();
  stav.zapnuto = false;
  stav.demo = false;
  stav.rezim = 'vypnuto';
  await expect(page.getByText(/Medvídka můžete vydat i bez propojení/)).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText('Přidat ukázkové údaje do IRIS?')).toHaveCount(0);
  await expect(zapis).toHaveCount(0);
  await expect(fronta).toHaveCount(0);
  await expect(overit).toHaveCount(0);
  expect(await sirka()).toBeLessThanOrEqual(320);
  expect(zapisy).toBe(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(sekce).toBeHidden();
  await expect(page.getByRole('link', { name: 'Integrace' })).toHaveAttribute('aria-current', 'page');
});
