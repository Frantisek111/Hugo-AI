import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Snapshot, WifiProfil } from '../src/shared/schema';
import { SPRAVCE, dorucitSnimek, pripravit, prihlasitUI, riditSnimky } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

const cilovaCesta = 'C:/Test/Arduino/' + 'synteticky-projekt-'.repeat(4) + 'Hugo/config.h';
const maska = '#define WIFI_PASS "•••••"';
const chyba = 'Náhled už neplatí. Načtěte ho znovu a zkontrolujte nastavení.';

async function otevrit(page: Page, sluzby = { sluzbyPovoleny: true, chybejiciTajne: [] as string[] }, profil?: WifiProfil) {
  const zaklad = '/api/zarizeni/' + id + '/';
  const cil = { id, wifi_profil: profil?.nazev ?? '', ssid: profil?.ssid ?? '' };
  const revize: string[] = [];
  const zapisy: unknown[] = [];
  const primeCteni: string[] = [];
  const odpoved = { status: 409, json: {} as object };
  // Přepíšeme cíl až při kliknutí. Prohlížeč dostane jen smyšlený soubor, požadavek na server neodejde.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => { document.documentElement.dataset.kopie = text; },
    } });
    document.addEventListener('click', (event) => {
      const odkaz = event.target;
      if (!(odkaz instanceof HTMLAnchorElement) || !odkaz.pathname.endsWith('/config.h')) return;
      const zaznam = document.documentElement.dataset;
      zaznam.odkaz = odkaz.pathname + odkaz.search;
      zaznam.pocet = String(Number(zaznam.pocet ?? 0) + 1);
      odkaz.href = 'data:text/plain,synteticka-priloha';
    }, true);
  });
  await page.context().route(/\/api\/zarizeni\/[^/]+\/(?:config\.h|export|zapsat-firmware)(?:\?.*)?$/, async (route) => {
    const req = route.request();
    const cesta = new URL(req.url()).pathname;
    if (cesta === zaklad + 'export' && req.method() === 'GET') {
      const rev = randomUUID();
      revize.push(rev);
      return route.fulfill({ json: {
        cil, revize_exportu: rev, nahled: maska + '\n// Náhled ' + revize.length, ...sluzby, prepsanaPole: [],
        cilovaCesta, cilExistuje: true,
      } });
    }
    if (cesta === zaklad + 'zapsat-firmware' && req.method() === 'POST') {
      zapisy.push(req.postDataJSON());
      return route.fulfill(odpoved);
    }
    primeCteni.push(cesta);
    return route.abort();
  });
  await prihlasitUI(page, SPRAVCE);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const stav: Snapshot = await (await page.request.get('/api/stav')).json();
  const medvidek = stav.zarizeni.find((d) => d.id === id)!;
  medvidek.wifi_profil = cil.wifi_profil;
  stav.nastaveni.wifi_profily = profil ? [profil] : [];
  await riditSnimky(page, stav);
  await page.goto('/zarizeni?zarizeni=' + id + '&tab=export');
  const nahled = page.getByLabel('Maskovaný náhled config.h');
  await expect(nahled).toContainText(maska);
  const stahnout = page.getByRole('button', { name: 'Stáhnout config.h', exact: true });
  const zapsat = page.getByRole('button', { name: 'Zapsat do firmware', exact: true });
  const dialog = page.getByRole('dialog', { name: /^(Stáhnout|Zapsat) config\.h/ });
  const novyNahled = async (pred: number) => {
    // Po návratu na kartu se porovnává právě zobrazený náhled s posledním požadavkem.
    await expect.poll(async () => {
      const [text] = await nahled.allTextContents();
      return revize.length > pred && text === maska + '\n// Náhled ' + revize.length;
    }).toBe(true);
  };
  return { zaklad, revize, zapisy, primeCteni, odpoved, nahled, stahnout, zapsat, dialog, novyNahled, stav, cil };
}

