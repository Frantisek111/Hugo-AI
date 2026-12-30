/** Klávesnice na sdíleném počítači. Žádné skutečné přivolání ani restart. */
import { expect, test, type Page } from '@playwright/test';
import { MEDVIDEK, SESTRA, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

let medvidek: string;
test.beforeAll(async () => { medvidek = (await pripravit()).medvidek; });

test('pět českých názvů se v dotykové navigaci vejde i na šířku 320 bodů', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await prihlasitUI(page, SPRAVCE);
  const polozky = page.getByRole('navigation', { name: 'Hlavní navigace' }).getByRole('link');
  await expect(polozky).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready);
  const hlavicka = page.getByRole('banner');
  const sprava = page.getByLabel(/^Správa: /);
  const znacka = hlavicka.getByRole('link', { name: 'HUGO Centrum' });
  const vyska = await znacka.boundingBox();
  expect((await sprava.boundingBox())!.y).toBeLessThan(vyska!.y + vyska!.height);
  await sprava.click();
  const rozbalene = hlavicka.locator('details[open] > div');
  await expect(rozbalene).toBeVisible();
  expect((await rozbalene.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
  for (const polozka of await polozky.all()) {
    const maMisto = await polozka.evaluate((odkaz) => {
      const text = odkaz.lastElementChild!;
      const box = odkaz.getBoundingClientRect();
      const rozsah = document.createRange();
      rozsah.selectNodeContents(text);
      const radky = rozsah.getClientRects();
      return box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= innerWidth
        && radky.length === 1 && radky[0].left >= box.left + 1 && radky[0].right <= box.right - 1;
    });
    expect(maMisto, await polozka.textContent() ?? '').toBe(true);
  }
});

test('starý odkaz na odebrané oddělení neschová medvídky před správcem', async ({ page }) => {
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  await page.goto('/?oddeleni=neexistuje');
  await expect(page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev })).toBeEnabled();
  await expect(page).not.toHaveURL(/oddeleni=neexistuje/);
});

test('po zavření formuláře s automatickým fokusem se lze vrátit na původní tlačítko', async ({ page }) => {
  await prihlasitUI(page, SESTRA);
  const spoustec = page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev });
  await expect(spoustec).toBeEnabled();
  await spoustec.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Křestní jméno dítěte')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(spoustec).toBeFocused();
  await expect(page.locator('#aplikace')).not.toHaveAttribute('inert');
});

