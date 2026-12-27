import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Vysledky } from '../src/shared/vysetreni';
import { ODDELENI, prihlasitUI, pripravit, SESTRA, SPRAVCE } from './pomocnici';

let medvidek: string;
test.beforeAll(async () => {
  ({ medvidek } = await pripravit());
});

test.beforeEach(async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
});

test('stažení se spustí až po potvrzení a dodrží oddělení i typ vyšetření', async ({ page }) => {
  const cesta = `/api/zarizeni/${medvidek}`;
  const vydani = await page.request.post(cesta + '/vydat', { data: { jmeno: 'Zkušební Ema', vek: '7', vysetreni: 'ekg', zacit: false } });
  expect(vydani.ok()).toBe(true);
  const stav = await (await page.request.get('/api/stav')).json();
  const navsteva = stav.navstevy[medvidek].id;
  expect((await page.request.post(cesta + '/vratit', { data: { navsteva } })).ok()).toBe(true);

  const exporty: URL[] = [];
  const pohledy: (string | undefined)[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/vysledky' && url.searchParams.get('format') === 'csv') {
      exporty.push(url);
      pohledy.push(r.headers()['x-hugo-pohled']);
    }
  });
  await page.goto('/vysledky?obdobi=vse&vysetreni=ekg');
  const stahnout = page.getByRole('button', { name: 'Stáhnout CSV' });
  const dialog = page.getByRole('dialog', { name: /Stáhnout výsledky/ });
  await stahnout.click();
  await expect(dialog).toContainText('jména, věk dětí a text předání');
  await expect(dialog).toContainText(ODDELENI);
  await expect(dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(stahnout).toBeFocused();
  expect(exporty).toHaveLength(0);

  await stahnout.click();
  const soubor = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
  const csv = await soubor;
  expect(csv.suggestedFilename()).toBe('vysledky.csv');
  expect(await readFile(await csv.path(), 'utf8')).toContain(`;Zkušební Ema, 7 let;EKG;${ODDELENI};`);
  expect(exporty).toHaveLength(1);
  expect(stav.revize_pohledu).toBeTruthy();
  expect(pohledy).toEqual([stav.revize_pohledu]);
  expect(Object.fromEntries(exporty[0].searchParams)).toEqual({ obdobi: 'vse', vysetreni: 'ekg', oddeleni: ODDELENI, format: 'csv' });
});

test('úzká obrazovka rozliší nulu i neúplná měření a při chybě skryje stará data', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const odpoved: Vysledky = {
    obdobi: 'tyden', pocet_vysetreni: 4, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
    snizeni_body: null, snizeni_procent: null,
    radky: [0, 1, 2, null].map((pred, i) => ({
      navsteva: String(i), pred, po: null, popisek: 'Zkušební návštěva ' + i,
      cas: '2026-03-01T10:00:00Z', oddeleni: ODDELENI, jazyk: 'cs', vysetreni: 'odber', souhrn: null,
    })),
  };
  let chyba = false;
  await page.route('**/api/vysledky*', (route) => {
    const csv = new URL(route.request().url()).searchParams.get('format') === 'csv';
    return chyba || csv
      ? route.fulfill({ status: 500, json: { chyba: 'TypeError: test' } })
      : route.fulfill({ json: odpoved });
  });
  await page.goto('/vysledky');
  await expect(page.getByRole('region', { name: 'Souhrn období' })).toContainText('Nelze porovnat');
  await expect(page.getByRole('img', { name: /Zkušební návštěva 0.*před 0, po nezměřeno/ })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const stahnout = page.getByRole('button', { name: 'Stáhnout CSV' });
  let stazeno = false;
  page.on('download', () => { stazeno = true; });
  await stahnout.click();
  await page.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
  await expect(page.getByRole('dialog')).toContainText('Centrum nemohlo připravit soubor');
  await page.keyboard.press('Escape');
  expect(stazeno).toBe(false);
  await stahnout.click();
  chyba = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Výsledky se nenačetly')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(stahnout).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Zkušební návštěva|TypeError/);
  chyba = false;
  await page.getByRole('button', { name: 'Zkusit znovu' }).click();
  await expect(stahnout).toBeVisible();
});