for (const width of [320, 1280]) {
  test('potvrzení stažení s maskovanou kopií při šířce ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    const s = await otevrit(page);
    const html = page.locator('html');
    const odkazy = page.locator('a[href*="config.h"]');
    await expect(odkazy).toHaveCount(0);
    await page.getByRole('button', { name: 'Zkopírovat', exact: true }).click();
    await expect(html).toHaveAttribute('data-kopie', (await s.nahled.textContent())!);
    await s.stahnout.click();
    await expect(s.dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
    await expect(s.dialog).toContainText(id);
    await expect(s.dialog).toContainText('skutečné klíče a hesla');
    await expect(s.dialog).toContainText('Bez profilu Wi-Fi zůstanou název sítě i heslo v souboru prázdné.');
    await expect(odkazy).toHaveCount(0);
    expect(await s.dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    if (process.env.E2E_SHOTS) {
      await page.screenshot({ animations: 'disabled', path: join(process.env.E2E_SHOTS, 'export-' + width + '.png') });
    }
    await page.keyboard.press('Enter');
    await expect(s.dialog).toHaveCount(0);
    await expect(s.stahnout).toBeFocused();
    expect(await html.getAttribute('data-odkaz')).toBeNull();

    await s.stahnout.click();
    const pred = s.revize.length;
    const soubor = page.waitForEvent('download');
    await s.dialog.getByRole('button', { name: 'Stáhnout config.h' }).click();
    expect((await soubor).suggestedFilename()).toBe('config.h');
    await expect(html).toHaveAttribute('data-odkaz', s.zaklad + 'config.h?stahnout=1&revize_exportu=' + s.revize[pred - 1]);
    await expect(html).toHaveAttribute('data-pocet', '1');
    await expect(odkazy).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Pokud config.h chybí, obnovte náhled' })).toBeVisible();
    await s.novyNahled(pred);
    const obnovit = page.getByRole('button', { name: 'Obnovit náhled' });
    const poStazeni = s.revize.length;
    await obnovit.click();
    await s.novyNahled(poStazeni);
    expect(s.primeCteni).toEqual([]);
    expect(s.zapisy).toEqual([]);
  });
}

test('při odebrání profilu zavře potvrzení a nabídne výběr sítě bez další žádosti o soubor', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const profil = { nazev: 'Cvičná síť', ssid: 'Hugo-Test' };
  const s = await otevrit(page, undefined, profil);
  const panel = page.getByRole('region', { name: 'Export config.h' });
  await expect(panel).toContainText('Profil „Cvičná síť“ používá síť „Hugo-Test“.');
  await s.zapsat.click();
  await expect(s.dialog).toContainText('Hugo-Test');
  const pred = s.revize.length;
  s.stav.nastaveni.wifi_profily = [];
  await dorucitSnimek(page, s.stav);
  await expect(s.dialog).toHaveCount(0);
  await expect(s.nahled).toHaveCount(0);
  await expect(panel.getByRole('alert')).toContainText('Uložený profil Wi-Fi není dostupný.');
  s.stav.nastaveni.wifi_profily = [profil, { nazev: 'Cvicna-sit', ssid: 'Jina-Test' }];
  await dorucitSnimek(page, s.stav);
  await expect(panel.getByRole('alert')).toContainText('Více profilů Wi-Fi');
  await expect(s.stahnout).toHaveCount(0);
  await expect(s.zapsat).toHaveCount(0);
  expect(s.revize).toHaveLength(pred);
  if (process.env.E2E_SHOTS) {
    await page.screenshot({ animations: 'disabled', path: join(process.env.E2E_SHOTS, 'export-profil-320.png') });
  }
  await panel.getByRole('button', { name: 'Vybrat Wi-Fi' }).click();
  const sit = page.getByRole('combobox', { name: /Wi-Fi síť/ });
  await expect(sit).toBeFocused();
  await expect(sit.locator('option:checked')).toHaveText('Nedostupný profil „Cvičná síť“');
  await expect(sit.locator('option:enabled')).toHaveText(['Bez profilu']);
  await sit.selectOption({ label: 'Bez profilu' });
  await expect(page.getByRole('button', { name: 'Zahodit', exact: true })).toBeEnabled();
  expect(s.primeCteni).toEqual([]);
  expect(s.zapisy).toEqual([]);
});

