import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import type { Krok } from '../src/shared/protokol';
import { MEDVIDEK, SESTRA, SPRAVCE, dorucitSnimek, pripravit, prihlasitUI, riditSnimky } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

const navsteva = '01000000-0000-4000-8000-000000000001';
const revizeVraceni = 'c0'.repeat(32);
const potvrzeno = { ok: true, zprava: '' };
const predano = { ...potvrzeno, odlozeno: false };

// Přihlášení je skutečné. Dítě, mezistavy a zpoždění patří jen do zkušební karty.
async function otevrit(page: Page, cesta = '/', vydan = true, faze: Krok | null = null) {
  await prihlasitUI(page, cesta.startsWith('/zarizeni') ? SPRAVCE : SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const puvodni: Snapshot = await (await page.request.get('/api/stav')).json();
  const d = puvodni.zarizeni.find(d => d.id === id);
  const s = puvodni.spojeni?.[id];
  if (!d || d.mac !== MEDVIDEK.mac || !s) throw new Error('Zkouška vyžaduje spárovaného simulátora.');
  const n = {
    id: navsteva, zarizeni: id, nazev_zarizeni: d.nazev, oddeleni: d.oddeleni, umisteni: d.umisteni, vysetreni: 'odber',
    dite_jmeno: 'Týna', dite_vek: '7', zacatek: new Date().toISOString(), konec: null, faze_aktualni: faze,
    jazyk: 'cs' as const, stav: 'probiha' as const, casova_osa: [], anonymizovano: false, souhrn: null,
    strach: { pred: null, po: null, behem: [] },
  };
  const volny: Snapshot = {
    ...puvodni, navstevy: {}, upozorneni: [],
    zarizeni: [{ ...d, CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: 'odber', jazyk: 'cs', pas: false, pamet: [] }],
    spojeni: { [id]: { ...s, pripojeno: true, stav: 'klid', nepotvrzeno: undefined, v_rozhovoru: false, hlasitost: 60 } },
  };
  const vydany: Snapshot = {
    ...volny, navstevy: { [id]: n },
    revize_vraceni: { [id]: revizeVraceni },
    zarizeni: [{ ...volny.zarizeni[0], CHILD_NAME: n.dite_jmeno, CHILD_AGE: n.dite_vek }],
  };
  // Žádný zkoušený příkaz nepředáváme službě ani medvídkovi.
  await page.route('**/api/zarizeni/*/**', (route) => {
    const req = route.request();
    if (req.method() !== 'GET') return route.abort();
    return req.url().includes('/rozhovory?') ? route.fulfill({ json: [] }) : route.continue();
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined }));
  await riditSnimky(page, vydan ? vydany : volny);
  await page.goto(cesta);
  return {
    volny, vydany, n,
    zmenit: (faze_aktualni: Krok) => dorucitSnimek(page, { ...vydany, navstevy: { [id]: { ...n, faze_aktualni } } }),
    jina: () => dorucitSnimek(page, { ...vydany, navstevy: { [id]: { ...n, id: '02000000-0000-4000-8000-000000000002' } } }),
  };
}

async function podrzet(page: Page, co: string) {
  let odpovedet!: (odpoved: Parameters<Route['fulfill']>[0]) => void;
  const odpoved = new Promise<Parameters<Route['fulfill']>[0]>((resolve) => { odpovedet = resolve; });
  const pokusy: unknown[] = [];
  await page.route('**/api/zarizeni/*/' + co, async (route) => {
    pokusy.push(route.request().postDataJSON());
    await route.fulfill(await odpoved);
  });
  return { pokusy, odpovedet };
}