test('opožděná odpověď nepřepíše nové období a zamčení zastaví rozpracované stahování', async ({ page }) => {
  // I prostředník, který nedokončený dotaz nezruší, smí vrátit jen starý, nepoužitelný výsledek.
  await page.addInitScript(() => {
    const puvodni = window.fetch;
    window.fetch = (url, init) => typeof url === 'string' && url.startsWith('/api/vysledky?obdobi=tyden')
      ? puvodni(url, { ...init, signal: undefined }) : puvodni(url, init);
  });
  let vratitTyden!: () => void;
  let vratitCsv!: () => void;
  const tyden = new Promise<void>((hotovo) => { vratitTyden = hotovo; });
  const csv = new Promise<void>((hotovo) => { vratitCsv = hotovo; });
  const stazene: string[] = [];
  page.on('download', (d) => stazene.push(d.suggestedFilename()));
  await page.route('**/api/vysledky*', async (route) => {
    const param = new URL(route.request().url()).searchParams;
    if (param.get('format') === 'csv') {
      await csv;
      return route.fulfill({ contentType: 'text/csv', headers: { 'Content-Disposition': 'attachment; filename="vysledky.csv"' }, body: 'Dítě;Čas\r\nZkušební řádek;10:00\r\n' });
    }
    const obdobi = param.get('obdobi') === 'den' ? 'den' : 'tyden';
    if (obdobi === 'tyden') await tyden;
    const data: Vysledky = {
      obdobi, pocet_vysetreni: 1, pocet_s_merenim: 1, prumer_pred: 0, prumer_po: 2,
      snizeni_body: -2, snizeni_procent: null,
      radky: [{
        navsteva: 'n1', pred: 0, po: 2, popisek: obdobi === 'den' ? 'Dnešní návštěva' : 'Předchozí výběr',
        cas: '2026-03-01T10:00:00Z', oddeleni: ODDELENI, jazyk: 'cs', vysetreni: 'odber', souhrn: null,
      }],
    };
    return route.fulfill({ json: data });
  });
  const nacitani = page.waitForRequest(/\/api\/vysledky\?obdobi=tyden/);
  await page.goto('/vysledky');
  await nacitani;
  await page.getByText('Dnes', { exact: true }).click();
  await expect(page.getByRole('table')).toContainText('Dnešní návštěva');
  const stara = page.waitForResponse(/\/api\/vysledky\?obdobi=tyden/);
  vratitTyden();
  await stara;
  await expect(page.getByRole('table')).not.toContainText('Předchozí výběr');
  await page.getByRole('button', { name: 'Stáhnout CSV' }).click();
  const cekani = page.waitForRequest(/format=csv/);
  await page.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
  await cekani;
  expect((await page.request.post('/api/ucet/zamknout')).ok()).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('dialog', { name: 'Obrazovka je zamčená' })).toBeVisible();
  vratitCsv();
  await expect(page.locator('body')).not.toContainText(/Dnešní návštěva|Předchozí výběr|Potvrdit a stáhnout/);
  expect(stazene).toEqual([]);
});

for (const novyUcet of [true, false]) {
  const zmena = novyUcet ? 'přepnutí účtu' : 'ztrátě přihlášení';
  test(`při ${zmena} během přenosu nevydá soubor předchozí sestry`, async ({ page }) => {
    const cesta = `/api/zarizeni/${medvidek}`;
    const vydani = await page.request.post(cesta + '/vydat', { data: { jmeno: 'Zkušební Ada', vek: '9', vysetreni: 'ekg', zacit: false } });
    expect(vydani.ok()).toBe(true);
    const stav = await (await page.request.get('/api/stav')).json();
    const navsteva = stav.navstevy[medvidek].id;
    expect((await page.request.post(cesta + '/vratit', { data: { navsteva } })).ok()).toBe(true);

    const stazene: string[] = [];
    let odeslano = false;
    let overenoPoPrenosu = false;
    page.on('request', (r) => {
      if (odeslano && new URL(r.url()).pathname === '/api/ucet/stav') overenoPoPrenosu = true;
    });
    page.on('download', (d) => stazene.push(d.suggestedFilename()));
    await page.route('**/api/vysledky*', async (route) => {
      if (!route.request().url().includes('format=csv')) return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain('Zkušební Ada');
      // Přenos ověříme i bez signálu z živého spojení. Přihlášení s původní cookie
      // totiž nejdřív zruší relaci sestry a odpojí její proud ještě před odpovědí.
      await page.context().clearCookies();
      if (novyUcet) {
        const { osobni_cislo, heslo } = SPRAVCE;
        const ucet = await page.request.post('/api/ucet/prihlasit', { data: { osobni_cislo, heslo } });
        expect(ucet.ok()).toBe(true);
        expect((await ucet.json()).revize_pohledu).not.toBe(stav.revize_pohledu);
      }
      odeslano = true;
      await route.fulfill({ response });
    });

    await page.goto('/vysledky?obdobi=vse&vysetreni=ekg');
    await page.getByRole('button', { name: 'Stáhnout CSV' }).click();
    await page.getByRole('button', { name: 'Potvrdit a stáhnout' }).click();
    if (novyUcet) {
      await expect(page.getByRole('button', { name: SPRAVCE.jmeno })).toBeVisible();
    } else {
      await expect(page.getByRole('button', { name: 'Přihlásit', exact: true })).toBeVisible();
      await expect(page.getByText('Vaše přihlášení skončilo. Přihlaste se znovu.')).toBeVisible();
    }
    expect(overenoPoPrenosu).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(stazene).toEqual([]);
  });
}