test('nespojí údaje z náhledu s jiným medvídkem ani sítí po změně na disku', async ({ page }) => {
  const s = await otevrit(page, undefined, { nazev: 'Cvičná', ssid: 'Sit A' });
  const panel = page.getByRole('region', { name: 'Export config.h' });
  const puvodni = { ...s.cil };
  for (const zmena of [{ ssid: 'Sit B' }, { wifi_profil: 'Jiný profil' }, { id: 'hugo-99' }]) {
    Object.assign(s.cil, zmena);
    await panel.getByRole('button', { name: 'Obnovit náhled' }).click();
    await expect(panel.getByRole('alert')).toContainText('Náhled neodpovídá');
    await expect(s.nahled).toHaveCount(0);
    await expect(s.zapsat).toHaveCount(0);
    await expect(s.stahnout).toHaveCount(0);
    Object.assign(s.cil, puvodni);
    await panel.getByRole('button', { name: 'Zkusit znovu' }).click();
    await expect(s.nahled).toContainText(maska);
  }
  expect(s.primeCteni).toEqual([]);
  expect(s.zapisy).toEqual([]);
});

test('odliší vypnuté služby od chybějících klíčů i při změně povolení', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const klice = ['ANTHROPIC_API_KEY', 'SONIOX_API_KEY', 'ELEVENLABS_API_KEY'];
  const sluzby = { sluzbyPovoleny: false, chybejiciTajne: [...klice] };
  const s = await otevrit(page, sluzby, { nazev: 'Test', ssid: 'Hugo-Test' });
  const panel = page.getByRole('region', { name: 'Export config.h' });
  const duvod = panel.getByText(/Cloudové služby jsou vypnuté/);
  const nadpis = panel.getByRole('heading', { name: 'Chybějící tajné hodnoty' });
  const obnovit = async () => {
    const pred = s.revize.length;
    await panel.getByRole('button', { name: 'Obnovit náhled' }).click();
    await s.novyNahled(pred);
  };
  await expect(duvod).toContainText('Anthropic, Soniox a ElevenLabs');
  await expect(nadpis).toHaveCount(0);
  await expect(panel.getByRole('listitem')).toHaveCount(0);
  sluzby.chybejiciTajne.push('WIFI_PASS_TEST');
  await obnovit();
  await expect(duvod).toBeVisible();
  await expect(nadpis).toBeVisible();
  await expect(panel.getByRole('listitem')).toHaveText(['Heslo k Wi-Fi']);
  if (process.env.E2E_SHOTS) {
    await page.screenshot({ animations: 'disabled', path: join(process.env.E2E_SHOTS, 'export-sluzby-320.png') });
  }
  sluzby.sluzbyPovoleny = true;
  await obnovit();
  await expect(duvod).toHaveCount(0);
  await expect(panel.getByRole('listitem')).toHaveText(['Klíč Anthropic (Claude)', 'Klíč Soniox', 'Klíč ElevenLabs', 'Heslo k Wi-Fi']);
  expect(s.primeCteni).toEqual([]);
  expect(s.zapisy).toEqual([]);
});

