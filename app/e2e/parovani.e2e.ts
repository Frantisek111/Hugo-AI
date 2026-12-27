import { expect, test, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import { MEDVIDEK, ODDELENI, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

const nova = '02:48:55:47:4F:02';

/** Pouze simulátor. Události i odpovědi na změny párování řídí test, aby šlo změnit stav i během potvrzení. */
async function nastaveni(page: Page, odpoved: 'platna' | 'jinyPokoj' | 'prazdna' = 'platna') {
  const { medvidek: id } = await pripravit();
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const stav: Snapshot = await (await page.request.get('/api/stav')).json();
  const bruno = { ...stav.zarizeni.find((d) => d.id === id)!, CHILD_NAME: '', CHILD_AGE: '', pamet: [], pas: false };
  const puvodni = { nazev: bruno.nazev, oddeleni: bruno.oddeleni, umisteni: bruno.umisteni };
  const druha = { ...bruno, id: 'hugo-99', nazev: 'Běla', umisteni: 'Pokoj 2', mac: '02:48:55:47:4F:03' };
  const zadost = { mac: nova, od: new Date().toISOString(), ip: '192.0.2.1', fw: '1.0', rssi: -65 };
  const offline = { ...stav.spojeni![id], pripojeno: false, v_rozhovoru: false, stav: null };
  stav.zarizeni = [bruno, druha];
  stav.spojeni = { [id]: offline };
  stav.cekajiciNaParovani = [zadost];
  stav.navstevy = {};

  await page.addInitScript((prvni) => {
    window.EventSource = class extends EventTarget {
      static CLOSED = 2;
      readyState = 1;
      onerror?: () => void;
      constructor() {
        super();
        window.addEventListener('novy-snimek', (e) => this.poslat((e as CustomEvent).detail));
        window.addEventListener('vypadek', () => this.onerror?.());
        setTimeout(() => this.poslat(prvni), 10);
      }
      poslat(stav: unknown) {
        if (this.readyState === 1) this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(stav) }));
      }
      close() { this.readyState = 2; }
    } as unknown as typeof EventSource;
  }, stav);
  const poslat = (zmena: Partial<Snapshot>) => page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent('novy-snimek', { detail }));
  }, { ...stav, ...zmena });
  const pozadavky: { metoda: string; cesta: string; data: unknown }[] = [];
  let pokracovat!: () => void;
  const cekani = new Promise<void>((resolve) => { pokracovat = resolve; });
  await page.route(/\/api\/(parovani|zarizeni\/[^/]+\/odparovat)/, async (route) => {
    const req = route.request();
    const cesta = decodeURIComponent(new URL(req.url()).pathname);
    const data = req.postData() ? req.postDataJSON() : undefined;
    pozadavky.push({ metoda: req.method(), cesta, data });
    await cekani;
    if (odpoved === 'prazdna') return route.fulfill({ status: 204 });
    await route.fulfill({ json: cesta === '/api/parovani' ? {
      ...bruno, id: data.id ?? 'hugo-03', mac: data.mac, nazev: data.nazev, oddeleni: data.oddeleni,
      umisteni: odpoved === 'jinyPokoj' ? 'Pokoj 71' : data.umisteni,
    } : { ok: true } });
  });
  await page.goto('/nastaveni#s-parovani');
  const sekce = page.getByRole('region', { name: 'Párování medvídků' });
  await expect(sekce.getByText('Spárovaní medvídci (1)', { exact: true })).toBeVisible();
  await expect(sekce.getByText('Nespárované záznamy (1)')).toBeVisible();
  await expect(sekce.getByRole('button', { name: /Odpárovat/ })).toHaveCount(1);
  const parovat = sekce.getByRole('button', { name: 'Spárovat medvídka ' + nova });
  const odparovat = sekce.getByRole('button', { name: 'Odpárovat medvídka ' + MEDVIDEK.nazev });
  const dialog = page.getByRole('dialog');
  const tlacitko = (name: string) => dialog.getByRole('button', { name, exact: true });
  return { id, stav, puvodni, zadost, offline, poslat, pozadavky, pokracovat, sekce, parovat, odparovat, dialog, tlacitko };
}

