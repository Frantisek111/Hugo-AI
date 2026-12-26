import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import { MEDVIDEK, SESTRA, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

const soubor = { soubor: 'Hugo-2.4.bin', velikost: 1638400, sha256: '19af3be052cc8037'.repeat(4), md5: 'd'.repeat(32), nahrano: '2026-12-01T10:01:00Z' };
const revize = '1973ae15-49c7-41e6-baab-3793df2bb644';
const druha = '1973ae15-49c7-41e6-baab-3793df2bb645';
const adresa = '02:48:55:47:4F:02';
const nastaveni = '/nastaveni#s-firmware-ota';
let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

/** Pouze izolovaný testovací účet. Přehled, stav, soubory i příkazy zůstanou v prohlížeči a testu. */
async function pripravitObrazovku(page: Page, cesta = nastaveni, spravce = true) {
  await prihlasitUI(page, spravce ? SPRAVCE : SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const snimek: Snapshot = await (await page.request.get('/api/stav')).json();
  const bruno = { ...snimek.zarizeni.find((d) => d.id === id)!, CHILD_NAME: '', CHILD_AGE: '', pamet: [], pas: false };
  const bela = { ...bruno, id: 'hugo-99', nazev: 'Běla', umisteni: 'Pokoj 2', mac: adresa };
  const spoj = { ...snimek.spojeni![id], pripojeno: true, v_rozhovoru: false, stav: 'klid', fw: '2.3', ota_revize: revize, nepotvrzeno: undefined };
  const spojeni = { [id]: spoj, [bela.id]: { ...spoj, ota_revize: druha } };
  const stav = { ...snimek, zarizeni: [bruno, bela], spojeni, navstevy: {}, cekajiciNaParovani: [] };

  await page.addInitScript((prvni) => {
    window.EventSource = class extends EventTarget {
      static CLOSED = 2;
      readyState = 1;
      onerror?: () => void;
      constructor() {
        super();
        window.addEventListener('snimek', (ev) => this.poslat((ev as CustomEvent).detail));
        window.addEventListener('vypadek', () => this.onerror?.());
        setTimeout(() => this.poslat(prvni), 10);
      }
      poslat(data: unknown) {
        if (this.readyState === 1) this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(data) }));
      }
      close() { this.readyState = 2; }
    } as unknown as typeof EventSource;
  }, stav);
  const poslat = (zmena: Partial<Snapshot>) => page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent('snimek', { detail }));
  }, { ...stav, ...zmena });
  const pozadavky: { metoda: string; cesta: string; data: unknown }[] = [];
  let pokracovat!: () => void;
  const cekani = new Promise<void>((resolve) => { pokracovat = resolve; });
  const prehled = { povoleno: true, soubory: [soubor], nacteno: 0 };
  const odpoved = { ok: true, zprava: '' };
  await page.route(/\/api\/(firmware(?:\/.*)?|zarizeni\/[^/]+\/ota)$/, async (route) => {
    const req = route.request();
    const cesta = new URL(req.url()).pathname;
    const metoda = req.method();
    if (cesta === '/api/firmware/prehled' && metoda === 'GET') {
      prehled.nacteno += 1;
      return route.fulfill({ json: { povoleno: prehled.povoleno, soubory: prehled.povoleno ? prehled.soubory : [] } });
    }
    const nahrat = cesta === '/api/firmware' && metoda === 'POST';
    pozadavky.push({ metoda, cesta, data: nahrat ? req.headers()['x-nazev-souboru'] : req.postDataJSON() });
    await cekani;
    if (nahrat) prehled.soubory = [soubor];
    if (metoda === 'DELETE') prehled.soubory = [];
    await route.fulfill({ json: nahrat ? soubor : odpoved });
  });
  await page.goto(cesta);
  const sekce = page.getByRole('region', { name: 'Firmware', exact: true });
  const dialog = page.getByRole('dialog');
  const odeslat = dialog.getByRole('button', { name: 'Odeslat příkaz' });
  const zvolit = () => sekce.getByRole('radio', { name: /Hugo-2/ }).check();
  const davka = async () => {
    await zvolit();
    await sekce.getByRole('button', { name: 'Zkontrolovat všechny (2)' }).click();
    await expect(odeslat).toBeEnabled();
  };
  return { bruno, bela, spojeni, poslat, pozadavky, pokracovat, prehled, odpoved, sekce, dialog, odeslat, zvolit, davka };
}

