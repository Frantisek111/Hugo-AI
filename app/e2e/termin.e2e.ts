import { expect, test, type Page } from '@playwright/test';
import type { Navsteva } from '../src/shared/vysetreni';
import { MEDVIDEK, ODDELENI, SESTRA, pripravit, prihlasitUI, ukliditCekajici } from './pomocnici';

// V prohlížeči je při obou českých změnách času ještě předchozí den.
test.use({ locale: 'en-US', timezoneId: 'America/New_York' });
test.beforeAll(async () => { await pripravit(); });

async function zadani(page: Page) {
  await page.setViewportSize({ width: 320, height: 820 });
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  await page.goto('/navstevy');
  await page.getByRole('button', { name: 'Nová návštěva' }).click();
  const okno = page.getByRole('dialog', { name: 'Nová návštěva' });
  const oddeleni = okno.getByRole('combobox', { name: 'Oddělení' });
  await expect(oddeleni).toHaveValue(ODDELENI);
  const popis = okno.locator('select + span[aria-hidden]').filter({ hasText: ODDELENI });
  await expect(popis).toHaveText(ODDELENI);
  await expect.poll(() => popis.evaluate((p) => p.scrollWidth <= p.clientWidth && p.scrollHeight <= p.clientHeight)).toBe(true);
  await okno.getByLabel('Křestní jméno dítěte').fill('Lucie');
  const pridat = okno.getByRole('button', { name: 'Přidat termín' });
  await pridat.click();
  const datum = okno.getByRole('textbox', { name: 'Datum', exact: true });
  const cas = okno.getByRole('textbox', { name: 'Čas v Česku' });
  const ulozit = okno.getByRole('button', { name: 'Založit návštěvu' });
  await expect(datum).toBeFocused();
  const zapisy: unknown[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/navstevy') zapisy.push(r.postDataJSON());
  });
  async function zalozit() {
    const odpoved = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/navstevy');
    await ulozit.click();
    const r = await odpoved;
    expect(r.status()).toBe(200);
    return r.json() as Promise<Navsteva>;
  }
  return { okno, pridat, datum, cas, ulozit, zapisy, zalozit };
}

test('neplatný den i přeskočená hodina brání zápisu, termín lze odebrat', async ({ page }, info) => {
  const { okno, pridat, datum, cas, ulozit, zapisy, zalozit } = await zadani(page);
  await ulozit.click();
  await expect(datum).toBeFocused();
  await expect(datum).toHaveAttribute('aria-invalid', 'true');
  await okno.getByRole('button', { name: 'Zítra' }).click();
  await expect(cas).toBeFocused();
  await expect(datum).toHaveValue(/^\d{1,2}\. \d{1,2}\. \d{4}$/);
  await datum.fill('31. 4. 2026');
  await cas.fill('0230');
  await ulozit.click();
  await expect(datum).toBeFocused();
  await datum.fill('29032026');
  await ulozit.click();
  await expect(cas).toBeFocused();
  await expect(cas).toHaveAccessibleDescription(/letní čas neexistuje/);
  await expect(okno).not.toContainText('Můžete psát i bez oddělovačů');
  await expect(cas).toBeInViewport({ ratio: 1 });
  await expect(ulozit).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('jarni-zmena-320.png'), animations: 'disabled' });
  await cas.fill('330');
  await expect(okno.locator('time')).toHaveAttribute('datetime', '2026-03-29T01:30:00.000Z');
  await okno.getByRole('button', { name: 'Odebrat termín' }).click();
  await expect(pridat).toHaveAttribute('aria-expanded', 'false');
  await expect(datum).toHaveCount(0);
  expect(zapisy).toEqual([]);
  const n = await zalozit();
  try {
    expect(n.planovano).toBeNull();
    expect(zapisy).toHaveLength(1);
    expect(zapisy[0]).not.toHaveProperty('cas');
    await expect(okno).toHaveCount(0);
  } finally { await ukliditCekajici(page, n.id); }
});