test('zamítnutý první krok ponechá v panelu zahájení i důvod', async ({ page }) => {
  await otevrit(page, '/?zarizeni=' + id + '&tab=vysetreni');
  const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
  const { pokusy, odpovedet } = await podrzet(page, 'faze');
  const zacit = panel.getByRole('button', { name: 'Zahájit vyšetření', exact: true });
  await zacit.click();
  await expect(panel).toContainText('Čekám na potvrzení kroku „Příprava“.');
  odpovedet({ json: { ok: false, zprava: 'Medvídek příkaz odmítl.' } });
  await expect(panel.getByRole('alert').filter({ hasText: 'Medvídek příkaz odmítl.' })).toBeVisible();
  await expect(zacit).toBeEnabled();
  await expect(panel).toContainText('Vyšetření ještě nezačalo');
  expect(pokusy).toEqual([{ faze: 'priprava', navsteva }]);
});

test('karta a panel čekají na tentýž poslední krok i při pomalé odpovědi', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const { zmenit } = await otevrit(page, '/', true, 'vpich');
  const { pokusy, odpovedet } = await podrzet(page, 'faze');
  await page.clock.install();
  const karta = page.locator('#medvidek-' + id);
  await celePopisky(karta.getByRole('list', { name: 'Kroky vyšetření' }));
  await karta.getByRole('button', { name: /^Hotovo/ }).click();
  await expect.poll(() => pokusy).toEqual([{ faze: 'hotovo', navsteva }]);
  await page.clock.fastForward(7_500);
  await expect(karta).toContainText('Čekám na potvrzení kroku „Hotovo“.');
  await expect(karta.getByRole('button', { name: 'Vrátit medvídka' })).toHaveCount(1);
  await karta.getByRole('button', { name: /Celý přepis rozhovoru/ }).click();
  const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
  await panel.getByRole('tab', { name: 'Vyšetření' }).click();
  const kroky = panel.getByRole('list', { name: 'Kroky vyšetření' });
  const hotovo = kroky.getByRole('button', { name: /Hotovo/ }).last();
  await expect(hotovo).toHaveAttribute('aria-busy', 'true');
  await expect(kroky.locator('[aria-current=step]')).toContainText('Vpich');
  await expect(panel).not.toContainText('Vyšetření je hotové');
  await hotovo.focus();
  await page.keyboard.press('Space');
  await expect(hotovo).toBeDisabled();
  await celePopisky(kroky);
  const zprava = panel.getByText('Čekám na potvrzení kroku „Hotovo“.');
  await zprava.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(zprava).toBeInViewport({ ratio: 1 });
  await expect.poll(() => zprava.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 1));
  })).toBe(true);
  await expect(hotovo).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('krok-320.png'), animations: 'disabled' });
  const prijato = page.waitForResponse('**/api/zarizeni/*/faze');
  odpovedet({ json: potvrzeno });
  await (await prijato).finished();
  await expect(hotovo).toBeDisabled();
  await expect(panel).not.toContainText('Vyšetření je hotové');
  await zmenit('hotovo');
  await expect(panel.getByRole('heading', { name: 'Vyšetření je hotové' })).toBeVisible();
  await expect(kroky.locator('[aria-current=step]')).toContainText('Hotovo');
  expect(pokusy).toHaveLength(1);
});

test('prezentace nevyhlásí konec ani po přijetí příkazu bez nového stavu', async ({ page }) => {
  const { zmenit } = await otevrit(page, '/prezentace', true, 'vpich');
  await page.getByRole('combobox', { name: 'Medvídek' }).selectOption(id);
  await page.getByRole('button', { name: 'Spustit prezentaci' }).click();
  const { pokusy, odpovedet } = await podrzet(page, 'faze');
  await page.clock.install();
  const prijato = page.waitForResponse('**/api/zarizeni/*/faze');
  await page.getByRole('list', { name: 'Kroky vyšetření' }).getByRole('button', { name: /Hotovo/ }).last().click();
  odpovedet({ json: potvrzeno });
  await (await prijato).finished();
  await expect(page.getByText('Čekám na potvrzení kroku „Hotovo“.')).toBeVisible();
  await page.clock.fastForward(8_500);
  await expect(page.getByText(/Medvídek zatím nehlásí krok „Hotovo“/)).toBeVisible();
  await expect(page.getByText('Vyšetření je hotové.')).toHaveCount(0);
  expect(pokusy).toHaveLength(1);
  await zmenit('hotovo');
  await expect(page.getByText('Vyšetření je hotové.')).toBeVisible();
  await expect(page.getByText(/Medvídek zatím nehlásí krok/)).toHaveCount(0);
});