const vejdeSe = (prvek: Locator) => expect.poll(() => prvek.evaluate((e) =>
  e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().left >= 0,
)).toBe(true);

function prikaz(id: string, mac: string, ota_revize: string) {
  return { metoda: 'POST', cesta: '/api/zarizeni/' + id + '/ota', data: { soubor: soubor.soubor, sha256: soubor.sha256, mac, ota_revize } };
}

test('vypnutá správa nemá ovládací prvky, chybějící otisk blokuje smazání i odeslání', async ({ page }) => {
  const { prehled, sekce, pozadavky } = await pripravitObrazovku(page);
  prehled.povoleno = false;
  await page.reload();
  await expect(sekce).toContainText('na serveru vypnuté');
  await expect(sekce.getByRole('button')).toHaveCount(0);
  prehled.povoleno = true;
  prehled.soubory = [{ ...soubor, sha256: '' }];
  await page.reload();
  await expect(sekce.getByRole('radio')).toBeDisabled();
  await expect(sekce.getByRole('button', { name: /Smazat/ })).toBeDisabled();
  await expect(sekce.getByRole('button', { name: /Zkontrolovat/ })).toBeDisabled();
  expect(pozadavky).toHaveLength(0);
});

test('sestra nemá přístup k přehledu ani k aktualizaci', async ({ page }) => {
  const { prehled, sekce } = await pripravitObrazovku(page, nastaveni, false);
  await expect(page.getByText('Jen pro správce', { exact: true }).first()).toBeVisible();
  await expect(sekce).toHaveCount(0);
  await page.goto('/zarizeni');
  await expect(page.getByText(MEDVIDEK.nazev, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Aktualizovat firmware/ })).toHaveCount(0);
  expect(prehled.nacteno).toBe(0);
});

test('nahrání, změna verze pod stejným názvem a potvrzené smazání na telefonu', async ({ page }, info) => {
  const { prehled, sekce, dialog, pozadavky, pokracovat } = await pripravitObrazovku(page);
  pokracovat();
  prehled.soubory = [];
  await sekce.getByRole('button', { name: 'Obnovit seznam' }).click();
  await expect(sekce).toContainText('Zatím tu není žádný firmware');
  await sekce.locator('input[type=file]').setInputFiles({ name: soubor.soubor, mimeType: 'application/octet-stream', buffer: Buffer.from('test') });
  await expect(sekce.getByRole('radio')).toBeChecked();
  expect(pozadavky).toEqual([{ metoda: 'POST', cesta: '/api/firmware', data: soubor.soubor }]);
  await page.setViewportSize({ width: 320, height: 800 });
  await vejdeSe(sekce);
  const smazat = sekce.getByRole('button', { name: 'Smazat ' + soubor.soubor });
  const potvrdit = dialog.getByRole('button', { name: 'Smazat soubor' });
  prehled.soubory = [{ ...soubor, sha256: 'c'.repeat(64) }];
  await smazat.click();
  await expect(dialog).toContainText('Vybraný soubor se změnil');
  await expect(potvrdit).toHaveCount(0);
  await page.keyboard.press('Escape');
  await sekce.getByRole('button', { name: 'Obnovit seznam' }).click();
  await expect(sekce.getByRole('radio')).not.toBeChecked();
  await smazat.click();
  await expect(dialog).toContainText(prehled.soubory[0].sha256);
  await expect(potvrdit).toBeEnabled();
  await vejdeSe(dialog);
  await dialog.screenshot({ path: info.outputPath('smazat.png'), animations: 'disabled' });
  expect(pozadavky).toHaveLength(1);
  await potvrdit.click();
  await expect(dialog).toBeHidden();
  await expect(sekce).toContainText('Zatím tu není žádný firmware');
  expect(pozadavky[1]).toEqual({ metoda: 'DELETE', cesta: '/api/firmware/' + soubor.soubor, data: { sha256: 'c'.repeat(64) } });
});