test('nový medvídek vyžaduje oddělení a dvojí potvrzení odešle jedinou žádost', async ({ page }, info) => {
  const { zadost, sekce, parovat, dialog, tlacitko, pokracovat, pozadavky } = await nastaveni(page);
  await sekce.screenshot({ path: info.outputPath('seznam.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 320, height: 780 });
  await expect.poll(() => sekce.evaluate((s) => s.scrollWidth <= s.clientWidth && s.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await parovat.click();
  const nazev = dialog.getByLabel('Název', { exact: true });
  const oddeleni = dialog.getByLabel('Oddělení', { exact: true });
  await tlacitko('Spárovat').click();
  await expect(nazev).toBeFocused();
  await nazev.pressSequentially('  Medvídek Eda  ');
  await expect(nazev).toBeFocused();
  await nazev.press('Enter');
  await expect(oddeleni).toBeFocused();
  await expect(oddeleni).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByText('Vyberte oddělení.')).toBeVisible();
  expect(pozadavky).toHaveLength(0);
  await oddeleni.selectOption(ODDELENI);
  const popis = dialog.locator('select + span[aria-hidden]').filter({ hasText: ODDELENI });
  await expect(popis).toHaveText(ODDELENI);
  await expect.poll(() => popis.evaluate((p) => p.scrollWidth <= p.clientWidth && p.scrollHeight <= p.clientHeight)).toBe(true);
  await oddeleni.press('Tab');
  await expect(dialog.getByLabel('Místnost (nepovinné)')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(oddeleni).toBeFocused();
  await expect(popis).toHaveCSS('outline-style', 'solid');
  await expect(dialog.locator('p').getByText(ODDELENI, { exact: true })).toBeVisible();
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await dialog.screenshot({ path: info.outputPath('telefon.png'), animations: 'disabled' });
  await tlacitko('Spárovat').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(tlacitko('Spárovat')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect.poll(() => pozadavky.length).toBe(1);
  pokracovat();
  await expect(dialog).toBeHidden();
  await expect(parovat).toBeFocused();
  expect(pozadavky).toHaveLength(1);
  expect(pozadavky[0]).toMatchObject({ metoda: 'POST', cesta: '/api/parovani', data: { mac: nova, ceka_od: zadost.od, puvodni_mac: '', nazev: 'Medvídek Eda', oddeleni: ODDELENI } });
  expect(pozadavky[0].data).not.toHaveProperty('id');
  expect(pozadavky[0].data).not.toHaveProperty('puvodni');
});

test('výměna ukáže obě adresy a vyžádá novou kontrolu po změně cíle nebo žádosti', async ({ page }, info) => {
  const { id, stav, puvodni, zadost, poslat, parovat, dialog, tlacitko, pokracovat, pozadavky } = await nastaveni(page);
  pokracovat();
  const vymena = async () => {
    await parovat.click();
    await dialog.getByLabel('Záznam medvídka').selectOption(id);
    await dialog.getByLabel('Místnost (nepovinné)').fill(' Pokoj 8 ');
    await tlacitko('Zkontrolovat výměnu').click();
    await expect(tlacitko('Zpět')).toBeFocused();
    await expect(dialog).toContainText(MEDVIDEK.mac);
    await expect(dialog).toContainText(nova);
    await expect(dialog).toContainText('Smazání jeho paměti není potvrzené');
    expect(pozadavky).toHaveLength(0);
  };
  await vymena();
  await dialog.screenshot({ path: info.outputPath('vymena.png'), animations: 'disabled' });
  await poslat({ zarizeni: stav.zarizeni.map((d) => d.id === id ? { ...d, umisteni: 'Pokoj 4' } : d) });
  await expect(dialog).toContainText('Vybraný záznam se mezitím změnil');
  await poslat({});
  await expect(tlacitko('Nahradit párování')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await vymena();
  const obnovenyCas = new Date(Date.parse(zadost.od) + 1).toISOString();
  await poslat({ cekajiciNaParovani: [{ ...zadost, od: obnovenyCas }] });
  await expect(dialog).toContainText('Původní žádost už není platná');
  await expect(tlacitko('Nahradit párování')).toHaveCount(0);
  await tlacitko('Zavřít').click();
  await vymena();
  // Server může zjistit novější stav, než zatím přišel přes živé spojení.
  await page.route('**/api/parovani', (route) => route.fulfill({
    status: 409, json: { chyba: 'Medvídek ještě nepotvrdil předchozí příkaz.' },
  }), { times: 1 });
  await tlacitko('Nahradit párování').click();
  await expect(dialog).toContainText('Medvídek ještě nepotvrdil předchozí příkaz.');
  await expect(tlacitko('Nahradit párování')).toHaveCount(0);
  await tlacitko('Zavřít').click();
  await vymena();
  await tlacitko('Nahradit párování').click();
  await expect(dialog).toBeHidden();
  expect(pozadavky).toHaveLength(1);
  expect(pozadavky[0].data).toEqual({ id, mac: nova, ceka_od: obnovenyCas, puvodni_mac: MEDVIDEK.mac, puvodni,
    nazev: MEDVIDEK.nazev, oddeleni: ODDELENI, umisteni: 'Pokoj 8' });
});

test('volný záznam ukáže původní i novou místnost a jiné potvrzení nepřijme', async ({ page }, info) => {
  const { zadost, parovat, dialog, tlacitko, pokracovat, pozadavky } = await nastaveni(page, 'jinyPokoj');
  await page.setViewportSize({ width: 320, height: 750 });
  await parovat.click();
  await dialog.getByLabel('Záznam medvídka').selectOption('hugo-99');
  await dialog.getByLabel('Místnost (nepovinné)').fill('Pokoj 3');
  await tlacitko('Zkontrolovat párování').click();
  await expect(tlacitko('Zpět')).toBeFocused();
  await expect(dialog).toContainText('Pokoj 2');
  await expect(dialog).toContainText('Pokoj 3');
  await expect(dialog).toContainText(nova);
  await expect(dialog).not.toContainText('02:48:55:47:4F:03');
  await dialog.screenshot({ path: info.outputPath('mistnost-320.png'), animations: 'disabled' });
  await tlacitko('Spárovat medvídka').click();
  pokracovat();
  await expect(dialog).toContainText('Centrum nepotvrdilo spárování.');
  await expect(dialog).not.toContainText('Pokoj 71');
  await expect(tlacitko('Zavřít')).toBeFocused();
  await expect(tlacitko('Spárovat medvídka')).toHaveCount(0);
  await expect(page.getByText('Párování dokončeno.', { exact: false })).toHaveCount(0);
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await dialog.screenshot({ path: info.outputPath('nepotvrzeno-320.png'), animations: 'disabled' });
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(pozadavky).toEqual([{ metoda: 'POST', cesta: '/api/parovani', data: {
    id: 'hugo-99', mac: nova, ceka_od: zadost.od, puvodni_mac: '',
    puvodni: { nazev: 'Běla', oddeleni: ODDELENI, umisteni: 'Pokoj 2' },
    nazev: 'Běla', oddeleni: ODDELENI, umisteni: 'Pokoj 3',
  } }]);
});

test('prázdná odpověď nestačí k odmítnutí ani odpárování, návrat požadavek neopakuje', async ({ page }) => {
  const { parovat, odparovat, dialog, tlacitko, pokracovat, pozadavky } = await nastaveni(page, 'prazdna');
  pokracovat();
  await parovat.click();
  await tlacitko('Odmítnout').click();
  await tlacitko('Odmítnout žádost').click();
  await expect(dialog).toContainText('Centrum nepotvrdilo odmítnutí.');
  await expect(tlacitko('Zavřít')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await odparovat.click();
  await tlacitko('Odpárovat').click();
  await expect(dialog).toContainText('Centrum nepotvrdilo odpárování.');
  await expect(tlacitko('Zavřít')).toBeFocused();
  await expect(tlacitko('Odpárovat')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/už nemá přístup k Centru|nebude žádost z této adresy nabízet/)).toHaveCount(0);
  expect(pozadavky.map((p) => p.metoda)).toEqual(['DELETE', 'POST']);
});

test('obnova vrácení patří stejnému medvídkovi a odpárování vyžaduje aktuální stav', async ({ page }, info) => {
  const { id, puvodni, zadost, offline, poslat, odparovat, sekce, dialog, tlacitko, pokracovat, pozadavky } = await nastaveni(page);
  await page.setViewportSize({ width: 320, height: 780 });
  pokracovat();
  await odparovat.click();
  await expect(tlacitko('Zrušit')).toBeFocused();
  await expect(dialog.getByText('Medvídek ztratí přístup k Centru. Teď je odpojený. Odpárování nepotvrzuje smazání paměti.', { exact: true })).toBeVisible();
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await dialog.screenshot({ path: info.outputPath('odparovani-320.png'), animations: 'disabled' });
  await poslat({ spojeni: { [id]: { ...offline, nepotvrzeno: 'vratit' } }, cekajiciNaParovani: [{ ...zadost, mac: MEDVIDEK.mac }] });
  await expect(tlacitko('Odpárovat')).toHaveCount(0);
  await tlacitko('Zavřít').click();
  await expect(odparovat).toBeDisabled();
  await sekce.getByRole('button', { name: 'Spárovat medvídka ' + MEDVIDEK.mac }).click();
  await expect(dialog.getByLabel('Záznam medvídka')).toHaveCount(0);
  await tlacitko('Zkontrolovat obnovení').click();
  await expect(dialog).toContainText('Před dalším vydáním počkejte na potvrzení');
  expect(pozadavky).toHaveLength(0);
  await tlacitko('Obnovit párování').click();
  await expect(dialog).toBeHidden();
  expect(pozadavky[0].data).toMatchObject({ id, mac: MEDVIDEK.mac, puvodni_mac: MEDVIDEK.mac, ceka_od: zadost.od, puvodni });
  await poslat({});
  await odparovat.click();
  await page.evaluate(() => { window.dispatchEvent(new Event('vypadek')); });
  await expect(dialog).toContainText('Čekáme na aktuální seznam');
  await poslat({});
  await expect(tlacitko('Odpárovat')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await odparovat.click();
  await tlacitko('Odpárovat').click();
  await expect(dialog).toBeHidden();
  expect(pozadavky).toHaveLength(2);
  expect(pozadavky[1]).toEqual({ metoda: 'POST', cesta: '/api/zarizeni/' + id + '/odparovat', data: { mac: MEDVIDEK.mac, puvodni } });
});

test('na Přehledu nelze odmítnout novou žádost místo původní', async ({ page }) => {
  const { zadost, poslat, dialog, tlacitko, pokracovat, pozadavky } = await nastaveni(page);
  pokracovat();
  await page.goto('/prehled');
  const otevrit = page.getByRole('button', { name: 'Spárovat', exact: true });
  await otevrit.click();
  await tlacitko('Odmítnout').click();
  await expect(dialog).toContainText('10 minut');
  await poslat({ cekajiciNaParovani: [{ ...zadost, mac: '02:48:55:47:4F:09' }] });
  await expect(tlacitko('Odmítnout žádost')).toHaveCount(0);
  expect(pozadavky).toHaveLength(0);
  await tlacitko('Zavřít').click();
  await otevrit.click();
  await tlacitko('Odmítnout').click();
  await tlacitko('Odmítnout žádost').click();
  await expect(dialog).toBeHidden();
  expect(pozadavky).toHaveLength(1);
  expect(pozadavky[0]).toMatchObject({ metoda: 'DELETE', cesta: '/api/parovani/02:48:55:47:4F:09', data: { od: zadost.od } });
});

test('obě cesty z panelu zobrazují adresu a nepřevezmou nově spárovaného medvídka', async ({ page }, info) => {
  const { id, stav, puvodni, poslat, pokracovat, pozadavky } = await nastaveni(page);
  pokracovat();
  for (const tab of ['nastaveni', 'diagnostika']) {
    await page.goto('/zarizeni?zarizeni=' + id + '&tab=' + tab);
    const akce = page.getByRole('button', { name: 'Odpárovat', exact: true });
    await akce.click();
    const dialog = page.getByRole('dialog', { name: 'Odpárovat medvídka?' });
    await expect(dialog).toContainText(MEDVIDEK.mac);
    await expect(dialog).toContainText('Odpárování nepotvrzuje smazání paměti');
    await expect(dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
    await poslat({ zarizeni: stav.zarizeni.map((d) => d.id === id ? { ...d, mac: '02:48:55:47:4F:06' } : d) });
    await expect(dialog).toContainText('Záznam se mezitím změnil');
    await expect(dialog).toContainText(MEDVIDEK.mac);
    await expect(dialog).not.toContainText('02:48:55:47:4F:06');
    const zavrit = dialog.getByRole('button', { name: 'Zavřít', exact: true });
    await expect(zavrit).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(zavrit).toBeFocused();
    await poslat({});
    await expect(dialog).toContainText('Záznam se mezitím změnil');
    await expect(dialog.getByRole('button', { name: 'Odpárovat', exact: true })).toHaveCount(0);
    await expect(zavrit).toBeFocused();
    if (tab === 'nastaveni') {
      await dialog.screenshot({ path: info.outputPath('odparovani-zmena.png'), animations: 'disabled' });
      await page.keyboard.press('Escape');
    } else await zavrit.click();
    await expect(dialog).toBeHidden();
    await expect(akce).toBeFocused();
    expect(pozadavky).toHaveLength(0);
  }
  await page.getByRole('button', { name: 'Odpárovat', exact: true }).click();
  await page.getByRole('dialog', { name: 'Odpárovat medvídka?' }).getByRole('button', { name: 'Odpárovat', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Odpárovat medvídka?' })).toBeHidden();
  await expect(page.getByRole('dialog', { name: MEDVIDEK.nazev })).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Smazání paměti není potvrzené.' })).toBeInViewport();
  expect(pozadavky).toEqual([{ metoda: 'POST', cesta: '/api/zarizeni/' + id + '/odparovat', data: { mac: MEDVIDEK.mac, puvodni } }]);
});

test('panel počká na odpověď i po příchodu snímku bez původní adresy', async ({ page }) => {
  const { id, stav, poslat, pokracovat, pozadavky } = await nastaveni(page);
  await page.goto('/zarizeni?zarizeni=' + id + '&tab=diagnostika');
  await page.getByRole('button', { name: 'Odpárovat', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Odpárovat medvídka?' });
  const potvrdit = dialog.getByRole('button', { name: 'Odpárovat', exact: true });
  try {
    await potvrdit.click();
    await expect.poll(() => pozadavky.length).toBe(1);
    await poslat({ spojeni: {}, zarizeni: stav.zarizeni.map((d) => d.id === id ? { ...d, mac: '' } : d) });
    await expect(potvrdit).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toContainText(MEDVIDEK.mac);
  } finally {
    pokracovat();
  }
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('dialog', { name: MEDVIDEK.nazev })).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Smazání paměti není potvrzené.' })).toBeInViewport();
  expect(pozadavky).toHaveLength(1);
});