test('nová zpráva zůstane rozepsaná, i když původní zpráva byla přijata později', async ({ page }) => {
  const { jina } = await otevrit(page);
  const { pokusy, odpovedet } = await podrzet(page, 'rict');
  const karta = page.locator('#medvidek-' + id);
  await karta.getByRole('button', { name: /Říct dítěti/ }).click();
  const dialog = page.getByRole('dialog');
  const pole = dialog.getByLabel('Zpráva pro dítě');
  const poslat = dialog.getByRole('button', { name: 'Poslat medvídkovi' });
  await pole.fill('Zkusíme si spolu zazpívat.');
  await poslat.click();
  await expect(poslat).toBeDisabled();
  await pole.fill('Chceš si nakreslit sluníčko?');
  odpovedet({ json: potvrzeno });
  await expect(poslat).toBeEnabled();
  await expect(pole).toHaveValue('Chceš si nakreslit sluníčko?');
  expect(pokusy).toEqual([{ navsteva, text: 'Zkusíme si spolu zazpívat.', hlas: 'sestra' }]);
  await jina();
  await expect(pole).toHaveCount(0);
  await expect(dialog).toContainText('Návštěva se mezitím změnila');
  await expect(dialog).not.toContainText('sluníčko');
});

test('při odesílání zprávy nelze změnit jazyk a při výpadku Centra se zastaví obě akce', async ({ page }) => {
  const { vydany } = await otevrit(page, '/?zarizeni=' + id + '&tab=vysetreni');
  const { odpovedet } = await podrzet(page, 'rict');
  const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
  const jazyk = panel.getByRole('combobox', { name: 'Jazyk dítěte' });
  const poslat = panel.getByRole('button', { name: 'Poslat medvídkovi' });
  const pole = panel.getByLabel('Zpráva pro dítě');
  await expect(jazyk).toBeEnabled();
  await pole.fill('Ahoj');
  await poslat.click();
  await expect(jazyk).toBeDisabled();
  odpovedet({ status: 204 });
  await expect(jazyk).toBeEnabled();
  await expect(pole).toHaveValue('Ahoj');
  await expect(panel).toContainText('Centrum nepotvrdilo odeslání zprávy.');
  await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-vypadek')));
  await expect(jazyk).toBeDisabled();
  await expect(poslat).toBeDisabled();
  await dorucitSnimek(page, vydany);
  await expect(jazyk).toBeEnabled();
  await expect(poslat).toBeEnabled();
});

test('hlasitost u medvídka ukazuje poslední hlášení i při návratu k dřívější hodnotě', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { volny } = await otevrit(page, '/zarizeni', false);
  const skupina = page.getByRole('group', { name: 'Hlasitost, ' + MEDVIDEK.nazev });
  const minus = skupina.getByRole('button', { name: /Ztišit/ });
  const plus = skupina.getByRole('button', { name: /Zesílit/ });
  const { pokusy, odpovedet } = await podrzet(page, 'prikaz');
  await expect(skupina).toHaveText('60 %');
  await plus.click();
  await expect(plus).toBeDisabled();
  await expect(minus).toBeDisabled();
  await expect(skupina).toContainText('60 %');
  await expect(skupina).toContainText('Cíl 70 %');
  await page.screenshot({ path: info.outputPath('hlasitost-1440.png'), animations: 'disabled' });
  const zmenit = (hlasitost: number | null) => dorucitSnimek(page, {
    ...volny, spojeni: { [id]: { ...volny.spojeni![id], hlasitost } },
  });
  await zmenit(70);
  await expect(plus).toBeDisabled();
  odpovedet({ json: potvrzeno });
  await expect(minus).toBeEnabled();
  await expect(skupina).toHaveText('70 %');
  await zmenit(60);
  await expect(skupina).toHaveText('60 %');
  await zmenit(null);
  await expect(skupina).toContainText('Výchozí');
  expect(pokusy).toEqual([{ prikaz: 'hlasitost', hodnota: 70, navsteva: null }]);
});