test('neúplný přehled z nemocnice má vlastní obnovu i při prázdném místním výběru', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.route('**/api/vysledky*', (r) => r.fulfill({ json: {
    obdobi: 'tyden', pocet_vysetreni: 0, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
    snizeni_body: null, snizeni_procent: null, radky: [],
  } }));
  let stav = 0;
  await page.route('**/api/iris/ucinek', (r) => {
    if (!stav) return r.fulfill({ status: 502, json: { chyba: 'Nezobrazovat interní podrobnosti' } });
    return r.fulfill({ json: {
      zdroj: 'fhir', deti: stav === 1 ? 3 : 2, vyresene_prosby: 4, podle_vysetreni: [
        { vysetreni: 'ekg', pocet: 1, prumer_pred: 4, prumer_po: 0 },
        { vysetreni: 'uzv', pocet: 1, prumer_pred: 1, prumer_po: 1 },
      ],
    } });
  });
  await page.goto('/vysledky');
  const chyba = page.getByRole('alert').filter({ hasText: 'Přehled z IRIS není dostupný' });
  const znovu = chyba.getByRole('button', { name: 'Načíst přehled znovu' });
  const prehled = page.getByRole('region', { name: /Přehled z IRIS podle druhu vyšetření/ });
  await expect(chyba).toContainText('Nepodařilo se načíst úplné výsledky');
  await expect(chyba).not.toContainText('Nezobrazovat interní');
  await expect(page.getByRole('heading', { name: 'Tomuto výběru neodpovídá žádné vyšetření' })).toBeVisible();
  stav = 1;
  await znovu.click();
  await expect(chyba).toContainText('nelze ověřit');
  await expect(prehled).toHaveCount(0);
  stav = 2;
  await znovu.click();
  await expect(chyba).toHaveCount(0);
  await expect(prehled).toBeVisible();
  await expect(prehled.locator('dd')).toHaveText(['2', '2,5', '0,5', '4']);
  expect(await prehled.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

for (const width of [320, 1280]) {
  test(`dlouhý výběr drží graf a tabulku na stejné stránce a odmítne chybnou obnovu (${width} px)`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 840 });
    const vse: Vysledky['radky'] = Array.from({ length: 83 }, (_, i) => ({
      navsteva: String(i), popisek: 'Návštěva ' + (i + 1), cas: new Date(Date.UTC(2026, 2, 1, 10, -i)).toISOString(),
      oddeleni: ODDELENI, jazyk: 'cs', vysetreni: i >= 81 ? 'ekg' : 'odber',
      pred: i === 44 ? 0 : 3, po: i === 44 ? null : 1, souhrn: 'Zkušební předání ' + (i + 1),
    }));
    let chyba = '';
    let exporty = 0;
    await page.route('**/api/vysledky*', (route) => {
      const q = new URL(route.request().url()).searchParams;
      if (q.get('format') === 'csv') {
        exporty++;
        return route.abort();
      }
      const radky = vse.filter((r) => !q.get('vysetreni') || r.vysetreni === q.get('vysetreni'));
      const v: Vysledky = {
        obdobi: 'vse', pocet_vysetreni: radky.length, pocet_s_merenim: radky.filter((r) => r.po !== null).length,
        prumer_pred: 3, prumer_po: 1, snizeni_body: 2, snizeni_procent: 67, radky,
      };
      // Chyba na poslední stránce musí skrýt i dosud platnou první stránku.
      if (chyba === 'radek') radky[82] = { ...vse[82], popisek: 'Cizí údaj', oddeleni: 'Cizí oddělení' };
      if (chyba === 'souhrn') v.prumer_po = 2;
      return route.fulfill({ json: v });
    });

    await page.goto('/vysledky?obdobi=vse');
    const souhrn = page.getByRole('region', { name: 'Souhrn období' });
    const rozsah = page.getByRole('status').filter({ hasText: /^Vyšetření \d+–/ });
    const dalsi = page.getByRole('button', { name: 'Další stránka vyšetření' });
    const zpet = page.getByRole('button', { name: 'Předchozí stránka vyšetření' });
    const tabulka = page.getByRole('table', { name: /nejnovější nahoře/ }).locator('tbody tr');
    const graf = page.getByRole('group', { name: /^Strach před vyšetřením/ }).getByRole('img');
    await expect(souhrn).toContainText('Souhrn za celý výběr');
    await expect(souhrn).toContainText('82 z 83 vyšetření');
    await expect(rozsah).toContainText('Vyšetření 1–40 z 83');
    await expect(zpet).toBeDisabled();
    await expect(tabulka).toHaveCount(40);
    await expect(tabulka.first().locator('td').first()).toHaveText('Návštěva 1');
    await expect(graf).toHaveCount(40);
    await dalsi.press('Enter');
    await expect(dalsi).toBeFocused();
    await expect(rozsah).toContainText('Vyšetření 41–80 z 83');
    await expect(tabulka).toHaveCount(40);
    await expect(tabulka.first()).toContainText('Návštěva 41');
    await expect(tabulka.last()).toContainText('Návštěva 80');
    await expect(graf).toHaveCount(40);
    await expect(graf.first()).toHaveAccessibleName(/^Návštěva 80,/);
    await expect(graf.last()).toHaveAccessibleName(/^Návštěva 41,/);
    await expect(graf.nth(35)).toHaveAccessibleName(/Návštěva 45,.*před 0, po nezměřeno/);
    await graf.last().press('Home');
    await expect(graf.first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(graf.last()).toBeFocused();
    await page.keyboard.press('Escape');
    await rozsah.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`vysledky-${width}.png`), animations: 'disabled' });

    await dalsi.press('Enter');
    await expect(zpet).toBeFocused();
    await expect(dalsi).toBeDisabled();
    await expect(rozsah).toContainText('Vyšetření 81–83 z 83');
    await expect(souhrn).toContainText('82 z 83 vyšetření');
    await expect(tabulka).toHaveCount(3);
    await expect(graf).toHaveCount(3);
    await expect(page.locator('body')).not.toContainText('Zkušební předání 41');
    await page.emulateMedia({ media: 'print' });
    await expect(rozsah).toBeVisible();
    await expect(rozsah.locator('span')).toBeVisible();
    await expect(rozsah).toContainText('81–83 z 83. Výtisk obsahuje jen tuto stránku přehledu.');
    await expect(tabulka).toHaveCount(3);
    await expect(zpet).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await zpet.press('Enter');
    await expect(rozsah).toContainText('41–80 z 83');
    const filtr = page.getByRole('combobox', { name: 'Filtr typu vyšetření' });
    await filtr.selectOption('ekg');
    await expect(rozsah).toContainText('1–2 z 2');
    await expect(dalsi).toHaveCount(0);
    await expect(zpet).toHaveCount(0);
    await expect(tabulka).toHaveCount(2);
    await expect(graf).toHaveCount(2);
    await filtr.selectOption('');
    await expect(rozsah).toContainText('1–40 z 83');
    await dalsi.click();
    await expect(rozsah).toContainText('41–80 z 83');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(rozsah).toContainText('1–40 z 83');

    const csv = page.getByRole('button', { name: 'Stáhnout CSV' });
    const dialog = page.getByRole('dialog', { name: /Stáhnout výsledky/ });
    await csv.click();
    await expect(dialog).toContainText('CSV zahrne celý výběr ze všech stránek.');
    await expect(dialog).toContainText('83 vyšetření');
    chyba = 'radek';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const znovu = page.getByRole('button', { name: 'Zkusit znovu' });
    await expect(znovu).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(csv).toHaveCount(0);
    await expect(tabulka).toHaveCount(0);
    await expect(graf).toHaveCount(0);
    await expect(souhrn).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/Návštěva \d|Zkušební předání|Cizí údaj/);
    await znovu.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`vysledky-chyba-${width}.png`), animations: 'disabled' });
    chyba = 'souhrn';
    const obnova = page.waitForResponse(/\/api\/vysledky\?/);
    await znovu.click();
    await obnova;
    await expect(page.getByText('Odpověď Centra neodpovídá výběru. Načtěte výsledky znovu.')).toBeVisible();
    await expect(csv).toHaveCount(0);
    await expect(tabulka).toHaveCount(0);
    expect(exporty).toBe(0);
    chyba = '';
    await znovu.click();
    await expect(rozsah).toContainText('1–40 z 83');
    await expect(csv).toBeVisible();
  });
}