test('po pomalé obnově nezpřístupní starý náhled ani pozdní odpověď', async ({ page }) => {
  await page.clock.install();
  const s = await otevrit(page);
  const pred = s.revize.length;
  let uvolnit!: () => void;
  const cekani = new Promise<void>((resolve) => { uvolnit = resolve; });
  let ceka = false;
  await page.route('**/api/zarizeni/*/export', async (route) => {
    ceka = true;
    await cekani;
    await route.fulfill({ json: {
      cil: s.cil, nahled: 'Opožděný náhled', revize_exportu: randomUUID(), sluzbyPovoleny: true, chybejiciTajne: [], prepsanaPole: [], cilovaCesta, cilExistuje: true,
    } });
  }, { times: 1 });
  await page.getByRole('button', { name: 'Obnovit náhled' }).click();
  await expect.poll(() => ceka).toBe(true);
  await page.clock.fastForward(16_000);
  await expect(page.getByText(/Centrum neodpovědělo včas\. Načtěte data znovu/)).toBeVisible();
  await expect(s.nahled).toHaveCount(0);
  await expect(s.stahnout).toHaveCount(0);
  await expect(s.zapsat).toHaveCount(0);
  uvolnit();
  await page.getByRole('button', { name: 'Zkusit znovu', exact: true }).click();
  await s.novyNahled(pred);
  await expect(page.getByText('Opožděný náhled')).toHaveCount(0);
  expect(s.primeCteni).toEqual([]);
  expect(s.zapisy).toEqual([]);
});

test('po pěti minutách zavře potvrzení a nabídne nový náhled', async ({ page }) => {
  await page.clock.install();
  const s = await otevrit(page);
  await s.stahnout.click();
  await expect(s.dialog).toBeVisible();
  const pred = s.revize.length;
  // Živý server se ozývá po 15 sekundách. Pět minut ticha by testovalo obnovení spojení.
  for (let i = 0; i < 20; i++) {
    await page.clock.fastForward(15_000);
    await dorucitSnimek(page, s.stav);
  }
  expect(s.revize).toHaveLength(pred);
  await expect(s.dialog).toHaveCount(0);
  await expect(page.getByText(/Platnost náhledu vypršela/)).toBeVisible();
  await expect(s.stahnout).toBeDisabled();
  await expect(s.zapsat).toBeDisabled();
  await page.getByRole('button', { name: 'Obnovit náhled' }).click();
  await s.novyNahled(pred);
  await expect(s.stahnout).toBeEnabled();
  expect(await page.locator('html').getAttribute('data-odkaz')).toBeNull();
  expect(s.primeCteni).toEqual([]);
  expect(s.zapisy).toEqual([]);
});

test('při výpadku spojení zahodí potvrzení a před novým výběrem načte další náhled', async ({ page }) => {
  const s = await otevrit(page);
  await s.zapsat.click();
  await expect(s.dialog).toBeVisible();
  const pred = s.revize.length;
  await page.evaluate(() => window.dispatchEvent(new Event('zkusebni-vypadek')));
  await expect(s.dialog).toHaveCount(0);
  await expect(s.nahled).toHaveCount(0);
  await expect(page.getByText('Před exportem počkejte na spojení s Centrem.')).toBeVisible();
  await dorucitSnimek(page, s.stav);
  await s.novyNahled(pred);
  await expect(s.zapsat).toBeEnabled();
  await expect(s.dialog).toHaveCount(0);
  expect(s.primeCteni).toEqual([]);
  expect(s.zapisy).toEqual([]);
});