/** Hranice dokumentu samotná neodhalí zkrácený text uvnitř kroku ani kolizi se sousedem. */
async function celePopisky(seznam: Locator) {
  await expect(seznam.getByRole('listitem')).toHaveCount(5);
  for (const popis of ['Příprava', 'Gumička', 'Dezinfekce', 'Vpich', 'Hotovo']) {
    const nazev = seznam.getByText(popis, { exact: true });
    await expect(nazev).toBeVisible();
    expect(await nazev.evaluate((el) => {
      const ramecek = el.closest('button, li')!.getBoundingClientRect();
      const pismo = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 1 && pismo.left >= ramecek.left - 1 && pismo.right <= ramecek.right + 1;
    }), popis).toBe(true);
  }
}

async function predVydanim(page: Page, misto?: string) {
  await page.getByRole('button', { name: 'Vydat: ' + MEDVIDEK.nazev }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Křestní jméno dítěte').fill('Týna');
  await dialog.getByLabel('Věk', { exact: true }).fill('7');
  const dale = dialog.getByRole('button', { name: 'Další' });
  await dale.click();
  await dialog.getByRole('radio', { name: 'Odběr krve' }).click();
  if (misto !== undefined) await dialog.getByLabel('Místnost', { exact: true }).fill(misto);
  await dale.click();
  return dialog.getByRole('button', { name: 'Vydat a začít' });
}

test('výměna párování při vyplňování schová dítě a zabrání vydání jinému medvídkovi', async ({ page }) => {
  const { volny } = await otevrit(page, '/', false);
  const { pokusy, odpovedet } = await podrzet(page, 'vydat');
  odpovedet({ status: 409, json: { chyba: 'Neplatný výběr.' } });
  const vydat = await predVydanim(page);
  await expect(vydat).toBeEnabled();
  await dorucitSnimek(page, {
    ...volny, zarizeni: [{ ...volny.zarizeni[0], mac: '02:00:00:00:00:88' }],
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Vybraný medvídek se mezitím změnil');
  await expect(vydat).toHaveCount(0);
  await expect(dialog.getByLabel('Křestní jméno dítěte')).toHaveCount(0);
  await expect(dialog).not.toContainText('Týna');
  expect(pokusy).toHaveLength(0);
});

for (const zmena of [{ nazev: 'Medvídek Eda' }, { umisteni: 'Přípravna 7' }]) {
  test('totožné párování neobnoví starý výběr po změně údaje ' + Object.keys(zmena)[0], async ({ page }) => {
    const { volny } = await otevrit(page, '/', false);
    const { pokusy, odpovedet } = await podrzet(page, 'vydat');
    odpovedet({ status: 409, json: { chyba: 'Neplatný výběr.' } });
    const vydat = await predVydanim(page);
    await expect(vydat).toBeEnabled();
    await dorucitSnimek(page, { ...volny, zarizeni: [{ ...volny.zarizeni[0], ...zmena }] });
    const dialog = page.getByRole('dialog', { name: 'Zkontrolujte výběr' });
    await expect(dialog).toContainText('Vybraný medvídek se mezitím změnil');
    await dorucitSnimek(page, volny);
    await expect(dialog).toBeVisible();
    await expect(dialog).not.toContainText('Týna');
    await expect(page.getByRole('button', { name: 'Vydat a začít' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Zavřít', exact: true })).toBeFocused();
    expect(pokusy).toHaveLength(0);
  });
}

test('při přesunu do jiné místnosti potvrdí sestra původní i nové místo', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const { volny, vydany, n } = await otevrit(page, '/', false);
  const { pokusy, odpovedet } = await podrzet(page, 'vydat');
  const { mac, nazev, oddeleni, umisteni } = volny.zarizeni[0];
  const misto = 'Přípravna 7';
  const vydat = await predVydanim(page, misto);
  const dialog = page.getByRole('dialog');
  const souhrn = dialog.locator('p').filter({ hasText: 'Po vydání bude medvídek' });
  for (const udaj of [id, nazev, umisteni, oddeleni, misto]) await expect(souhrn).toContainText(udaj);
  // Kontrolujeme první pohled sestry po přechodu z dlouhého druhého kroku, bez ručního posunu.
  const postup = dialog.getByRole('navigation', { name: 'Postup vydání' });
  await expect(dialog.getByRole('heading', { name: /Krok 3 ze 3/ })).toBeFocused();
  await expect(postup).toBeInViewport({ ratio: 0.99 });
  await expect(souhrn).toBeInViewport({ ratio: 0.99 });
  await expect(vydat).toBeInViewport({ ratio: 0.99 });
  const profil = dialog.getByLabel('Co má Hugo o dítěti vědět');
  await expect(profil).toHaveValue('');
  await expect(profil).toHaveAttribute('placeholder', 'Co dítě baví a co mu pomáhá?');
  expect(await souhrn.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight)).toBe(true);
  await page.screenshot({ path: info.outputPath('vydani-mistnost-320.png'), animations: 'disabled' });
  await vydat.click();
  await expect.poll(() => pokusy).toHaveLength(1);
  expect(pokusy[0]).toMatchObject({ cil: { mac, nazev, oddeleni, umisteni }, umisteni: misto });
  expect(pokusy[0]).not.toHaveProperty('kontext');
  await dorucitSnimek(page, {
    ...vydany, navstevy: { [id]: { ...n, umisteni: misto } },
    zarizeni: [{ ...vydany.zarizeni[0], umisteni: misto }],
  });
  await expect(dialog).toContainText('Čekáme na potvrzení vydání');
  odpovedet({ json: predano });
  await expect(page.getByRole('status').filter({ hasText: 'Medvídek potvrdil vydání.' })).toBeVisible();
  expect(pokusy).toHaveLength(1);
});

test('vydání čeká na potvrzení i po dvojici živých změn, varování nepřejde na jinou návštěvu', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const { volny, vydany, jina } = await otevrit(page, '/', false);
  const { pokusy, odpovedet } = await podrzet(page, 'vydat');
  await (await predVydanim(page)).click();
  await expect.poll(() => pokusy).toHaveLength(1);
  expect(pokusy[0]).toMatchObject({
    cil: { ...MEDVIDEK, oddeleni: volny.zarizeni[0].oddeleni }, jmeno: 'Týna', vek: '7',
  });
  await dorucitSnimek(page, { ...vydany, navstevy: {} });
  await expect(page.getByRole('dialog')).toContainText('Čekáme na potvrzení vydání');
  await dorucitSnimek(page, vydany);
  odpovedet({ json: { ...predano, odlozeno: true } });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const oznameni = page.getByRole('status').filter({ hasText: 'Centrum vydání uložilo.' });
  await expect(oznameni).toContainText('počkejte na jeho potvrzení');
  await expect(oznameni).not.toContainText('Týna');
  await expect(page.getByRole('button', { name: /^Začít:/ })).toHaveCount(0);
  await expect(page.getByText(/Bez objednání můžete/)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('vydani-320.png'), animations: 'disabled' });
  await jina();
  await expect(oznameni).toHaveCount(0);
  const karta = page.locator('#medvidek-' + id);
  const zacit = karta.getByRole('button', { name: 'Začít: Příprava' });
  await expect(zacit).toBeEnabled();
  await celePopisky(karta.getByRole('list', { name: 'Kroky vyšetření' }));
  const popisek = zacit.getByText('Začít: Příprava', { exact: true });
  expect(await popisek.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await karta.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(karta.getByRole('heading').first()).toBeInViewport({ ratio: 1 });
  await expect(zacit).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('karta-320.png'), animations: 'disabled' });
});

test('při neověřeném vrácení schová údaje a neodešle pokyn ani po návratu původního stavu', async ({ page }) => {
  const { vydany } = await otevrit(page);
  const { pokusy, odpovedet } = await podrzet(page, 'vratit');
  odpovedet({ status: 409, json: { chyba: 'Neplatný výběr.' } });
  const vratit = page.locator('#medvidek-' + id).getByRole('button', { name: 'Vrátit medvídka' });
  await vratit.click();
  const dialog = page.getByRole('dialog');
  const potvrdit = dialog.getByRole('button', { name: 'Vrátit a smazat údaje' });
  await expect(potvrdit).toBeEnabled();
  await dorucitSnimek(page, { ...vydany, revize_vraceni: {} });
  await expect(potvrdit).toBeDisabled();
  await expect(dialog).not.toContainText('Týna');
  await dorucitSnimek(page, vydany);
  await expect(potvrdit).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Zavřít' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(vratit).toBeFocused();
  expect(pokusy).toHaveLength(0);
  await vratit.click();
  await potvrdit.click();
  await expect(dialog.getByRole('alert')).toHaveText('Neplatný výběr.');
  await expect(potvrdit).toBeDisabled();
  await expect(dialog).not.toContainText('Týna');
  expect(pokusy).toEqual([{ navsteva, revize_vraceni: revizeVraceni }]);
});

for (const stav of ['odloženo', 'nejisté', 'potvrzeno']) {
  test('vrácení přes boční panel přežije změnu návštěvy, stav ' + stav, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 820 });
    const { volny, vydany, jina } = await otevrit(page, '/?zarizeni=' + id + '&tab=vysetreni');
    const { pokusy, odpovedet } = await podrzet(page, 'vratit');
    const panel = page.getByRole('dialog', { name: MEDVIDEK.nazev });
    await panel.getByRole('button', { name: /Vrátit medvídka/ }).first().click();
    await page.getByRole('button', { name: 'Vrátit a smazat údaje' }).click();
    await expect.poll(() => pokusy).toEqual([{ navsteva, revize_vraceni: revizeVraceni }]);
    await dorucitSnimek(page, { ...volny, navstevy: vydany.navstevy });
    await expect(page.getByText('Medvídek potvrdil smazání údajů.', { exact: false })).toHaveCount(0);
    await dorucitSnimek(page, volny);
    await expect(page.getByText(/Čekáme na potvrzení smazání/).first()).toBeVisible();
    odpovedet(stav === 'nejisté' ? { status: 204 } : { json: { ...predano, odlozeno: stav === 'odloženo' } });
    const upozorneni = stav === 'nejisté' ? 'Centrum nepotvrdilo vrácení.'
      : stav === 'odloženo' ? 'Centrum vrácení uložilo.' : 'Medvídek potvrdil smazání údajů.';
    const zprava = page.getByText(upozorneni, { exact: false });
    await expect(zprava).toBeVisible();
    await expect(zprava).not.toContainText('Týna');
    if (stav !== 'potvrzeno') {
      await expect(zprava).toContainText('nepředávejte', { ignoreCase: true });
      await expect(page.getByText(/Nyní ho očistěte/)).toHaveCount(0);
    }
    if (stav === 'nejisté') {
      await expect(panel.getByText('Čeká na potvrzení předání', { exact: true })).toHaveCount(1);
      await expect(panel).not.toContainText(/Vydat dítěti|Režim vyšetření se zapne/);
      await expect(panel.getByRole('button', { name: /Vydat dítěti/ })).toHaveCount(0);
      await page.screenshot({ path: info.outputPath('vraceni-320.png'), animations: 'disabled' });
    }
    await jina();
    await expect(zprava).toHaveCount(0);
  });
}