test('chybný odkaz vyžaduje obnovení filtrů a neovlivní přehled z IRIS', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const dotazy: URL[] = [];
  const data: Vysledky = {
    obdobi: 'tyden', pocet_vysetreni: 1, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
    snizeni_body: null, snizeni_procent: null,
    radky: [{
      navsteva: 'n1', pred: null, po: 0, popisek: 'Zkušební výběr', cas: '2026-03-01T10:00:00Z',
      oddeleni: ODDELENI, jazyk: 'cs', vysetreni: 'odber', souhrn: null,
    }],
  };
  await page.route('**/api/vysledky*', (route) => {
    dotazy.push(new URL(route.request().url()));
    return route.fulfill({ json: data });
  });
  await page.route('**/api/iris/ucinek', (route) => route.fulfill({ json: {
    zdroj: 'fhir', deti: 1, vyresene_prosby: 0,
    podle_vysetreni: [{ vysetreni: 'ekg', pocet: 1, prumer_pred: 4, prumer_po: 1 }],
  } }));
  const obnovit = page.getByRole('button', { name: 'Obnovit výchozí filtry' });
  const csv = page.getByRole('button', { name: 'Stáhnout CSV' });
  const iris = page.getByRole('region', { name: /Přehled z IRIS podle druhu vyšetření/ });
  for (const q of ['vysetreni=rtg', 'obdobi=den&obdobi=vse', 'vysetreni=ekg&oddelen=A', 'oddeleni=Nepristupne']) {
    await page.goto('/vysledky?' + q);
    await expect(iris).toBeVisible();
    await expect(obnovit).toBeVisible();
    await expect(csv).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/Zkušební výběr|Nepristupne/);
    expect(new URL(page.url()).search).toBe('?' + q);
    expect(dotazy).toHaveLength(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('vysledky-odkaz-320.png'), animations: 'disabled' });
  await obnovit.press('Enter');
  await expect(page.getByRole('radio', { name: '7 dní' })).toBeFocused();
  await expect(page.getByRole('table')).toContainText('Zkušební výběr');
  await expect(csv).toBeVisible();
  await expect(iris).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  expect(Object.fromEntries(dotazy[0].searchParams)).toEqual({ obdobi: 'tyden', oddeleni: ODDELENI });
});