test('skrytí zavře potvrzení, rozpracované úpravy zabrání stažení i zápisu', async ({ page }) => {
  const s = await otevrit(page);
  await s.stahnout.click();
  const pred = s.revize.length;
  const viditelnost = (hidden: boolean) => page.evaluate((skryto) => {
    Object.defineProperty(document, 'hidden', { value: skryto, configurable: true });
    Object.defineProperty(document, 'visibilityState', { value: skryto ? 'hidden' : 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await viditelnost(true);
  await expect(s.dialog).toHaveCount(0);
  await expect(s.nahled).toHaveCount(0);
  await viditelnost(false);
  await s.novyNahled(pred);
  expect(s.revize).toHaveLength(pred + 1);
  await page.getByRole('tab', { name: 'Údaje', exact: true }).click();
  await page.getByRole('textbox', { name: /Místnost/ }).fill('Testovací místnost');
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await expect(s.stahnout).toBeDisabled();
  await expect(s.zapsat).toBeDisabled();
  await page.getByRole('button', { name: 'Zahodit', exact: true }).click();
  await expect(s.stahnout).toBeEnabled();
  expect(await page.locator('html').getAttribute('data-odkaz')).toBeNull();
  expect(s.primeCteni).toEqual([]);
  expect(s.zapisy).toEqual([]);
});

test('při pomalém zápisu se fokus vrátí do panelu a zápis nelze zopakovat', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 320, height: 820 });
  const s = await otevrit(page);
  const panel = page.getByRole('region', { name: 'Export config.h' });
  const stav = panel.getByRole('status').filter({ hasText: 'Čekám na potvrzení zápisu souboru config.h.' });
  const pred = s.revize.length;
  let uvolnit!: () => void;
  const cekani = new Promise<void>((resolve) => { uvolnit = resolve; });
  await page.route('**/api/zarizeni/*/zapsat-firmware', async (route) => {
    s.zapisy.push(route.request().postDataJSON());
    await cekani;
    await route.fulfill({ json: { ok: true, cesta: cilovaCesta, zaloha: null } });
  });
  await s.zapsat.click();
  const potvrdit = s.dialog.getByRole('button', { name: 'Zapsat do firmware' });
  await potvrdit.focus();
  await page.keyboard.press('Enter');
  try {
    await expect.poll(() => s.zapisy.length).toBe(1);
    await expect(s.dialog).toHaveCount(0);
    await expect(panel).toBeFocused();
    await expect(stav).toBeInViewport();
    await expect(s.zapsat).toBeDisabled();
    await expect(s.stahnout).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Obnovit náhled' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Zkopírovat' })).toBeDisabled();
    await page.keyboard.press('Enter');
    if (process.env.E2E_SHOTS) {
      await page.screenshot({ animations: 'disabled', path: join(process.env.E2E_SHOTS, 'export-zapis-320.png') });
    }
    await page.clock.fastForward(16_000);
    await expect(panel.getByRole('alert')).toContainText('Centrum nepotvrdilo zápis');
    await expect(stav).toHaveCount(0);
  } finally { uvolnit(); }
  await s.novyNahled(pred);
  await expect(s.zapsat).toBeEnabled();
  await expect(page.getByText(/Soubor byl zapsán/)).toHaveCount(0);
  expect(s.zapisy).toEqual([{ revize_exportu: s.revize[pred - 1] }]);
  expect(s.primeCteni).toEqual([]);
});

test('zápis použije revizi jednou a úspěch vyžaduje potvrzení správné cesty', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const s = await otevrit(page);
  s.odpoved.json = { chyba };
  const zapis = async () => {
    const pred = s.revize.length;
    const pocet = s.zapisy.length;
    await s.zapsat.click();
    await expect(s.dialog).toContainText(cilovaCesta);
    await expect(s.dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
    expect(await s.dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await s.dialog.getByRole('button', { name: 'Zapsat do firmware' }).evaluate((el: HTMLButtonElement) => {
      el.click();
      el.click();
    });
    await s.novyNahled(pred);
    expect(s.zapisy.slice(pocet)).toEqual([{ revize_exportu: s.revize[pred - 1] }]);
  };
  await zapis();
  await expect(page.getByText(chyba, { exact: true })).toBeVisible();
  s.odpoved.status = 200;
  s.odpoved.json = { ok: true, cesta: 'jina/config.h', zaloha: null };
  await zapis();
  await expect(page.getByText(/Zápis se nepodařilo ověřit/)).toBeVisible();
  await expect(page.getByText(/Soubor byl zapsán/)).toHaveCount(0);
  s.odpoved.json = { ok: true, cesta: cilovaCesta, zaloha: null };
  await zapis();
  const potvrzeni = page.getByRole('status').filter({ hasText: 'Soubor byl zapsán.' });
  await expect(potvrzeni).toContainText('Firmware v medvídkovi se nezměnil.');
  await expect(potvrzeni).toContainText('Před nahráním do desky zkontrolujte sestavení a zapojení.');
  await expect(potvrzeni).not.toContainText('Upload');
  expect(s.primeCteni).toEqual([]);
});