test('kalendář se ovládá klávesnicí, Escape zruší jen volbu data a nepřepíše čas', async ({ page }, info) => {
  const { okno, datum, cas, zapisy } = await zadani(page);
  await datum.fill('28. 2. 2028');
  await cas.fill('10:05');
  const otevrit = okno.getByRole('button', { name: 'Kalendář návštěvy' });
  await otevrit.press('Enter');
  const volba = page.getByRole('dialog', { name: 'Vyberte datum' });
  await expect(volba).toBeVisible();
  const den = (datum: RegExp) => volba.getByRole('button', { name: datum });
  await expect(den(/28\. února 2028/)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(den(/29\. února 2028/)).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect(den(/29\. března 2028/)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(volba).toHaveCount(0);
  await expect(otevrit).toBeFocused();
  await expect(datum).toHaveValue('28. 2. 2028');
  await otevrit.click();
  await page.keyboard.press('ArrowRight');
  await expect(den(/29\. února 2028/)).toBeFocused();
  expect(await volba.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('kalendar-320.png'), animations: 'disabled' });
  await page.keyboard.press('Enter');
  await expect(volba).toHaveCount(0);
  await expect(otevrit).toBeFocused();
  await expect(datum).toHaveValue('29. 2. 2028');
  await expect(cas).toHaveValue('10:05');
  await expect(okno.locator('time')).toHaveAttribute('datetime', '2028-02-29T09:05:00.000Z');
  expect(zapisy).toEqual([]);
});

for (const [poradi, pasmo, iso] of [
  ['Poprvé', 'letní čas', '2026-10-25T00:30:00.000Z'],
  ['Podruhé', 'zimní čas', '2026-10-25T01:30:00.000Z'],
]) {
  test('opakovaná hodina v Česku vyžaduje volbu – ' + pasmo, async ({ page }, info) => {
    const { okno, datum, cas, ulozit, zapisy, zalozit } = await zadani(page);
    await datum.fill('25. 10. 2026');
    await cas.fill('02:30');
    const volby = okno.getByRole('radio');
    await expect(volby).toHaveCount(2);
    await expect(okno).not.toContainText('Můžete psát i bez oddělovačů');
    await ulozit.click();
    await expect(volby.first()).toBeFocused();
    await expect(volby.first()).toHaveAccessibleDescription(/Vyberte/);
    await volby.first().check();
    await cas.fill('02:31');
    await expect(volby.first()).not.toBeChecked();
    await cas.fill('02:30');
    await expect(volby.first()).not.toBeChecked();
    const zvolena = okno.getByRole('radio', { name: poradi + ' – ' + pasmo });
    await zvolena.check();
    await expect(zvolena).toBeFocused();
    await expect(okno.locator('time')).toHaveAttribute('datetime', iso);
    await expect(okno.locator('time')).toContainText('02:30');
    await expect(okno.locator('time')).toContainText(pasmo);
    expect(await okno.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect(okno.getByRole('group', { name: /Tento čas nastane dvakrát/ })).toBeInViewport({ ratio: 0.99 });
    await expect(okno.locator('time')).toBeInViewport({ ratio: 0.99 });
    await expect(okno.getByRole('button', { name: 'Zrušit', exact: true })).toBeInViewport({ ratio: 0.99 });
    await expect(ulozit).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({ path: info.outputPath('opakovany-cas-320.png'), animations: 'disabled' });
    expect(zapisy).toEqual([]);
    const n = await zalozit();
    try {
      expect(n.planovano).toBe(iso);
      expect(zapisy).toMatchObject([{ cas: iso }]);
      const radek = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /Lucie/ }) });
      await expect(radek.locator('time')).toHaveAttribute('datetime', iso);
      await expect(radek.locator('time')).toContainText('02:30');
      await expect(radek.locator('time')).toContainText(pasmo);
      await page.goto('/');
      await page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev }).click();
      const vydat = page.getByRole('dialog', { name: 'Vydat: ' + MEDVIDEK.nazev });
      await expect(vydat).toContainText('02:30 (' + pasmo + ')');
      await page.keyboard.press('Escape');
    } finally { await ukliditCekajici(page, n.id); }
  });
}