test('správce obnoví smazané oddělení ve výsledcích výslovně, včetně uložené volby', async ({ page }) => {
  const { osobni_cislo, heslo } = SPRAVCE;
  expect((await page.request.post('/api/ucet/prihlasit', { data: { osobni_cislo, heslo } })).ok()).toBe(true);
  let dotazy = 0;
  await page.route('**/api/vysledky*', (route) => {
    dotazy++;
    return route.fulfill({ json: {
      obdobi: 'tyden', pocet_vysetreni: 0, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
      snizeni_body: null, snizeni_procent: null, radky: [],
    } });
  });
  const obnovit = page.getByRole('button', { name: 'Obnovit výchozí filtry' });
  await page.goto('/vysledky?oddeleni=Odstraneno');
  await expect(obnovit).toBeVisible();
  await expect(page).toHaveURL(/oddeleni=Odstraneno/);
  await page.evaluate(() => localStorage.setItem('hugo-oddeleni', 'Odstraneno'));
  await page.goto('/vysledky');
  await expect(obnovit).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('hugo-oddeleni'))).toBe('Odstraneno');
  expect(dotazy).toBe(0);
  await obnovit.click();
  await expect(page.getByRole('heading', { name: 'Tomuto výběru neodpovídá žádné vyšetření' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('hugo-oddeleni'))).toBeNull();
  expect(dotazy).toBeGreaterThan(0);
});