test('potvrzení se ovládá samostatně, Escape se vrací do panelu a z něj na stránku', async ({ page }) => {
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  await page.goto('/zarizeni?zarizeni=' + medvidek + '&tab=nastaveni');
  const spoustec = page.getByRole('button', { name: 'Restartovat' });
  await spoustec.focus();
  await page.keyboard.press('Enter');
  const potvrzeni = page.getByRole('dialog', { name: 'Restartovat medvídka?' });
  const zrusit = potvrzeni.getByRole('button', { name: 'Zrušit' });
  await expect(zrusit).toBeFocused();
  await expect(page.locator('[role="dialog"][inert]')).toHaveCount(1);
  await page.keyboard.press('Shift+Tab');
  await expect(potvrzeni.getByRole('button', { name: /Restartovat/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(zrusit).toBeFocused();
  // Přivolání má vlastní ovládání. Klávesa Escape nesmí ovlivnit původní dialog pod ním.
  await page.evaluate(() => {
    const privolani = document.createElement('div');
    privolani.id = 'zkusebni-privolani';
    privolani.setAttribute('role', 'alertdialog');
    document.body.append(privolani);
  });
  await page.keyboard.press('Escape');
  await expect(potvrzeni).toBeVisible();
  await page.locator('#zkusebni-privolani').evaluate((el) => el.remove());
  await page.keyboard.press('Escape');
  await expect(potvrzeni).toHaveCount(0);
  await expect(spoustec).toBeFocused();
  await expect(page.locator('#aplikace')).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#aplikace')).not.toHaveAttribute('inert');
});

async function stalePrivolani(page: Page, stav: 'nove' | 'jde') {
  // Přidáme stálé přivolání do skutečného proudu Centra i po novém přihlášení k odběru.
  await page.addInitScript(({ zarizeni, stav }) => {
    window.EventSource = class extends EventSource {
      constructor(url: string | URL, options?: EventSourceInit) {
        super(url, options);
        this.addEventListener('snapshot', (e) => {
          const obsah = JSON.parse((e as MessageEvent).data);
          obsah.upozorneni = [{
            id: 'zkouska', zarizeni, nazev_zarizeni: 'Bruno', umisteni: 'Odběry', cas: new Date().toISOString(),
            revize_vyreseni: obsah.zamceno ? undefined : 'a'.repeat(64),
            uroven: 'nalehave', popis: '', citace: '', zdroj: 'medvidek', stav, volat: true,
            jde_kdo: stav === 'jde' ? 'Sestra' : undefined, eskalovano: false, ponechat: false,
          }];
          Object.defineProperty(e, 'data', { value: JSON.stringify(obsah) });
        });
      }
    };
  }, { zarizeni: medvidek, stav });
}

test('zamčené přivolání přijme až opravený čtyřmístný PIN včetně úvodní nuly', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const { osobni_cislo, heslo } = SESTRA;
  expect((await page.request.post('/api/ucet/prihlasit', { data: { osobni_cislo, heslo } })).status()).toBe(200);
  expect((await page.request.post('/api/ucet/zamknout')).status()).toBe(200);
  await stalePrivolani(page, 'nove');

  // PIN existuje jen v této kartě. Nastavení společného zkušebního účtu zůstane stejné.
  const zapisy: string[] = [];
  await page.route('**/api/ucet/stav', async (r) => {
    const odpoved = await r.fetch();
    const stav = await odpoved.json();
    return r.fulfill({ response: odpoved, json: { ...stav, uzivatel: { ...stav.uzivatel, ma_pin: true } } });
  });
  await page.route('**/api/ucet/odemknout', (r) => {
    zapisy.push('odemknout');
    if (r.request().postDataJSON().pin !== '0123') return r.fulfill({ status: 400, json: { chyba: 'Chybný PIN.' } });
    return r.continue({ postData: JSON.stringify({ heslo }) });
  });
  await page.route('**/api/upozorneni/zkouska/jdu', (r) => {
    zapisy.push('jdu');
    return r.fulfill({ status: 409, json: { chyba: 'Upozornění už bylo převzato.' } });
  });

  await page.goto('/');
  const volani = page.getByRole('alertdialog');
  const zamek = page.getByRole('dialog', { name: 'Obrazovka je zamčená' });
  await expect(volani).toContainText('Podrobnosti uvidíte po odemknutí.');
  await page.waitForTimeout(850); // ochrana proti nechtěnému převzetí při psaní
  await volani.getByRole('button', { name: 'Jdu tam' }).click();
  const pin = volani.getByLabel(/^PIN:/);
  const potvrdit = volani.getByRole('button', { name: 'Potvrdit a jít' });
  for (const vstup of ['01234', '01x23', '012']) {
    await pin.fill(vstup);
    await potvrdit.click();
    await expect(volani.getByRole('alert')).toHaveText('Zadejte čtyřmístný PIN.');
    await expect(pin).toHaveAttribute('aria-invalid', 'true');
    await expect(pin).toHaveAttribute('type', 'password');
    await expect(pin).toBeFocused();
    await expect(pin).toHaveValue(vstup);
    await expect(zamek).toBeVisible();
    expect(zapisy).toEqual([]);
  }
  await volani.getByRole('button', { name: 'Použít heslo' }).click();
  const pole = volani.getByLabel(/^Heslo:/);
  await expect(pole).toHaveValue('');
  await pole.fill('ř'.repeat(37));
  await pole.press('Enter');
  await expect(volani.getByRole('alert')).toHaveText('Heslo je příliš dlouhé. Limit je 72 bajtů. Písmeno „ř“ zabere dva.');
  await expect(pole).toHaveAttribute('aria-invalid', 'true');
  await expect(pole).toHaveAttribute('type', 'password');
  await expect(pole).toBeInViewport();
  await expect(volani.getByRole('alert')).toBeInViewport();
  await expect(pole).toBeFocused();
  expect(await volani.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('privolani-oprava.png') });
  await volani.getByRole('button', { name: 'Použít PIN' }).click();
  await expect(pin).toHaveValue('');
  await pin.fill('0123');
  await expect(volani.getByRole('alert')).toHaveCount(0);
  expect(zapisy).toEqual([]);
  await pin.press('Enter');
  await expect(zamek).toHaveCount(0);
  await expect(volani.getByRole('alert')).toHaveText('Upozornění už bylo převzato.');
  expect(zapisy).toEqual(['odemknout', 'jdu']);
});

test('zámek zruší rozepsanou poznámku i fokus vyřízení, trvající přivolání zůstane', async ({ page }) => {
  await stalePrivolani(page, 'jde');
  await prihlasitUI(page, SESTRA);
  const pruh = page.locator('[data-prubeh-privolani]');
  const vyresit = pruh.getByRole('button', { name: 'Vyřešeno' });
  await vyresit.click();
  const okno = page.getByRole('dialog', { name: 'Vyřešit přivolání' });
  await okno.getByLabel('Poznámka').fill('Soukromá poznámka');
  expect((await page.request.post('/api/ucet/zamknout')).status()).toBe(200);
  const zamek = page.getByRole('dialog', { name: 'Obrazovka je zamčená' });
  await expect(zamek).toBeVisible();
  await expect(pruh).toContainText('Po odemknutí');
  await expect(okno).toHaveCount(0);
  await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  const heslo = zamek.getByLabel('Heslo', { exact: true });
  await heslo.fill(SESTRA.heslo);
  await page.keyboard.press('Tab');
  await expect(heslo).not.toBeFocused();
  expect(await zamek.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await zamek.getByRole('button', { name: 'Odemknout', exact: true }).click();
  await expect(vyresit).toBeVisible();
  await expect(okno).toHaveCount(0);
  await vyresit.click();
  await expect(okno.getByLabel('Poznámka')).toHaveValue('');
  await page.route('**/api/upozorneni/zkouska/vyreseno', (r) => r.fulfill({
    status: 409, json: { chyba: 'Upozornění už bylo vyřešeno.' },
  }));
  await okno.getByLabel('Poznámka').fill('Další zpráva');
  await okno.getByRole('button', { name: 'Vyřešeno' }).click();
  await expect(okno.getByRole('alert')).toHaveText('Upozornění už bylo vyřešeno.');
  await expect(okno.getByLabel('Poznámka')).toHaveValue('Další zpráva');
});

for (const mobil of [false, true]) {
  test(`dřívější přivolání zůstane oddělené od dalšího dítěte (${mobil ? 'telefon' : 'počítač'})`, async ({ page }) => {
    await prihlasitUI(page, SESTRA);
    await expect(page.getByRole('heading', { level: 1, name: 'Medvídci' })).toBeVisible();
    if (mobil) await page.setViewportSize({ width: 320, height: 640 });
    const hlaseni = {
      id: 'zkouska-stare', zarizeni: medvidek, nazev_zarizeni: 'Bruno', umisteni: 'pokoj 8', cas: new Date().toISOString(),
      uroven: 'nalehave', popis: 'Přijďte na kontrolu', citace: '', zdroj: 'medvidek', stav: 'jde', volat: true,
      jde_kdo: 'Sestra', eskalovano: false, ponechat: false,
    };
    let predano = false;
    await page.route('**/api/upozorneni', (r) => r.fulfill({ json: [{
      ...hlaseni, predchozi: predano, revize_vyreseni: (predano ? 'b' : 'a').repeat(64),
    }] }));
    await page.addInitScript((u) => {
      let zmena = 0;
      window.EventSource = class extends EventSource {
        constructor(url: string | URL, options?: EventSourceInit) {
          super(url, options);
          let data: string;
          this.addEventListener('snapshot', (e) => {
            data = (e as MessageEvent).data;
            const obsah = JSON.parse(data);
            const d = obsah.zarizeni.find((z: { id: string }) => z.id === u.zarizeni);
            if (d) Object.assign(d, { CHILD_NAME: zmena ? 'Anežka' : 'Anička', CHILD_AGE: '7', umisteni: zmena ? 'pokoj 9' : 'pokoj 8' });
            obsah.upozorneni = [{
              ...u, predchozi: zmena > 0, stav: zmena >= 2 ? 'nove' : 'jde',
              revize_vyreseni: (zmena > 0 ? 'b' : 'a').repeat(64),
              ...(zmena === 3 ? {
                id: 'zkouska-neurcene', neurcene: true, eskalovano: true, nazev_zarizeni: u.zarizeni,
                umisteni: '', popis: 'Ověřte, odkud upozornění přišlo. Medvídek už může být jinde.',
              } : {}),
            }];
            Object.defineProperty(e, 'data', { value: JSON.stringify(obsah) });
          });
          window.addEventListener('zkusebni-predani', () => {
            zmena++;
            if (data) this.dispatchEvent(new MessageEvent('snapshot', { data }));
          });
        }
      };
    }, hlaseni);

    await page.goto(mobil ? '/mobile-v2/web/#/upozorneni' : '/upozorneni');
    const pruh = page.locator(mobil ? 'section.pruh.jde' : '[data-prubeh-privolani]');
    const radek = page.getByRole('listitem').filter({ hasText: 'Přijďte na kontrolu' });
    const rozhovor = radek.getByRole('link', { name: /rozhovor/i });
    await expect(pruh).toContainText('Anička');
    await expect(rozhovor).toBeVisible();
    predano = true;
    await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-predani')));
    for (const misto of [pruh, radek]) {
      await expect(misto).toContainText('Dřívější návštěva');
      await expect(misto).toContainText('původně pokoj 8');
      await expect(misto).not.toContainText(/Anežka|Anička|7 let|pokoj 9/);
      await expect(misto.getByRole('button', { name: 'Vyřešeno' })).toBeVisible();
    }
    await expect(rozhovor).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-predani')));
    const volani = page.getByRole('alertdialog');
    await expect(volani).toContainText('Dřívější návštěva');
    await expect(volani).toContainText('Přijďte na kontrolu');
    await expect(volani).not.toContainText(/Anežka|Anička|7 let|pokoj 9/);
    await expect(volani.getByRole('button', { name: 'Přebírám' })).toBeVisible();
    expect(await volani.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    // Chybějící potvrzení nesmí schovat volání. Opakování vyvolá až další stisk.
    let pokusy = 0;
    await page.route('**/api/upozorneni/zkouska-stare/jdu', (r) => {
      pokusy++;
      return pokusy === 1 ? r.fulfill({ status: 204 }) : r.fulfill({
        status: 409, json: { chyba: 'Upozornění už bylo převzato.' },
      });
    });
    await page.waitForTimeout(850); // ochrana proti nechtěnému převzetí při psaní
    const prevzit = volani.getByRole('button', { name: 'Přebírám' });
    await prevzit.click();
    await expect(volani.getByRole('alert')).toContainText('Centrum nepotvrdilo převzetí.');
    await expect(prevzit).toBeEnabled();
    expect(pokusy).toBe(1);
    expect(await volani.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('potvrzeni.png') });
    await prevzit.click();
    await expect(volani.getByRole('alert')).toHaveText('Upozornění už bylo převzato.');
    expect(pokusy).toBe(2);
    await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-predani')));
    await expect(volani).toContainText('Návštěva neověřena');
    await expect(volani).not.toContainText('Upozornění už bylo převzato.');
    await expect(volani).toContainText('Ověřte, odkud upozornění přišlo.');
    await expect(volani).not.toContainText(/Anežka|Anička|Bruno|Dřívější návštěva|pokoj 8|pokoj 9/);
    await expect(volani.getByRole('button', { name: 'Přebírám' })).toBeVisible();
    expect(await volani.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
}