test('přímá volba v seznamu zůstává u původního připojení a verze', async ({ page }, info) => {
  const { dialog, odeslat, poslat, spojeni, pozadavky, pokracovat, prehled } = await pripravitObrazovku(page, '/zarizeni');
  const otevrit = page.getByRole('button', { name: 'Aktualizovat firmware: ' + MEDVIDEK.nazev });
  await otevrit.click();
  await expect(odeslat).toBeDisabled();
  await dialog.getByLabel('Nahraný soubor').selectOption(soubor.soubor);
  await expect(dialog).toContainText(MEDVIDEK.mac);
  await expect(dialog).toContainText(soubor.sha256);
  await page.setViewportSize({ width: 320, height: 800 });
  await vejdeSe(dialog);
  await dialog.screenshot({ path: info.outputPath('telefon.png'), animations: 'disabled' });
  await poslat({ spojeni: { ...spojeni, [id]: { ...spojeni[id], ota_revize: druha } } });
  await expect(dialog).toContainText('Výběr medvídků se mezitím změnil');
  await poslat({});
  await expect(odeslat).toHaveCount(0);
  expect(pozadavky).toHaveLength(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
  prehled.povoleno = false;
  await otevrit.click();
  await expect(dialog).toContainText('na serveru vypnuté');
  await expect(odeslat).toHaveCount(0);
  await page.keyboard.press('Escape');
  prehled.povoleno = true;
  await otevrit.click();
  await dialog.getByLabel('Nahraný soubor').selectOption(soubor.soubor);
  await odeslat.evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect.poll(() => pozadavky.length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  pokracovat();
  await expect(dialog).toContainText('Potvrzené příkazy (1/1)');
  await expect(odeslat).toHaveCount(0);
  expect(pozadavky).toEqual([prikaz(id, MEDVIDEK.mac, revize)]);
});

test('před dávkou zobrazí přesný seznam a pošle jen potvrzené příkazy', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { davka, sekce, dialog, odeslat, pozadavky, pokracovat, poslat, spojeni, bela, zvolit } = await pripravitObrazovku(page);
  await zvolit();
  await expect(sekce).toContainText(soubor.sha256);
  await expect(sekce).not.toContainText('MD5');
  await sekce.screenshot({ path: info.outputPath('prehled.png'), animations: 'disabled' });
  await davka();
  await expect(dialog).toContainText(MEDVIDEK.mac);
  await expect(dialog).toContainText(bela.mac);
  await expect(dialog).toContainText(soubor.sha256);
  await expect(dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
  await dialog.screenshot({ path: info.outputPath('davka.png'), animations: 'disabled' });
  expect(pozadavky).toHaveLength(0);
  await odeslat.click();
  await expect.poll(() => pozadavky.length).toBe(1);
  await poslat({ spojeni: { ...spojeni, [id]: { ...spojeni[id], nepotvrzeno: 'ota' } } });
  pokracovat();
  await expect(dialog).toContainText('Potvrzené příkazy (2/2)');
  await expect(dialog).toContainText('Instalaci ověřte po novém připojení');
  await expect(dialog).not.toContainText('aktualizace začala');
  expect(pozadavky).toEqual([prikaz(id, MEDVIDEK.mac, revize), prikaz(bela.id, adresa, druha)]);
  await dialog.getByRole('button', { name: 'Zavřít' }).click();
  await expect(sekce.getByRole('button', { name: 'Aktualizovat – ' + MEDVIDEK.nazev })).toBeDisabled();
  await expect(sekce).toContainText('Čeká na nové připojení');
});

test('u jednoho medvídka v nastavení odmítnutí nehlásí úspěch a pokus neopakuje', async ({ page }) => {
  const { zvolit, sekce, odeslat, dialog, pokracovat, pozadavky, odpoved } = await pripravitObrazovku(page);
  odpoved.ok = false;
  pokracovat();
  await zvolit();
  await sekce.getByRole('button', { name: 'Aktualizovat – Běla' }).click();
  await expect(dialog).toContainText(adresa);
  await expect(dialog).not.toContainText(MEDVIDEK.mac);
  expect(pozadavky).toHaveLength(0);
  await odeslat.click();
  await expect(dialog.getByRole('alert')).toContainText('nepodařilo potvrdit');
  await expect(odeslat).toHaveCount(0);
  expect(pozadavky).toEqual([prikaz('hugo-99', adresa, druha)]);
});

test('změna obrazu před potvrzením nebo odmítnutí verze na serveru zastaví celou dávku', async ({ page }) => {
  const { prehled, dialog, odeslat, pozadavky, zvolit, sekce } = await pripravitObrazovku(page);
  await zvolit();
  const kontrola = sekce.getByRole('button', { name: 'Zkontrolovat všechny (2)' });
  prehled.soubory = [{ ...soubor, sha256: 'c'.repeat(64) }];
  await kontrola.click();
  await expect(dialog).toContainText('Vybraný soubor se změnil');
  await expect(odeslat).toHaveCount(0);
  expect(pozadavky).toHaveLength(0);
  await page.keyboard.press('Escape');
  prehled.soubory = [soubor];
  await kontrola.click();
  let pocet = 0;
  await page.route('**/api/zarizeni/*/ota', (route) => {
    pocet += 1;
    return route.fulfill({ status: 409, json: { chyba: 'Verze firmwaru se změnila. Obnovte seznam.' } });
  });
  await odeslat.click();
  await expect(dialog.getByRole('alert')).toContainText('Verze firmwaru se změnila');
  await expect(dialog.getByRole('button', { name: 'Zavřít' })).toBeFocused();
  await expect(dialog).toContainText('Neodesláno');
  await expect(odeslat).toHaveCount(0);
  expect(pocet).toBe(1);
});

test('při zpoždění přehledu, nahrání i smazání uvolní ovládání a nabídne ruční ověření', async ({ page }) => {
  await page.clock.install();
  const { sekce, dialog, poslat, pokracovat, pozadavky, prehled } = await pripravitObrazovku(page);
  const obnovit = sekce.getByRole('button', { name: 'Obnovit seznam' });
  await expect(obnovit).toBeEnabled();
  const vyprset = async () => {
    await poslat({});
    await page.clock.fastForward(16_000);
  };
  let zpozdeno = false;
  let uvolnit!: () => void;
  const cekani = new Promise<void>((resolve) => { uvolnit = resolve; });
  await page.route('**/api/firmware/prehled', async (route) => {
    zpozdeno = true;
    await cekani;
    await route.fulfill({ json: { povoleno: true, soubory: [] } });
  }, { times: 1 });
  await obnovit.click();
  await expect.poll(() => zpozdeno).toBe(true);
  await vyprset();
  await expect(sekce.getByRole('alert')).toContainText('Centrum neodpovědělo včas');
  const nacteno = prehled.nacteno;
  uvolnit();
  await sekce.getByRole('button', { name: 'Zkusit znovu' }).click();
  await expect(sekce.getByRole('radio')).toBeVisible();
  expect(prehled.nacteno).toBe(nacteno + 1);
  await sekce.locator('input[type=file]').setInputFiles({ name: 'Test.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('test') });
  await expect.poll(() => pozadavky.length).toBe(1);
  await vyprset();
  await expect(sekce.getByRole('alert')).toContainText('Soubor už může být uložený');
  await expect(sekce.getByRole('alert')).toContainText('ověřte název i otisk');
  await obnovit.click();
  await sekce.getByRole('button', { name: 'Smazat ' + soubor.soubor }).click();
  await dialog.getByRole('button', { name: 'Smazat soubor' }).click();
  await expect.poll(() => pozadavky.length).toBe(2);
  await vyprset();
  await expect(dialog.getByRole('alert')).toContainText('Soubor už může být smazaný');
  await expect(dialog.getByRole('button', { name: 'Smazat soubor' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Zavřít' }).click();
  pokracovat();
  await expect(obnovit).toBeEnabled();
  expect(pozadavky.map((p) => p.metoda)).toEqual(['POST', 'DELETE']);
});

test('při živém spojení ukončí čekání na odpověď, vysvětlí ověření a dávku neopakuje', async ({ page }) => {
  await page.clock.install();
  const { sekce, dialog, odeslat, davka, poslat, pokracovat, pozadavky } = await pripravitObrazovku(page);
  await davka();
  await odeslat.click();
  await expect.poll(() => pozadavky.length).toBe(1);
  // Snímky přicházejí dál. Pouze odpověď na první příkaz nedorazila.
  await poslat({});
  await page.clock.fastForward(16_000);
  await expect(dialog.getByRole('alert')).toContainText('Centrum neodpovědělo včas');
  await expect(dialog).toContainText('Příkaz mohl dorazit');
  await expect(dialog).toContainText('ověřte připojení medvídka a verzi jeho firmwaru');
  await expect(dialog).toContainText('Neodesláno');
  await expect(odeslat).toHaveCount(0);
  const zavrit = dialog.getByRole('button', { name: 'Zavřít' });
  await expect(zavrit).toBeFocused();
  pokracovat();
  await zavrit.click();
  await expect(dialog).toBeHidden();
  await sekce.getByRole('button', { name: 'Obnovit seznam' }).click();
  await expect(sekce.getByRole('radio')).toBeChecked();
  await poslat({});
  await page.clock.fastForward(16_000);
  expect(pozadavky).toEqual([prikaz(id, MEDVIDEK.mac, revize)]);
});

for (const duvod of ['jiný medvídek', 'výpadek', 'zámek', 'odchod z nastavení']) {
  test('nedokončí původní dávku po změně – ' + duvod, async ({ page }) => {
    const { pozadavky, davka, odeslat, pokracovat, poslat, bruno, bela, dialog } = await pripravitObrazovku(page);
    await davka();
    await odeslat.click();
    await expect.poll(() => pozadavky.length).toBe(1);
    if (duvod === 'výpadek') {
      await page.evaluate(() => window.dispatchEvent(new Event('vypadek')));
      await expect(dialog).toContainText('Čekáme na aktuální údaje');
      await poslat({});
    } else if (duvod === 'jiný medvídek') {
      await poslat({ zarizeni: [bruno, { ...bela, mac: '02:48:55:47:4F:04' }] });
      await expect(dialog).toContainText('Výběr medvídků se mezitím změnil');
      await poslat({});
    } else if (duvod === 'zámek') {
      await poslat({ zamceno: true, zarizeni: [], spojeni: {} });
      await expect(dialog.filter({ hasText: 'Kontrola před aktualizací' })).toHaveCount(0);
    } else {
      await page.evaluate(() => {
        history.pushState({}, '', '/zarizeni');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await expect(dialog).toHaveCount(0);
    }
    const prijata = page.waitForResponse('**/api/zarizeni/*/ota');
    pokracovat();
    await (await prijata).finished();
    if (duvod === 'výpadek' || duvod === 'jiný medvídek') {
      await expect(dialog).toContainText('Potvrzené příkazy (1/2)');
      await expect(dialog).toContainText('Neodesláno');
    }
    await expect(odeslat).toHaveCount(0);
    // Po předání odpovědi aplikaci musí být fronta stále zastavená.
    await page.evaluate(() => new Promise<void>((hotovo) => requestAnimationFrame(() => requestAnimationFrame(() => hotovo()))));
    expect(pozadavky).toEqual([prikaz(id, MEDVIDEK.mac, revize)]);
  });
}
