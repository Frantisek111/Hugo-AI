// Spuštění z app/ přes node --test mobile-v2/tests/android.mjs. Všechny údaje jsou smyšlené.
import { after, before, test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { PORTY } from '../../e2e/porty.mjs';

const port = process.env.HUGO_E2E_PORT ? PORTY.web : 5293;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
});
after(async () => { await browser?.close(); });

async function telefon(t, timezoneId) {
  const page = await browser.newPage({ viewport: { width: 320, height: 680 }, hasTouch: true, locale: 'cs-CZ', timezoneId });
  t.after(() => page.close());
  const chyby = [];
  page.on('pageerror', e => chyby.push(e.message));
  t.after(() => assert.deepEqual(chyby, []));
  return page;
}

async function obrazovka(page, jmeno, fullPage = true) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, jmeno);
  if (!process.env.SNIMKY) return;
  await mkdir(process.env.SNIMKY, { recursive: true });
  await page.screenshot({ path: process.env.SNIMKY + '/' + jmeno + '.png', fullPage, animations: 'disabled' });
}

for (const edice of ['mobile', 'mobile-v2']) {
  test(edice + ' • provozní adresa pouze z Androidu a opakování při výpadku', async t => {
    const page = await telefon(t);
    const origin = 'https://centrum.detska.nemocnice.test:8443';
    await page.addInitScript(origin => {
      window.pokusy = [];
      window.Capacitor = { nativePromise: async (plugin, metoda, telo) => {
        window.pokusy.push([metoda, telo]);
        if (metoda === 'configuration') return { origin, localTest: false };
        throw new Error('Network failed');
      }};
    }, origin);
    await page.goto(new URL('../../' + edice + '/www/index.html', import.meta.url).href);
    const tl = page.getByRole('button', { name: 'Ověřit a připojit' });
    await expect(page.locator('#provozni-adresa')).toHaveText(origin);
    await expect(page.locator('#server')).toBeHidden();
    await expect(page.locator('#test')).toBeHidden();
    await expect(page.locator('#test-info')).toBeHidden();
    await obrazovka(page, edice + '-provoz');
    for (const zla of ['http://192.168.0.5:5173', 'https://jinde.test', origin + '/cesta']) {
      await page.locator('#server').evaluate((e, adresa) => { e.value = adresa; }, zla);
      await tl.click();
      await expect(page.getByRole('alert')).toContainText('správce');
    }
    await page.locator('#server').evaluate((e, adresa) => { e.value = adresa; }, origin);
    await tl.click();
    await expect(page.getByRole('alert')).toContainText('Wi-Fi');
    await tl.click();
    assert.deepEqual(await page.evaluate(() => window.pokusy), [
      ['configuration', {}], ['connect', { address: origin }], ['connect', { address: origin }],
    ]);
    await page.evaluate(() => { delete window.Capacitor; });
    await tl.click();
    await expect(page.getByRole('alert')).toContainText('Android');
  });

  test(edice + ' • ověření adresy, chyba a opakování bez změny HTTPS', async t => {
    const page = await telefon(t);
    await page.addInitScript(() => {
      window.pokusy = [];
      window.Capacitor = { nativePromise: (plugin, metoda, telo) => {
        if (metoda === 'configuration') return Promise.resolve({
          origin: 'https://centrum.detska.nemocnice.test:8443', localTest: true,
        });
        if (plugin === 'HugoServer' && metoda === 'connect') {
          window.pokusy.push(telo.address);
          return new Promise((ok, chyba) => {
            window.uspech = ok;
            window.odmitni = () => chyba(new Error('Native plugin unavailable'));
          });
        }
        if (metoda === 'discover') return Promise.resolve({ adresy: ['http://192.168.10.8:5173'] });
        return Promise.resolve({ adresy: ['http://192.168.10.8:5173', 'https://centrum.detska.nemocnice.test:8443', 'http://8.8.8.8'] });
      }};
    });
    const url = new URL('../../' + edice + '/www/index.html', import.meta.url).href;
    await page.goto(url);
    const pole = page.locator('#server');
    const odeslat = page.locator('[type="submit"]');
    for (const spatna of ['', 'http://8.8.8.8', 'http://10.2.3.test', '192.168.01.4', '172.32.0.4',
                           'https://a@b.test', 'https://b.test/ucet', 'https://b.test?q', 'https://b.test#',
                           'https://b.test:0', '10.0.0.1:65536', '10.0.0.999']) {
      await pole.fill(spatna);
      await odeslat.click();
      await expect(pole).toHaveAttribute('aria-invalid', 'true');
      await expect(pole).toBeFocused();
    }
    assert.deepEqual(await page.evaluate(() => window.pokusy), []);
    for (const [vstup, adresa] of [
      [' 192.168.0.5 ', 'http://192.168.0.5:5173'],
      ['172.31.0.1:5193', 'http://172.31.0.1:5193'],
      ['http://10.0.0.1:80/', 'http://10.0.0.1'],
      ['https://Centrum.detska.nemocnice.test:8443/', 'https://centrum.detska.nemocnice.test:8443'],
    ]) {
      await pole.fill(vstup);
      if (adresa.startsWith('http:')) await expect(page.locator('#target')).toContainText(adresa);
      await pole.press('Enter');
      await expect(odeslat).toBeDisabled();
      await page.evaluate(() => document.querySelector('form').requestSubmit());
      assert.equal(await page.evaluate(() => window.pokusy.at(-1)), adresa);
      await page.evaluate(() => window.odmitni());
      await expect(page.getByRole('alert')).toContainText('Wi-Fi');
      await expect(page.getByRole('alert')).not.toContainText('Native plugin');
      await expect(pole).toHaveValue(adresa);
      await expect(odeslat).toBeEnabled();
    }
    await obrazovka(page, edice + '-chyba');
    await odeslat.click();
    assert.equal(await page.evaluate(() => window.pokusy.length), 5);
    assert.equal(await page.evaluate(() => window.pokusy.at(-1)), 'https://centrum.detska.nemocnice.test:8443');
    await page.evaluate(() => window.uspech());
    await expect(page.locator('#progress')).toContainText('Otevírám');
    await expect(odeslat).toBeDisabled();
    if (edice === 'mobile-v2') {
      await page.reload();
      await page.emulateMedia({ colorScheme: 'dark' });
      await expect(page.locator('#nedavne button')).toBeVisible();
      await expect(page.locator('#nedavne-test button')).toBeHidden();
      await expect(page.locator('#najit')).toBeHidden();
      await obrazovka(page, 'mobile-v2-pripojit');
      await page.locator('summary').click();
      await expect(page.locator('#nedavne-test button')).toContainText('http://192.168.10.8:5173');
      await page.locator('#najit').click();
      await expect(page.locator('#nalezene button')).toBeVisible();
      await obrazovka(page, 'mobile-v2-nalezeno');
      assert(await page.locator('#nedavne button b').evaluate(b => b.clientHeight <= Math.ceil(parseFloat(getComputedStyle(b).lineHeight))));
      await page.locator('#nedavne button').click();
      await expect(page.locator('#najit')).toBeDisabled();
      await expect(page.locator('#nalezene button')).toBeDisabled();
      await page.evaluate(() => window.odmitni());
      await expect(pole).toHaveValue('https://centrum.detska.nemocnice.test:8443');
      await page.locator('#nalezene button').click();
      assert.deepEqual(await page.evaluate(() => window.pokusy), ['https://centrum.detska.nemocnice.test:8443', 'http://192.168.10.8:5173']);
    }
    await page.reload();
    await page.evaluate(() => { delete window.Capacitor; });
    await pole.fill('127.0.0.1');
    await odeslat.click();
    await expect(page.getByRole('alert')).toContainText('Android');
  });
}

// Vite načte běžnou vstupní stránku aplikace. SSE a API řídíme z testu kvůli souběhu připojení,
// zámku a vydání na druhém telefonu. Žádné volání nesmí zamířit na skutečné Centrum.
let vite;
after(async () => { await vite?.close(); });

const navsteva = {
  id: '6bd25045-476f-46a1-8352-74dc8c08f711', stav: 'ceka', zarizeni: '', oddeleni: 'Odběry',
  dite_jmeno: 'Tobiáš', dite_vek: '6', vysetreni: 'ekg', jazyk: 'sk', fhir_patient: 'test-456',
  nazev_zarizeni: '', umisteni: '', zacatek: '2026-09-09T10:00:00Z', anonymizovano: false,
  faze_aktualni: null, casova_osa: [], souhrn: null,
  konec: null, strach: { pred: null, po: null, behem: [] }, planovano: '2026-09-10T09:30:00Z',
  plan: { text: 'Chci držet tátu za ruku.', zdroj: 'domov', cas: '2026-09-09T11:00:00Z' },
  priprava: [{ krok: 'priprava', jak: 'vysvetleno', cas: '2026-09-09T11:10:00Z' },
    { krok: 'nalepky', jak: 'zkouska', cas: '2026-09-09T11:15:00Z' }],
};
const sestra = {
  jmeno: 'Eva Testová', osobni_cislo: 'EVA1', aktivni: true, ma_pin: true, musi_zmenit_heslo: false,
  vytvoreno: '2025-01-01T10:00:00Z', posledni_prihlaseni: null,
};
const zvire = { id: 'b1', mac: '02:00:00:00:00:01', nazev: 'Bruno', oddeleni: 'Odběry', umisteni: 'Pokoj 1', CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '', DEFAULT_VOLUME: 40 };
const cilVydani = ({ mac, oddeleni, nazev, umisteni }) => ({ mac, oddeleni, nazev, umisteni });
const zkusebniVolani = id => ({
  id, stav: 'nove', volat: true, uroven: 'nalehave', zarizeni: 'b1', nazev_zarizeni: 'Bruno', cas: new Date().toISOString(),
  umisteni: 'Pokoj 1', popis: '', citace: '', zdroj: 'medvidek', eskalovano: false, ponechat: false,
});
const zive = {
  revize_pohledu: '00000000-0000-4000-8000-000000000001',
  zarizeni: [{ ...zvire, id: 'b2', mac: '02:00:00:00:00:02', nazev: 'Běla', umisteni: 'Pokoj 2', oddeleni: 'Ambulance' }, zvire],
  spojeni: { b1: { pripojeno: true, stav: 'klid' }, b2: { pripojeno: true, stav: 'klid' } },
  nastaveni: { oddeleni: ['Odběry', 'Ambulance'] }, upozorneni: [], navstevy: {},
};
const revize = popis => createHash('sha256').update(popis).digest('hex');
const revizeBruna = revize('Bruno na odběrech, pokoj 1');
const vydano = {
  ...zive, zarizeni: [{ ...zvire, CHILD_NAME: 'Tobiáš', CHILD_AGE: '6', PROCEDURE: 'ekg' }],
  navstevy: { b1: { ...navsteva, stav: 'probiha', zarizeni: 'b1' } },
  revize_vraceni: { b1: revizeBruna },
};
const tlacitko = (stranka, name) => stranka.getByRole('button', { name, exact: true });
const potvrzeno = { ok: true, zprava: '' };
const predano = { ...potvrzeno, odlozeno: false };
const odlozeno = { ok: true, odlozeno: true, zprava: 'Medvídek příkaz zatím nepotvrdil.' };

// Odpověď pustíme až po změně role nebo zámku. Další požadavky už obslouží běžná maketa.
async function pozastavit(page, cesta, akce) {
  let pozde;
  await page.route(cesta, route => { pozde = route; }, { times: 1 });
  await akce();
  await expect.poll(() => !!pozde).toBe(true);
  return async data => {
    await pozde.fulfill(data);
    await (await pozde.request().response()).finished();
  };
}

async function oddeleni(t, timezoneId) {
  if (!vite) {
    const { createServer } = await import('vite');
    vite = await createServer({
      cacheDir: 'node_modules/.vite-mobile-v2', logLevel: 'error',
      server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    });
    await vite.listen();
  }
  const page = await telefon(t, timezoneId);
  const api = {
    zamceno: false, role: 'sestra', vydani: [], vraceni: [], chybaVydani: 0, chybaSeznamu: false,
    cekajici: [navsteva, { ...navsteva, id: '6bd25045-476f-46a1-8352-74dc8c08f712', dite_jmeno: 'Klára', oddeleni: 'Ambulance' },
      { ...navsteva, id: '6bd25045-476f-46a1-8352-74dc8c08f713', dite_jmeno: 'Neaktivní', stav: 'uzavreno' }],
    pacienti: [], dotazyNaPacienty: [], prepis: [], cteni: 0,
  };
  await page.route('**/api/**', route => {
    const cesta = new URL(route.request().url()).pathname;
    const zmenaZamku = route.request().method() === 'POST'
      && (cesta === '/api/ucet/zamknout' || cesta === '/api/ucet/odemknout');
    if (zmenaZamku) api.zamceno = cesta === '/api/ucet/zamknout';
    if (cesta === '/api/ucet/stav' || zmenaZamku) return route.fulfill({ json: {
      prvniSpusteni: false, revize_pohledu: zive.revize_pohledu, zamceno: api.zamceno,
      uzivatel: { ...sestra, id: api.uzivatel ?? 'demo', role: api.role, oddeleni: zive.nastaveni.oddeleni },
    } });
    if (cesta === '/api/navstevy' && route.request().url().endsWith('?stav=ceka')) {
      return api.chybaSeznamu ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: api.cekajici });
    }
    if (cesta === '/api/iris/pacienti' && route.request().method() === 'POST') {
      const dotaz = route.request().postDataJSON();
      api.dotazyNaPacienty.push(dotaz);
      return route.fulfill({ json: {
        zapnuto: api.pacienti.length > 0, dalsi: false, nejednoznacne: false,
        pacienti: dotaz.hledat ? api.pacienti.filter(p => p.jmeno === dotaz.hledat && p.oddeleni === dotaz.oddeleni) : [],
      } });
    }
    if (cesta === '/api/upozorneni') return route.fulfill({ json: [] });
    if (cesta === '/api/upozorneni/a/jdu') return route.fulfill({ json: {
      ...zkusebniVolani('a'), stav: 'jde', jde_kdo: sestra.jmeno, jde_cas: new Date().toISOString(),
    } });
    if (cesta.endsWith('/rozhovory')) {
      api.cteni++;
      return route.fulfill({ json: api.prepis });
    }
    if (cesta.endsWith('/vydat')) {
      api.vydani.push({ cesta, ...route.request().postDataJSON() });
      return api.chybaVydani ? route.fulfill({ status: api.chybaVydani, json: { chyba: 'Medvídek zatím není připravený. Počkejte, až bude v klidu.' } }) : route.fulfill({ json: predano });
    }
    if (cesta.endsWith('/vratit')) {
      api.vraceni.push({ cesta, telo: route.request().postDataJSON() });
      return api.konfliktVraceni ? route.fulfill({ status: 409, json: { chyba: 'Návštěva se mezitím změnila. Zkontrolujte, kdo má medvídka nyní.' } }) : route.fulfill({ json: predano });
    }
    if (/\/(prikaz|rict|faze|souhrn)$/.test(cesta)) return route.fulfill({ json: potvrzeno });
    return route.fulfill({ status: 204 });
  });
  await page.addInitScript(stav => {
    window.EventSource = class extends EventTarget {
      static CLOSED = 2;
      constructor() {
        super();
        window.snapshot = data => {
          stav = data;
          this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(data) }));
        };
        window.vypadek = () => this.onerror();
        window.otevritSpojeni = () => { this.onopen(); this.dispatchEvent(new Event('ping')); };
        window.poPripojeni = data => { stav = data; };
        queueMicrotask(() => window.snapshot(stav));
      }
      close() {}
    };
  }, zive);
  await page.goto(`http://127.0.0.1:${port}/mobile-v2/web/`);
  const otevrit = tlacitko(page, 'Vydat k návštěvě');
  await expect(otevrit).toBeVisible({ timeout: 20000 });
  const list = page.getByRole('dialog');
  const odeslat = tlacitko(list, 'Vydat');
  const snapshot = data => page.evaluate(s => window.snapshot(s), data);
  return { page, list, odeslat, api, otevrit, snapshot };
}

test('Hledání na oddělení počítá jen povolené medvídky, bez diakritiky a bez uložení', async t => {
  const { page, list, api, snapshot, otevrit } = await oddeleni(t);
  const pole = page.getByRole('searchbox', { name: /Hledat medvídka/ });
  const dalsi = [
    { ...zvire, id: 'b3', nazev: 'Jiřík', umisteni: 'Lůžko 3', CHILD_NAME: 'Štěpán', CHILD_AGE: '7', PROCEDURE: 'ekg' },
    { ...zvire, id: 'b4', nazev: 'Řehoř', umisteni: 'Lůžko 4' },
    { ...zvire, id: 'b5', nazev: 'Šárka', umisteni: 'Lůžko 5' },
    { ...zvire, id: 'b6', nazev: 'Cizí', oddeleni: 'Jinde', CHILD_NAME: 'Tajné' },
  ];
  const stav = { ...zive, zarizeni: [...zive.zarizeni, ...dalsi], spojeni: {
    ...zive.spojeni, b3: { pripojeno: true, stav: 'klid' },
    b4: { pripojeno: true, v_rozhovoru: true }, b5: { pripojeno: false },
  } };
  await snapshot(stav);
  await expect(page.getByRole('banner')).toContainText('5 medvídků');
  await expect(page.locator('body')).not.toContainText(/Cizí|Tajné/);
  await pole.tap();
  await page.keyboard.type('  STEPAN  jirik ');
  await expect(page.getByText('Nalezeno 1 z 5')).toBeVisible();
  await expect(page.getByRole('link', { name: /Štěpán/ })).toBeVisible();
  await expect(otevrit).toHaveCount(0);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage])), /stepan|jirik/i);
  await pole.press('Escape');
  await expect(pole).toHaveValue('');
  await pole.fill('luzko');
  await expect(page.getByText('Nalezeno 3 z 5')).toBeVisible();
  await expect(page.getByRole('link', { name: /Řehoř.*Probíhá rozhovor/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Šárka.*Odpojený/ })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 780 });
  await obrazovka(page, 'hledani', false);
  await page.setViewportSize({ width: 320, height: 680 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
  await page.getByText('Nalezeno 3 z 5').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await obrazovka(page, 'hledani-velke', false);
  assert.deepEqual(await page.locator('.medvidek, .medvidek-text, .stitek').evaluateAll(prvky =>
    prvky.filter(e => e.scrollWidth > e.clientWidth).map(e => e.innerText)), []);
  await tlacitko(page, 'Vymazat hledání').tap();
  await expect(pole).toBeFocused();
  await expect(pole).toHaveValue('');
  await pole.fill('bela');
  await pole.press('Enter');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await obrazovka(page, 'hledani-vydat', false);
  await tlacitko(page, 'Vydat dítěti: Běla').tap();
  await expect(list).toContainText('Klára');
  await expect(list).not.toContainText(/Tobiáš|Bruno/);
  assert.equal(api.vydani.length, 0);
});

test('Hledání nebrání přivolání a skončí při změně oddělení, účtu i při zámku', async t => {
  const { page, list, api, snapshot } = await oddeleni(t);
  const pole = page.getByRole('searchbox');
  await pole.fill('Neshoda');
  await expect(page.getByText('Nalezeno 0 z 2')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Žádný medvídek/ })).toBeVisible();
  const upozorneni = [zkusebniVolani('a')];
  await snapshot({ ...zive, upozorneni });
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await snapshot(zive);
  await tlacitko(page, 'Zobrazit všechny').press('Enter');
  await expect(pole).toHaveValue('');
  await pole.fill('Bruno');
  await page.getByRole('button', { name: /Všechna oddělení/ }).tap();
  await obrazovka(page, 'volba-oddeleni', false);
  await tlacitko(list, 'Ambulance').tap();
  await expect(pole).toHaveValue('');
  await expect(page.getByRole('link', { name: /Bruno/ })).toHaveCount(0);
  await pole.fill('bela');
  api.uzivatel = 'druha';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(pole).toHaveValue('');
  await pole.fill('Soukromé');
  api.zamceno = true;
  await snapshot({ ...zive, zamceno: true, zarizeni: [] });
  await expect(page.getByRole('dialog', { name: /zamčená/ })).toBeVisible();
  await expect(page.locator('input[type="search"]')).toHaveCount(0);
  await page.evaluate(s => window.poPripojeni(s), zive);
  for (const cislo of '9356') await tlacitko(list, cislo).tap();
  await expect(pole).toHaveValue('');
});

test('Rozhovor i výpadek vyřadí medvídka z nabídky, detailu i právě otevřeného vydání', async t => {
  const { page, list, api, snapshot, otevrit } = await oddeleni(t);
  const bruno = tlacitko(page, 'Vydat dítěti: Bruno');
  const zmena = b1 => snapshot({ ...zive, spojeni: { ...zive.spojeni, b1 } });
  await otevrit.tap();
  await expect(list).toContainText('Bruno');
  await zmena({ pripojeno: true, stav: 'klid', v_rozhovoru: true });
  await expect(list).toHaveCount(0);
  for (const stav of ['poslouchá', 'mluví', 'přemýšlí', 'wifi', 'start', 'chyba', null]) {
    await zmena({ pripojeno: true, stav });
    await expect(bruno).toHaveCount(0);
  }
  await zmena({ pripojeno: true, stav: 'mluví' });
  await otevrit.tap();
  await expect(list).toContainText('Běla');
  await expect(list).not.toContainText('Bruno');
  await tlacitko(list, 'Zrušit').tap();
  await page.getByRole('link', { name: /Bruno.*Probíhá rozhovor/ }).tap();
  const vydat = tlacitko(page, 'Vydat dítěti');
  await expect(page.getByText('Probíhá rozhovor')).toBeVisible();
  await expect(vydat).toHaveCount(0);
  await snapshot(zive);
  await vydat.tap();
  await zmena({ pripojeno: false });
  await expect(list).toHaveCount(0);
  await expect(vydat).toHaveCount(0);
  await expect(page.getByText('Medvídek je volný')).toHaveCount(0);
  await snapshot(zive);
  await expect(vydat).toBeEnabled();
  await page.evaluate(() => window.vypadek());
  await expect(vydat).toHaveCount(0);
  await expect(page.getByText('Čekám na spojení s Centrem')).toBeVisible();
  await tlacitko(page, 'Zpět na oddělení').tap();
  await page.evaluate(() => window.otevritSpojeni());
  await expect(page.getByText('Připojuji')).toBeVisible();
  await expect(page.getByRole('button', { name: /Vydat/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Volní/ })).toHaveCount(0);
  await snapshot(zive);
  await expect(bruno).toBeEnabled();
  await expect(page.getByText('Živě')).toBeVisible();
  await snapshot({ ...zive, navstevy: vydano.navstevy });
  await expect(bruno).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Dítě bez jména.*Bruno/ })).toBeVisible();
  assert.equal(api.vydani.length, 0);
});

test('Výběr podle oddělení, změna medvídka, správné údaje i plán v detailu', async t => {
  const { page, list, api, otevrit, odeslat, snapshot } = await oddeleni(t);
  await obrazovka(page, 'oddeleni');
  await otevrit.click();
  const tobias = list.getByRole('button', { name: /Tobiáš/ });
  await expect(tobias).toBeVisible();
  await expect(list).not.toContainText(/Klára|Neaktivní/);
  await obrazovka(page, 'navstevy');
  await list.getByRole('searchbox').fill('tobias');
  await page.keyboard.press('Enter');
  assert.equal(api.vydani.length, 0);
  await tobias.click();
  await expect(list).toContainText(navsteva.plan.text);
  await expect(list.getByRole('button', { name: /Běla/ })).toHaveCount(0);
  await expect(list.getByLabel('Křestní jméno')).toHaveCount(0);
  await expect(list.getByLabel('Věk', { exact: true })).toHaveCount(0);
  await expect(list.getByRole('group', { name: 'Vyšetření' })).toHaveCount(0);
  await tlacitko(list, 'Změnit dítě').press('Enter');
  await expect(list.getByText('Čekající návštěvy')).toBeFocused();
  await list.getByRole('button', { name: /Běla/ }).click();
  await expect(list).not.toContainText(/Tobiáš|držet/);
  await expect(list).toContainText('Klára');
  await expect(list.getByLabel('Křestní jméno')).toHaveValue('');
  await list.getByRole('button', { name: /Bruno/ }).click();
  await tobias.click();
  await list.locator('summary').click();
  await expect(list).toContainText('Nanečisto');
  await obrazovka(page, 'vybrano');
  await odeslat.click();
  await expect(list).toHaveCount(0);
  const vydani = page.getByText(/Medvídek potvrdil vydání\./);
  const nedostupni = page.getByRole('region', { name: /Nedostupní/ });
  await expect(nedostupni).toContainText('Bruno');
  await expect(nedostupni).toContainText('Čekáme na aktuální přehled');
  await expect(page.getByText(/Pokud se přehled nezmění, obnovte stránku/)).toBeVisible();
  await expect(vydani).toHaveCount(0);
  await expect(tlacitko(page, 'Vydat dítěti: Bruno')).toHaveCount(0);
  assert.deepEqual(api.vydani, [{
    cesta: '/api/zarizeni/b1/vydat', jmeno: 'Tobiáš', vek: '6', vysetreni: 'ekg', jazyk: 'sk',
    cil: cilVydani(zvire),
    umisteni: 'Pokoj 1', zacit: true, pas: false, fhir_patient: navsteva.fhir_patient, navsteva: navsteva.id,
  }]);
  await snapshot({ ...vydano, navstevy: {} });
  await expect(nedostupni).toContainText('Bruno');
  await expect(page.getByRole('link', { name: /Tobiáš/ })).toHaveCount(0);
  await expect(vydani).toHaveCount(0);
  await obrazovka(page, 'vydani-ceka-na-prehled', false);
  await snapshot(vydano);
  await expect(vydani).toBeVisible();
  await expect(nedostupni).toHaveCount(0);
  await page.getByRole('link', { name: /Tobiáš/ }).click();
  await expect(page.getByText(navsteva.plan.text)).toBeVisible();
  await page.locator('summary').click();
  await expect(page.getByText('Nanečisto')).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await obrazovka(page, 'priprava');
  await snapshot({ ...zive, zarizeni: [] });
  await expect(page.getByText('Medvídek tu není')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet/);
  await expect(tlacitko(page, 'Vydat dítěti')).toHaveCount(0);
});

test('Dvě děti se stejným číslem návštěvy se nesmí nabídnout k výběru', async t => {
  const { list, api, otevrit } = await oddeleni(t);
  api.cekajici = [navsteva, { ...navsteva, dite_jmeno: 'Dana' }];
  await otevrit.click();
  await expect(list.getByRole('alert')).toContainText('nepodařilo načíst');
  await expect(list).not.toContainText(/Tobiáš|Dana|nikdo nečeká/);
  api.cekajici = [navsteva];
  await tlacitko(list, 'Obnovit').click();
  await expect(list.getByRole('button', { name: /Tobiáš/ })).toBeVisible();
  assert.equal(api.vydani.length, 0);
});

test('Chyba načtení, ruční vydání a návrat po výpadku bez přepsání formuláře', async t => {
  const { page, list, api, odeslat, snapshot } = await oddeleni(t);
  api.chybaSeznamu = true;
  await tlacitko(page, 'Vydat dítěti: Bruno').click();
  await expect(list.getByRole('alert')).toContainText('nepodařilo načíst');
  await odeslat.click();
  const jmeno = list.getByLabel('Křestní jméno');
  await expect(jmeno).toBeFocused();
  await jmeno.fill('Ema');
  await list.getByLabel('Věk').fill('7');
  api.chybaSeznamu = false;
  await tlacitko(list, 'Obnovit').click();
  await expect(list).toContainText('Tobiáš');
  await page.evaluate(() => window.vypadek());
  await expect(odeslat).toBeDisabled();
  await snapshot(zive);
  await expect(jmeno).toHaveValue('Ema');
  api.chybaVydani = 503;
  await odeslat.click();
  await expect(list.getByRole('alert')).toContainText('Centrum nepotvrdilo vydání.');
  await expect(jmeno).toHaveValue('Ema');
  api.chybaVydani = 0;
  await odeslat.click();
  await expect(list).toHaveCount(0);
  assert.equal(api.vydani.length, 2);
  assert.equal(api.vydani[1].jmeno, 'Ema');
  assert.deepEqual(api.vydani[1].cil, cilVydani(zvire));
  assert(!('navsteva' in api.vydani[1] || 'fhir_patient' in api.vydani[1]));
});

test('Konflikt návštěvy, obsazení, výpadek a odebrání medvídka během výběru', async t => {
  const { page, list, api, odeslat, snapshot } = await oddeleni(t);
  await page.getByRole('button', { name: /Všechna oddělení/ }).click();
  await tlacitko(list, 'Odběry').click();
  await tlacitko(page, 'Vydat k návštěvě').click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  await expect(list).not.toContainText('Běla');
  api.cekajici = [];
  api.chybaVydani = 409;
  await odeslat.click();
  await expect(list.getByRole('alert')).toContainText('Počkejte, až bude v klidu.');
  await expect(list.getByRole('status')).toContainText('Změnit dítě');
  await expect(list.getByRole('heading', { name: 'Výběr návštěvy' })).toBeFocused();
  await expect(odeslat).toBeDisabled();
  await expect(list.getByLabel('Křestní jméno')).toHaveCount(0);
  await expect(list).not.toContainText('Tobiáš');
  await obrazovka(page, 'navsteva-konflikt');
  await page.keyboard.press('Tab');
  await expect(tlacitko(list, 'Změnit dítě')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list.getByLabel('Křestní jméno')).toHaveValue('');
  for (const zmena of [vydano, { ...zive, spojeni: {} }, { ...zive, zarizeni: [] }]) {
    await snapshot(zmena);
    await expect(list).toHaveCount(0);
    await snapshot(zive);
    await tlacitko(page, 'Vydat k návštěvě').click();
    await expect(list).toBeVisible();
  }
  assert.equal(api.vydani.length, 1);
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
});

test('Po návratu spojení se stejným číslem návštěvy nelze změnit pacienta', async t => {
  const { page, list, api, odeslat, otevrit, snapshot } = await oddeleni(t);
  await otevrit.click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  await page.evaluate(() => window.vypadek());
  await expect(odeslat).toBeDisabled();
  api.cekajici = [{ ...navsteva, fhir_patient: 'jina-vazba' }];
  await snapshot(zive);
  await expect(list.getByRole('status')).toContainText('Změnit dítě');
  await expect(list).not.toContainText(/Tobiáš|držet/);
  await expect(odeslat).toBeDisabled();
  await tlacitko(list, 'Změnit dítě').click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  await odeslat.click();
  await expect(list).toHaveCount(0);
  assert.equal(api.vydani.length, 1);
  assert.equal(api.vydani[0].fhir_patient, 'jina-vazba');
});

// Odložíme jen tělo odpovědi. I při pozdním dočtení po abortu musí zůstat nový výběr.
async function pozastavitSeznam(page) {
  await page.evaluate(() => {
    const puvodni = window.fetch;
    window.fetch = (url, init) => {
      if (!String(url).endsWith('/api/navstevy?stav=ceka')) return puvodni(url, init);
      window.fetch = puvodni;
      window.seznamSignal = init.signal;
      const odpoved = new Response();
      odpoved.json = () => new Promise(resolve => { window.seznamDokoncit = resolve; });
      return Promise.resolve(odpoved);
    };
  });
}

test('Po vypršení lhůty na návštěvy nabídne obnovu a nepřepíše předchozí výběr', async t => {
  const { page, list, api, otevrit, odeslat, snapshot } = await oddeleni(t);
  await otevrit.click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  await page.clock.install();
  await page.evaluate(() => window.vypadek());
  await expect(odeslat).toBeDisabled();
  await pozastavitSeznam(page);
  await snapshot(zive);
  await page.waitForFunction(() => !!window.seznamDokoncit);
  await page.clock.fastForward(16_000);
  await expect(list.getByRole('status')).toContainText('Návštěvu se nepodařilo ověřit');
  assert.equal(await page.evaluate(() => window.seznamSignal.aborted), true);
  await expect(odeslat).toBeDisabled();
  await obrazovka(page, 'navstevy-obnovit', false);
  api.cekajici = [{ ...navsteva, dite_jmeno: 'Ema' }];
  await tlacitko(list, 'Obnovit').click();
  await expect(list.getByRole('heading', { name: 'Výběr návštěvy' })).toBeVisible();
  await page.evaluate(n => window.seznamDokoncit([n]), navsteva);
  await expect(list).not.toContainText(/Tobiáš|Ema|držet/);
  await expect(odeslat).toBeDisabled();
  assert.equal(api.vydani.length, 0);
  await tlacitko(list, 'Změnit dítě').click();
  await expect(list.getByRole('button', { name: /Ema/ })).toBeVisible();
});

test('Pozdní seznam z předchozí role se neobjeví v novém výběru', async t => {
  const { page, list, api, otevrit } = await oddeleni(t);
  await otevrit.click();
  await expect(list).toContainText('Tobiáš');
  await pozastavitSeznam(page);
  await tlacitko(list, 'Obnovit').click();
  await page.waitForFunction(() => !!window.seznamDokoncit);
  await expect(list).toContainText('Načítám návštěvy');
  api.role = 'spravce';
  api.cekajici = [];
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(list).toHaveCount(0);
  await otevrit.click();
  await expect(list).toContainText('Na oddělení nikdo nečeká.');
  assert.equal(await page.evaluate(() => window.seznamSignal.aborted), true);
  await page.evaluate(n => window.seznamDokoncit([n]), navsteva);
  await expect(list).not.toContainText('Tobiáš');
  await expect(list).toContainText('Na oddělení nikdo nečeká.');
});

test('Návštěva vydaná na jiném telefonu se po vrácení medvídka znovu nenabídne', async t => {
  const { list, odeslat, otevrit, snapshot } = await oddeleni(t);
  await otevrit.click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  await snapshot({
    ...zive, zarizeni: [zvire, { ...vydano.zarizeni[0], id: 'b3' }],
    navstevy: { b3: { ...vydano.navstevy.b1, zarizeni: 'b3' } },
  });
  await expect(odeslat).toBeDisabled();
  await expect(list).not.toContainText(/Tobiáš|držet/);
  await snapshot(zive);
  await expect(odeslat).toBeDisabled();
  await tlacitko(list, 'Změnit dítě').click();
  await expect(list).toContainText('Na oddělení nikdo nečeká.');
});

test('Přivolání má přednost, zámek odstraňuje údaje z otevřeného listu', async t => {
  const { page, list, api, otevrit, snapshot } = await oddeleni(t);
  await otevrit.click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  const upozorneni = [zkusebniVolani('p')];
  await snapshot({ ...zive, upozorneni });
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expect(list).toBeHidden();
  await snapshot(zive);
  await expect(list).toContainText(navsteva.plan.text);
  api.zamceno = true;
  await snapshot({ ...zive, zamceno: true, zarizeni: [] });
  await expect(page.getByRole('dialog', { name: /zamčená/ })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet/);
  await expect(page.locator('.vydani')).toHaveCount(0);
});

const dlouheHeslo = 'Heslo je příliš dlouhé. Limit je 72 bajtů. Písmeno „ř“ zabere dva.';
const presne72 = ' ' + 'ř'.repeat(35) + ' ';

async function opravitVstup(okno, pole, hodnota, zprava) {
  const chyba = okno.getByRole('alert').filter({ hasText: zprava });
  await expect(chyba).toHaveText(zprava);
  await expect(chyba).toBeInViewport();
  await expect(pole).toBeFocused();
  await expect(pole).toBeInViewport({ ratio: 1 });
  await expect(pole).toHaveAttribute('aria-invalid', 'true');
  await expect(pole).toHaveAttribute('type', 'password');
  assert.equal(await pole.evaluate((el, zadano) => el.value === zadano, hodnota), true);
  assert.equal((await okno.innerText()).includes(hodnota), false);
}

test('Nastavení PINu zachová celý vstup a odešle jen opravené hodnoty včetně počáteční nuly', async t => {
  const { page, list } = await oddeleni(t);
  const zapisy = [];
  await page.route('**/api/ucet/pin', route => {
    const data = route.request().postDataJSON();
    zapisy.push(data.pin === '0123' && data.heslo === presne72);
    return route.fulfill({ json: {
      prvniSpusteni: false, revize_pohledu: zive.revize_pohledu, zamceno: false,
      uzivatel: { ...sestra, id: 'demo', role: 'sestra', oddeleni: zive.nastaveni.oddeleni },
    } });
  });
  await page.getByRole('link', { name: 'Já' }).click();
  await page.getByRole('button', { name: /PIN pro odemknutí/ }).click();
  const pin = list.getByLabel('Nový PIN');
  const heslo = list.getByLabel('Vaše heslo');
  const ulozit = tlacitko(list, 'Uložit PIN');
  await heslo.fill(presne72);
  for (const pokus of ['01234', '0x123', ' 0123', '０１２３', '012']) {
    await pin.fill(pokus);
    await ulozit.click();
    await opravitVstup(list, pin, pokus, 'Zadejte čtyřmístný PIN.');
    assert.deepEqual(zapisy, []);
  }
  await pin.fill('0123');
  const dlouhe = 'x'.repeat(73);
  await heslo.fill(dlouhe);
  for (const akce of [ulozit, tlacitko(list, 'Zrušit PIN')]) {
    await akce.click();
    await opravitVstup(list, heslo, dlouhe, dlouheHeslo);
    assert.deepEqual(zapisy, []);
  }
  await obrazovka(page, 'oprava-vstupu-pin');
  await heslo.fill(presne72);
  await ulozit.click();
  await expect(list).toHaveCount(0);
  assert.deepEqual(zapisy, [true]);
});

test('Zamčené přivolání po zablokování PINu počká na platné heslo bez zobrazení dítěte', async t => {
  const { page, api, snapshot } = await oddeleni(t);
  api.zamceno = true;
  await page.route('**/api/ucet/odemknout', route => route.fulfill({
    status: 429, json: { chyba: 'PIN je vypnutý. Zadejte heslo.' },
  }), { times: 1 });
  const upozorneni = [{ ...zkusebniVolani('a'), citace: 'Soukromá věta' }];
  await snapshot({ ...zive, zamceno: true, upozorneni });
  const vyzva = page.getByRole('alertdialog');
  await expect(vyzva.getByText('Podrobnosti se zobrazí po odemknutí.')).toBeVisible();
  // Pojistka proti náhodnému klepnutí trvá 800 ms.
  await page.waitForTimeout(850);
  await tlacitko(vyzva, 'Jdu tam').click();
  for (const cislo of '9356') await tlacitko(vyzva, cislo).click();
  await expect(vyzva.getByRole('alert')).toContainText('Zadejte heslo');
  await tlacitko(vyzva, 'Použít heslo').click();
  const heslo = vyzva.getByLabel(/Heslo/);
  await expect(heslo).toBeFocused();
  const pokusy = [];
  page.on('request', req => {
    const cesta = new URL(req.url()).pathname;
    if (cesta === '/api/ucet/odemknout') pokusy.push(req.postDataJSON().heslo === presne72 ? 'odemknout' : 'jiný vstup');
    if (cesta === '/api/upozorneni/a/jdu') pokusy.push('jdu');
  });
  const dlouhe = 'ž'.repeat(37);
  await heslo.fill(dlouhe);
  await tlacitko(vyzva, 'Potvrdit a jít').click();
  await opravitVstup(vyzva, heslo, dlouhe, dlouheHeslo);
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet|Soukromá věta/);
  await obrazovka(page, 'oprava-vstupu-volani');
  assert.equal(api.zamceno, true);
  assert.deepEqual(pokusy, []);
  await page.evaluate(s => window.poPripojeni(s), zive);
  await heslo.fill(presne72);
  await heslo.press('Enter');
  await expect.poll(() => pokusy).toEqual(['odemknout', 'jdu']);
  await expect(vyzva).toHaveCount(0);
  assert.equal(api.zamceno, false);
});

test('Výběr z IRIS a přechod na jiné dítě zahodí původní vazbu', async t => {
  const { page, list, api, odeslat, otevrit } = await oddeleni(t);
  api.pacienti = [{
    id: 'test-333', jmeno: 'Tereza', vek: 7, vysetreni_dnes: 'ekg', jazyk: 'uk', oddeleni: 'Odběry',
    fhir_vyber: '029c0864-e6fd-4728-8ee1-9e83d03d2cab', narozeni: '2019-03-16',
  }];
  await page.setViewportSize({ width: 1440, height: 900 });
  await otevrit.click();
  await page.keyboard.press('Shift+Tab');
  await expect(odeslat).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(list.getByRole('button', { name: /Bruno/ })).toBeFocused();
  await tlacitko(list, 'Hledat v nemocničním systému').click();
  const volba = list.getByRole('button', { name: /Tereza.*16\. 3\. 2019/ });
  await expect(volba).toHaveCount(0);
  const jmeno = list.getByLabel('Křestní jméno', { exact: true });
  await jmeno.fill('Tereza');
  assert.equal(api.dotazyNaPacienty.some(d => d.hledat), false);
  await jmeno.press('Enter');
  await volba.click();
  assert.deepEqual(api.dotazyNaPacienty.filter(d => d.hledat), [{ hledat: 'Tereza', oddeleni: 'Odběry' }]);
  await expect(tlacitko(list, 'Ukrajinština')).toHaveAttribute('aria-pressed', 'true');
  await obrazovka(page, 'iris');
  await tlacitko(list, 'Změnit dítě').click();
  await expect(list.getByLabel('Křestní jméno')).toHaveValue('');
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  await odeslat.click();
  await expect(list).toHaveCount(0);
  assert.equal(api.vydani[0].navsteva, navsteva.id);
  assert.equal(api.vydani[0].fhir_patient, navsteva.fhir_patient);
  assert.equal(Object.hasOwn(api.vydani[0], 'fhir_vyber'), false);
  assert.doesNotMatch(JSON.stringify(api.vydani[0]), /test-333|Tereza|2019|narozeni/);
});

test('Přivolání a přepis na telefonu v New Yorku ukazují čas oddělení i přes půlnoc', async t => {
  for (const [cas, hodiny, snimek] of [
    ['2026-07-14T22:04:09Z', '00:04:09', 'cas-oddeleni-320'],
    ['2026-01-14T22:04:09+00:00', '23:04:09'],
  ]) {
    const { page, api, snapshot, otevrit } = await oddeleni(t, 'America/New_York');
    // Po obnovení má i hlídač nečinnosti stejný začátek jako čekání na sestru.
    await page.clock.setFixedTime(new Date(Date.parse(cas) + 5000));
    await page.reload();
    await expect(otevrit).toBeVisible();
    assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), 'America/New_York');
    const aktivni = {
      ...vydano.navstevy.b1, zacatek: new Date(Date.parse(cas) - 60_000).toISOString(),
      planovano: null, plan: null, priprava: [],
    };
    const stav = { ...vydano, navstevy: { b1: aktivni } };
    await snapshot({ ...stav, upozorneni: [{ ...zkusebniVolani('a'), cas }] });
    const vyzva = page.getByRole('alertdialog');
    await expect(vyzva).toContainText(aktivni.dite_jmeno);
    await expect(vyzva.getByText('od ' + hodiny.slice(0, 5), { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(vyzva.getByText('čeká 5 s', { exact: true })).toBeVisible();
    if (snimek) await obrazovka(page, snimek + '-volani', false);

    await snapshot(stav);
    await expect(vyzva).toHaveCount(0);
    api.prepis = [
      { typ: 'replika', id: '1', zarizeni: 'b1', kdo: 'dite', text: 'Můžeš zavolat sestřičku?', cas, prijato: cas },
      { typ: 'replika', id: '2', zarizeni: 'b1', kdo: 'hugo', text: 'Jsem tu s tebou.', cas: 'neplatný čas', prijato: cas },
    ];
    await page.getByRole('link', { name: /Tobiáš/ }).click();
    const cteni = page.waitForRequest(req => new URL(req.url()).pathname === '/api/zarizeni/b1/rozhovory');
    await page.getByRole('link', { name: /Přepis rozhovoru/ }).click();
    assert.equal(new URL((await cteni).url()).searchParams.get('navsteva'), aktivni.id);
    const prepis = page.getByRole('list', { name: 'Přepis rozhovoru' });
    const udaj = prepis.getByRole('listitem').filter({ hasText: 'Můžeš zavolat sestřičku?' }).locator('time');
    await expect(udaj).toHaveText(hodiny);
    await expect(udaj).toHaveAttribute('datetime', cas);
    await expect(udaj).toBeInViewport({ ratio: 1 });
    await expect(prepis.getByRole('listitem').filter({ hasText: 'Jsem tu s tebou.' }).locator('header')).toHaveText('Hugo');
    assert.ok(await prepis.locator('header, time').evaluateAll(prvky => prvky.every(p => p.scrollWidth <= p.clientWidth + 1)));
    if (snimek) await obrazovka(page, snimek);
  }
});

test('Detail používá poslední větu ze snapshotu. Předání ani odebrání neotevře další přepis', async t => {
  const { page, api, snapshot } = await oddeleni(t);
  api.prepis = [{ typ: 'replika', kdo: 'dite', text: 'Zkušební přepis', cas: new Date().toISOString() }];
  await snapshot({ ...vydano, navstevy: { b1: {
    ...vydano.navstevy.b1, faze_aktualni: 'priprava', posledni_hugo: { text: 'Zkušební věta' },
  } } });
  await page.getByRole('link', { name: /Tobiáš/ }).click();
  await expect(page.getByText(/Zkušební věta/)).toBeVisible();
  assert.equal(api.cteni, 0);
  await page.getByRole('link', { name: /Přepis rozhovoru/ }).click();
  await expect(page.getByText('Zkušební přepis')).toBeVisible();
  await obrazovka(page, 'prepis');
  await snapshot({ ...vydano, navstevy: { b1: { ...vydano.navstevy.b1, id: 'dalsi' } } });
  await expect(page.getByText('Přepis už není dostupný.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Zkušební přepis');
  await snapshot({ ...zive, zarizeni: [] });
  await expect(page.getByText('Přepis už není dostupný.')).toBeVisible();
  assert.equal(api.cteni, 1);
});

const vratit = 'Vrátit medvídka';
const potvrdit = 'Vrátit a smazat údaje';

function spojeniBruna(stav, zmena) {
  return { ...stav, spojeni: { ...stav.spojeni, b1: { ...stav.spojeni.b1, ...zmena } } };
}

async function detail(t, stav = vydano) {
  const ovladani = await oddeleni(t);
  await ovladani.snapshot(stav);
  await ovladani.page.getByRole('link', { name: /Tobiáš/ }).click();
  await expect(tlacitko(ovladani.page, vratit)).toBeVisible();
  return ovladani;
}

test('Vydání na oddělení čeká na potvrzení i po změně snímku, hlášení nepatří další návštěvě', async t => {
  const { page, list, otevrit, odeslat, snapshot } = await oddeleni(t);
  await otevrit.click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vydat', () => odeslat.click());
  await expect(odeslat).toBeDisabled();
  await snapshot({ ...vydano, navstevy: {} });
  await expect(list).toHaveCount(0);
  await expect(page.getByText(/Čekáme na potvrzení vydání/)).toBeVisible();
  await expect(page.getByText(/Medvídek potvrdil vydání/)).toHaveCount(0);
  await expect(page.getByRole('region', { name: /Nedostupní/ })).toContainText('Bruno');
  await snapshot(spojeniBruna(vydano, { nepotvrzeno: 'vydat' }));
  await expect(list).toHaveCount(0);
  await expect(page.getByText(/Čekáme na potvrzení vydání/)).toBeVisible();
  await odpoved({ json: odlozeno });
  const zprava = page.getByRole('status').filter({ hasText: 'Centrum vydání uložilo' });
  await expect(zprava).toContainText('Než medvídka předáte dítěti, počkejte na jeho potvrzení.');
  await expect(zprava).not.toContainText(/Tobiáš|odpojen/i);
  await expect(zprava).toBeInViewport({ ratio: 1 });
  await obrazovka(page, 'vydani-ceka', false);
  await snapshot({ ...vydano, navstevy: { b1: { ...vydano.navstevy.b1, id: 'dalsi' } } });
  await expect(zprava).toHaveCount(0);
  await snapshot(vydano);
  await expect(zprava).toHaveCount(0);
});

test('Znovu otevřený list neodešle druhé vydání a nezahodí původní odpověď', async t => {
  const { page, list, odeslat, snapshot, api } = await oddeleni(t);
  const vybrat = async () => {
    await tlacitko(page, 'Vydat dítěti: Bruno').click();
    await list.getByRole('button', { name: /Tobiáš/ }).click();
  };
  await vybrat();
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vydat', () => odeslat.click());
  await snapshot(spojeniBruna(zive, { v_rozhovoru: true }));
  await expect(list).toHaveCount(0);
  await snapshot(zive);
  await vybrat();
  await odeslat.click();
  await expect(list.getByRole('alert')).toContainText('Příkaz už byl odeslán');
  await snapshot(vydano);
  await expect(list).toHaveCount(0);
  await odpoved({ json: predano });
  await expect(page.getByText(/Medvídek potvrdil vydání/)).toBeVisible();
  assert.equal(api.vydani.length, 0); // jediný požadavek zachytila pozastavená trasa
});

test('Jiná návštěva se stejnými údaji nepřevezme oznámení z rozpracovaného vydání', async t => {
  const { page, list, odeslat, snapshot } = await oddeleni(t);
  await tlacitko(page, 'Vydat dítěti: Bruno').click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vydat', () => odeslat.click());
  await snapshot({ ...vydano, navstevy: {} });
  await expect(page.getByText(/Čekáme na potvrzení vydání/)).toBeVisible();
  await snapshot({ ...vydano, navstevy: { b1: { ...vydano.navstevy.b1, id: 'dalsi' } } });
  await expect(page.getByText(/Čekáme na potvrzení vydání/)).toHaveCount(0);
  await odpoved({ json: predano });
  await snapshot(vydano);
  await expect(page.getByText(/Medvídek potvrdil vydání/)).toHaveCount(0);
});

test('Změna jména, pokoje, oddělení nebo párování zruší výběr i po návratu původních údajů', async t => {
  const { page, list, api, snapshot } = await oddeleni(t);
  const otevrit = tlacitko(page, 'Vydat dítěti: Bruno');
  for (const zmena of [{ nazev: 'Bruník' }, { umisteni: 'Pokoj 7' }, { oddeleni: 'Ambulance' }, { mac: '02:00:00:00:00:04' }]) {
    await otevrit.click();
    await expect(list.getByRole('group', { name: 'Medvídek' })).toHaveCount(0);
    await expect(list.locator('.list-hlava')).toContainText('ID b1');
    await expect(list.locator('.list-hlava')).toContainText('Současná místnost · Pokoj 1');
    await expect(list.getByLabel('Křestní jméno')).toHaveValue('');
    await list.getByRole('button', { name: /Tobiáš/ }).click();
    await expect(list).toContainText(navsteva.plan.text);
    // Ani přesun na totéž místo, které má sestra rozepsané, není potvrzením výběru.
    await list.getByLabel('Místnost po vydání').fill('Pokoj 7');
    await snapshot({ ...zive, zarizeni: [zive.zarizeni[0], { ...zvire, ...zmena }] });
    await expect(list).toHaveCount(0);
    await snapshot(zive);
    await expect(otevrit).toBeEnabled();
    await expect(list).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/Tobiáš|držet/);
    assert.deepEqual(api.vydani, []);
  }
});

test('Vydání na úzkém telefonu odliší dva stejnojmenné medvídky a pošle původní i cílovou místnost', async t => {
  const { page, list, api, otevrit, odeslat, snapshot } = await oddeleni(t);
  const nazev = 'Bruno z dětské ambulance v přízemí';
  const prvni = { ...zvire, nazev, umisteni: '' };
  const druhy = { ...prvni, mac: zive.zarizeni[0].mac, id: 'hugo-detska-ambulance-prizemi-02', umisteni: 'Pokoj 103, lůžko u okna naproti sesterně' };
  const stav = { ...zive, zarizeni: [prvni, druhy], spojeni: { b1: zive.spojeni.b1, [druhy.id]: zive.spojeni.b2 } };
  await snapshot(stav);
  await otevrit.tap();
  const medvidci = list.getByRole('group', { name: 'Medvídek' });
  await expect(medvidci.getByRole('button', { name: /Bruno/ })).toHaveCount(2);
  await expect(medvidci.getByRole('button', { name: /ID b1/ })).toContainText('Místnost neuvedena');
  const volba = medvidci.getByRole('button', { name: new RegExp(druhy.id) });
  await expect(volba).toContainText(druhy.umisteni);
  await volba.tap();
  await expect(volba).toHaveAttribute('aria-pressed', 'true');
  await list.getByRole('button', { name: /Tobiáš/ }).tap();
  const mistnost = list.getByLabel('Místnost po vydání');
  await expect(mistnost).toHaveValue(druhy.umisteni);
  await mistnost.fill('Pokoj 7');
  await snapshot({ ...stav, zarizeni: [{ ...prvni, nazev: 'Běla' }, { ...druhy, DEFAULT_VOLUME: 55 }] });
  await expect(list).toHaveAccessibleName(`Vydat medvídka „${nazev}“`);
  const hlavicka = list.locator('.list-hlava');
  for (const text of ['ID ' + druhy.id, 'Odběry', 'Současná místnost · ' + druhy.umisteni]) {
    await expect(hlavicka).toContainText(text);
  }
  await expect(odeslat).toHaveAccessibleDescription(/ID hugo-detska-ambulance-prizemi-02.*Pokoj 103.*Místnost po vydání · Pokoj 7/);
  await expect(list).not.toContainText(druhy.mac);
  await expect(mistnost).toHaveValue('Pokoj 7');
  await list.locator('.pole').filter({ hasText: 'Místnost po vydání' }).scrollIntoViewIfNeeded();
  await expect(hlavicka).toBeInViewport({ ratio: 1 });
  await expect(list.getByText('Místnost po vydání', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(mistnost).toBeInViewport({ ratio: 1 });
  await expect(odeslat).toBeInViewport({ ratio: 1 });
  assert.ok(await list.locator('h2, p, label, button').evaluateAll(prvky => prvky.every(p => p.scrollWidth <= p.clientWidth + 1)));
  await obrazovka(page, 'vydani-kontrola-320', false);
  await odeslat.tap();
  await expect(list).toHaveCount(0);
  assert.equal(api.vydani.length, 1);
  assert.equal(api.vydani[0].cesta, '/api/zarizeni/' + druhy.id + '/vydat');
  assert.deepEqual(api.vydani[0].cil, cilVydani(druhy));
  assert.equal(api.vydani[0].umisteni, 'Pokoj 7');
  assert.equal(api.vydani[0].navsteva, navsteva.id);
  await snapshot({
    ...stav,
    zarizeni: [prvni, { ...vydano.zarizeni[0], ...cilVydani(druhy), id: druhy.id, umisteni: 'Pokoj 7' }],
    navstevy: { [druhy.id]: { ...vydano.navstevy.b1, zarizeni: druhy.id, nazev_zarizeni: nazev, umisteni: 'Pokoj 7' } },
  });
  await expect(page.getByText('Medvídek potvrdil vydání.')).toBeVisible();
});

test('Bez platné odpovědi po vydání se pokyn neopakuje ani nepřenese na jiné párování', async t => {
  const { page, list, odeslat, snapshot, api } = await oddeleni(t);
  await tlacitko(page, 'Vydat dítěti: Bruno').click();
  await list.getByRole('button', { name: /Tobiáš/ }).click();
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vydat', () => odeslat.click());
  await snapshot(vydano);
  await expect(list).toHaveCount(0);
  await odpoved({ status: 204 });
  const zprava = page.getByText(/Centrum nepotvrdilo vydání/);
  await expect(zprava).toBeVisible();
  await expect(page.getByText(/Medvídek potvrdil vydání/)).toHaveCount(0);
  await snapshot({ ...vydano, zarizeni: [{ ...vydano.zarizeni[0], mac: '02:00:00:00:00:03' }] });
  await expect(zprava).toHaveCount(0);
  assert.equal(api.vydani.length, 0); // jediný požadavek zachytila pozastavená trasa
});

test('Vrácení na úzkém telefonu rozliší dva medvídky stejného jména a jako první nabídne bezpečnou volbu', async t => {
  const umisteni = 'Pokoj 103, lůžko u okna naproti sesterně';
  const nazev = 'Bruno z dětské ambulance v přízemí';
  const dite = 'Tobiáš Maxmilián Testovací';
  const { page, list, api } = await detail(t, {
    ...vydano,
    zarizeni: [{ ...vydano.zarizeni[0], CHILD_NAME: dite, nazev, umisteni }, { ...zive.zarizeni[0], nazev }],
    navstevy: { b1: { ...vydano.navstevy.b1, dite_jmeno: dite, umisteni, nazev_zarizeni: nazev } },
    revize_vraceni: { b1: revize(umisteni), b2: revize('Druhý Bruno') },
  });
  const otevrit = tlacitko(page, vratit);
  await expect(otevrit).toHaveCount(1);
  await otevrit.click();
  await expect(list).toHaveAccessibleName(`Vrátit medvídka „${nazev}“?`);
  for (const text of [dite, 'Odběry', umisteni, 'b1', 'nejde vzít zpět', 'rodiče k ní ztratí přístup',
    'dobu uchování', 'přepisy rozhovorů a souhrn dne', 'smazání paměti', 'medvídek potvrdí smazání', 'očistěte']) {
    await expect(list).toContainText(text);
  }
  await expect(list).not.toContainText(/Ambulance|Pokoj 2|b2/);
  const nechat = tlacitko(list, 'Nechat u dítěte');
  const smazat = tlacitko(list, potvrdit);
  await expect(nechat).toBeFocused();
  await expect(nechat).toBeInViewport({ ratio: 1 });
  await expect(smazat).toBeInViewport({ ratio: 1 });
  assert.ok(await list.locator('h2, dl, dd, p, button').evaluateAll(prvky => prvky.every(p => p.scrollWidth <= p.clientWidth + 1)));
  await obrazovka(page, 'vraceni-kontrola-320', false);
  await page.keyboard.press('Tab');
  await expect(smazat).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(nechat).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(0);
  await expect(otevrit).toBeFocused();
  assert.deepEqual(api.vraceni, []);
});

test('Přesun nebo nová revize stejné návštěvy zruší kontrolu a neobnoví ji ani návrat původních údajů', async t => {
  const { page, list, snapshot, api } = await detail(t);
  const otevrit = tlacitko(page, vratit);
  const zprava = page.getByLabel('Text zprávy');
  await zprava.fill('Vzkaz pro tutéž návštěvu');
  const nova = revize('Nový snímek téže návštěvy');
  for (const zmena of [
    { zarizeni: [{ ...vydano.zarizeni[0], umisteni: 'Pokoj 7' }] },
    { zarizeni: [{ ...vydano.zarizeni[0], nazev: 'Bruník' }] },
    { revize_vraceni: { b1: nova } },
  ]) {
    await otevrit.click();
    await expect(list).toContainText('Pokoj 1');
    await snapshot({ ...vydano, ...zmena });
    await expect(list).toHaveCount(0);
    await snapshot(vydano);
    await expect(page.getByText(potvrdit, { exact: true })).toHaveCount(0);
    await expect(zprava).toHaveValue('Vzkaz pro tutéž návštěvu');
  }
  await otevrit.click();
  for (const chybi of [undefined, { b2: nova }, { b1: 'x'.repeat(64) }, { b1: nova.slice(1) }]) {
    await snapshot({ ...vydano, revize_vraceni: chybi });
    await expect(list).toHaveCount(0);
    await expect(otevrit).toBeDisabled();
    await expect(page.getByText(/Chybí údaje pro vrácení/)).toBeVisible();
  }
  assert.deepEqual(api.vraceni, []);
  await snapshot({ ...vydano, revize_vraceni: { b1: nova } });
  await otevrit.click();
  await tlacitko(list, potvrdit).click();
  await expect(list).toHaveCount(0);
  assert.deepEqual(api.vraceni, [{ cesta: '/api/zarizeni/b1/vratit', telo: { navsteva: navsteva.id, revize_vraceni: nova } }]);
});

test('Vrácení vyžaduje živý přehled, ne klid medvídka. Aktualizaci ani odpárování nenahradí', async t => {
  const { page, list, snapshot, api } = await detail(t);
  await tlacitko(page, vratit).click();
  const smazat = tlacitko(list, potvrdit);
  await page.evaluate(() => window.vypadek());
  await expect(smazat).toBeDisabled();
  await page.evaluate(() => window.otevritSpojeni());
  await expect(smazat).toBeDisabled();
  for (const zmena of [{ stav: 'mluví', v_rozhovoru: true }, { pripojeno: false }, { nepotvrzeno: 'vydat' }]) {
    await snapshot(spojeniBruna(vydano, zmena));
    await expect(smazat).toBeEnabled();
  }
  for (const nepotvrzeno of ['ota', 'odparovat']) {
    await snapshot(spojeniBruna(vydano, { nepotvrzeno }));
    await expect(smazat).toBeDisabled();
  }
  await snapshot(vydano);
  await expect(smazat).toBeEnabled();
  assert.deepEqual(api.vraceni, []);
});

test('Dvojí stisk odešle jedinou kontrolu. Ani změna pokoje neumožní další pokus před odpovědí', async t => {
  const { page, list, snapshot, api } = await detail(t);
  const otevrit = tlacitko(page, vratit);
  const odeslane = [];
  page.on('request', r => { if (r.url().endsWith('/vratit')) odeslane.push(r.postDataJSON()); });
  await otevrit.click();
  const smazat = tlacitko(list, potvrdit);
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => smazat.evaluate(b => { b.click(); b.click(); }));
  await expect(smazat).toBeDisabled();
  await snapshot({ ...vydano, zarizeni: [{ ...vydano.zarizeni[0], umisteni: 'Pokoj 7' }], revize_vraceni: { b1: revize('Pokoj 7') } });
  await expect(list).toHaveCount(0);
  await expect(otevrit).toBeDisabled();
  await odpoved({ status: 409, json: { chyba: 'Stará odpověď' } });
  await expect(otevrit).toBeEnabled();
  await expect(page.locator('body')).not.toContainText('Stará odpověď');
  assert.deepEqual(odeslane, [{ navsteva: navsteva.id, revize_vraceni: revizeBruna }]);
  assert.deepEqual(api.vraceni, []);
});

test('Ztracená odpověď bez změny přehledu nedovolí opakovat původní pokyn', async t => {
  const { page, list, api } = await detail(t);
  await tlacitko(page, vratit).click();
  const smazat = tlacitko(list, potvrdit);
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => smazat.click());
  await odpoved({ status: 503, json: {} });
  await expect(list.getByRole('alert')).toContainText('Smazání údajů není potvrzené.');
  await expect(smazat).toBeDisabled();
  await tlacitko(list, 'Zavřít').click();
  await expect(page.getByRole('status').filter({ hasText: 'Centrum nepotvrdilo vrácení.' })).toBeVisible();
  assert.deepEqual(api.vraceni, []);
});

test('Vrácení může přijít v přehledu před odpovědí. Čekání není potvrzené smazání', async t => {
  const { page, list, snapshot } = await detail(t, spojeniBruna(vydano, { nepotvrzeno: 'vydat' }));
  await tlacitko(page, vratit).click();
  await expect(list).toContainText('Čeká na potvrzení vydání');
  await expect(list).not.toContainText('není připojený');
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => tlacitko(list, potvrdit).click());
  await snapshot(spojeniBruna({ ...zive, navstevy: vydano.navstevy }, { nepotvrzeno: 'vratit' }));
  await expect(list).toHaveCount(0);
  await expect(page.getByText(/Čekáme na potvrzení smazání/)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet|Nyní ho očistěte/);
  await snapshot(spojeniBruna(zive, { nepotvrzeno: 'vratit' }));
  await expect(list).toHaveCount(0);
  await expect(page.getByText(/Čekáme na potvrzení smazání/)).toBeVisible();
  await odpoved({ json: odlozeno });
  const zprava = page.getByRole('status').filter({ hasText: 'Centrum vrácení uložilo' });
  await expect(zprava).toContainText('Medvídek zatím nepotvrdil smazání údajů. Nepředávejte ho dalšímu dítěti.');
  await expect(zprava).toBeInViewport({ ratio: 1 });
  await expect(tlacitko(page, 'Vydat dítěti')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Tobiáš|potvrdil smazání údajů\. Nyní|Odpojený/);
  await obrazovka(page, 'vraceni-ceka', false);
  await snapshot(zive);
  await expect(zprava).toHaveCount(0);
  await expect(tlacitko(page, 'Vydat dítěti')).toBeEnabled();
  await snapshot(vydano);
  await expect(zprava).toHaveCount(0);
});

test('Potvrzení smazání počká i na uzavření původní návštěvy v přehledu', async t => {
  const { page, list, snapshot } = await detail(t);
  await tlacitko(page, vratit).click();
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => tlacitko(list, potvrdit).click());
  await snapshot({ ...zive, navstevy: vydano.navstevy });
  await expect(list).toHaveCount(0);
  await odpoved({ json: predano });
  await expect(page.getByText(/Čekáme na aktualizaci přehledu/)).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet|Nyní ho očistěte/);
  await expect(tlacitko(page, 'Vydat dítěti')).toHaveCount(0);
  await obrazovka(page, 'vraceni-ceka-na-prehled', false);
  await snapshot(zive);
  await expect(page.getByText(/Nyní ho očistěte/)).toBeVisible();
  await expect(page.getByText(/Čekáme na aktualizaci přehledu/)).toHaveCount(0);
  await snapshot(vydano);
  await expect(page.getByText(/Nyní ho očistěte/)).toHaveCount(0);
});

test('Potvrzené vrácení i ztracená odpověď zůstanou čitelné po zavření listu', async t => {
  const { page, list, snapshot, api } = await detail(t);
  for (const potvrzeny of [true, false]) {
    await snapshot(vydano);
    await tlacitko(page, vratit).click();
    const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => tlacitko(list, potvrdit).click());
    await snapshot(potvrzeny ? zive : spojeniBruna(zive, { nepotvrzeno: 'vratit' }));
    await expect(list).toHaveCount(0);
    await odpoved(potvrzeny ? { json: predano } : { status: 503, json: {} });
    const zprava = page.getByRole('status').filter({ hasText: potvrzeny ? 'Nyní ho očistěte.' : 'Centrum nepotvrdilo vrácení.' });
    await expect(zprava).toBeVisible();
    await expect(zprava).not.toContainText('Tobiáš');
    if (!potvrzeny) {
      await expect(zprava).toContainText('Smazání údajů není potvrzené.');
      await obrazovka(page, 'vraceni-nejiste', false);
    }
  }
  assert.equal(api.vraceni.length, 0);
});

async function pozastaveneVraceni(t) {
  const { page, snapshot, api } = await detail(t);
  await tlacitko(page, vratit).click();
  const list = page.getByRole('dialog', { name: 'Vrátit medvídka „Bruno“?', exact: true });
  const smazat = tlacitko(list, potvrdit);
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => smazat.click());
  await expect(smazat).toBeDisabled();
  async function bezPuvodnihoVraceni() {
    await expect(list).toHaveCount(0);
    // Ani skryté tlačítko nesmí zůstat v DOM. Samotný zámek má rovněž roli dialog.
    await expect(page.getByText(potvrdit, { exact: true })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/Medvídek potvrdil smazání|Nyní ho očistěte|Čekáme na aktualizaci přehledu/);
    assert.equal(api.vraceni.length, 0); // jediný požadavek zachytila pozastavená trasa
  }
  return { page, snapshot, api, odpoved, bezPuvodnihoVraceni };
}

test('Změna samotné MAC zavře probíhající vrácení a pozdní potvrzení se nevrátí ani s původním párováním', async t => {
  const { page, snapshot, odpoved, bezPuvodnihoVraceni } = await pozastaveneVraceni(t);
  await snapshot({ ...vydano, zarizeni: [{ ...vydano.zarizeni[0], mac: '02:00:00:00:00:04' }] });
  await bezPuvodnihoVraceni();
  await odpoved({ json: predano });
  await bezPuvodnihoVraceni();
  await snapshot(zive);
  await expect(page.getByText('Medvídek je volný')).toBeVisible();
  await bezPuvodnihoVraceni();
});

test('Zámek nahradí probíhající vrácení, pozdní potvrzení se neukáže ani po odemčení', async t => {
  const { page, snapshot, api, odpoved, bezPuvodnihoVraceni } = await pozastaveneVraceni(t);
  const zamek = page.getByRole('dialog', { name: 'Obrazovka je zamčená', exact: true });
  api.zamceno = true;
  await snapshot({ ...zive, zarizeni: [], spojeni: {}, zamceno: true });
  await expect(zamek).toBeVisible();
  await bezPuvodnihoVraceni();
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet|Vrátit medvídka/);
  await odpoved({ json: predano });
  await expect(zamek).toBeVisible();
  await bezPuvodnihoVraceni();
  await page.evaluate(stav => window.poPripojeni(stav), zive);
  for (const cislo of '9356') await tlacitko(zamek, cislo).tap();
  await expect(page.getByText('Medvídek je volný')).toBeVisible();
  await bezPuvodnihoVraceni();
});

test('Vyšetření se rozběhne a skončí jen podle nahlášeného kroku', async t => {
  const { page, snapshot } = await detail(t);
  const faze = faze_aktualni => snapshot({ ...vydano, navstevy: { b1: { ...vydano.navstevy.b1, faze_aktualni } } });
  const zacatek = tlacitko(page, 'Zahájit vyšetření');
  const cesta = '**/api/zarizeni/b1/faze';
  const zamitnout = await pozastavit(page, cesta, () => zacatek.tap());
  await expect(page.getByText('nezačalo', { exact: true })).toBeVisible();
  await expect(page.getByText('probíhá', { exact: true })).toHaveCount(0);
  await zamitnout({ json: { ok: false, zprava: 'Medvídek příkaz odmítl.' } });
  await expect(page.getByRole('alert')).toContainText('Medvídek příkaz odmítl.');
  await expect(zacatek).toBeEnabled();
  await faze('lezet');
  const konec = tlacitko(page, 'Hotovo');
  const dokoncit = await pozastavit(page, cesta, () => konec.tap());
  const hotovo = page.getByText(/Vyšetření je hotové/);
  await expect(page.getByText(/Čekám na potvrzení kroku/)).toBeVisible();
  await expect(hotovo).toHaveCount(0);
  await expect(konec).toHaveCount(0);
  await obrazovka(page, 'vysetreni-cekani', false);
  await dokoncit({ json: potvrzeno });
  await expect(hotovo).toHaveCount(0);
  await faze('hotovo');
  await expect(hotovo).toBeVisible();
});

test('Neztratí druhou zprávu, při výpadku Centra čeká i změna jazyka na snímek', async t => {
  const { page, snapshot } = await detail(t);
  const zprava = page.getByLabel('Text zprávy');
  const poslat = tlacitko(page, 'Poslat medvídkovi');
  const jazyk = tlacitko(page.getByRole('group', { name: 'Jazyk dítěte' }), 'Čeština');
  const odeslane = [];
  page.on('request', r => { if (r.url().endsWith('/rict')) odeslane.push(r.postDataJSON()); });
  await zprava.fill('První zpráva');
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/rict', () => poslat.tap());
  await zprava.fill('Druhá zpráva');
  await expect(poslat).toBeDisabled();
  await poslat.evaluate(b => b.click());
  await odpoved({ json: potvrzeno });
  await expect(poslat).toBeEnabled();
  await expect(zprava).toHaveValue('Druhá zpráva');
  assert.deepEqual(odeslane, [{ text: 'První zpráva', hlas: 'sestra', navsteva: navsteva.id }]);
  await page.evaluate(() => window.vypadek());
  await expect(jazyk).toBeDisabled();
  await expect(poslat).toBeDisabled();
  await page.evaluate(() => window.otevritSpojeni());
  await expect(jazyk).toBeDisabled();
  await snapshot(vydano);
  await expect(jazyk).toBeEnabled();
  await expect(zprava).toHaveValue('Druhá zpráva');
  await snapshot(spojeniBruna(vydano, { nepotvrzeno: 'vydat' }));
  await expect(jazyk).toBeDisabled();
  await expect(poslat).toBeDisabled();
});

test('Najednou mění hlasitost jediný příkaz, platí poslední hlášení i při návratu na 60 %', async t => {
  const stav = hlasitost => spojeniBruna(vydano, { hlasitost });
  const { page, snapshot } = await detail(t, stav(60));
  const zesilit = tlacitko(page, 'Zesílit');
  const ztisit = tlacitko(page, 'Ztišit');
  const hodnota = page.getByRole('group', { name: 'Hlasitost' }).locator('output');
  const prikazy = [];
  page.on('request', r => { if (r.url().endsWith('/prikaz')) prikazy.push(r.postDataJSON()); });
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/prikaz', () => zesilit.tap());
  await expect(zesilit).toBeDisabled();
  await expect(ztisit).toBeDisabled();
  await zesilit.evaluate(b => b.click());
  await expect(hodnota).toHaveText('60 %');
  await expect(page.getByText(/Nastavuji hlasitost na 70/)).toBeVisible();
  await snapshot(stav(70));
  await expect(hodnota).toHaveText('70 %');
  await odpoved({ json: potvrzeno });
  await expect(zesilit).toBeEnabled();
  await snapshot(stav(60));
  await expect(hodnota).toHaveText('60 %');
  assert.deepEqual(prikazy, [{ prikaz: 'hlasitost', hodnota: 70, navsteva: navsteva.id }]);
  await obrazovka(page, 'hlasitost-hlaseni', false);
});

test('Při čekajícím příkazu nezamění odmítnutí za změnu návštěvy', async t => {
  const { page, list } = await detail(t);
  await tlacitko(page, vratit).click();
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => tlacitko(list, potvrdit).click());
  await odpoved({ status: 409, json: { chyba: 'Počkejte, až medvídek potvrdí předchozí příkaz.' } });
  await expect(page.locator('.toast')).toContainText('potvrdí předchozí příkaz');
  await expect(page.locator('body')).not.toContainText('Návštěva se');
});

test('Vrácení medvídka ověřuje původní návštěvu, odmítá konflikt a posílá i výslovné null', async t => {
  const { page, list, api, snapshot } = await oddeleni(t);
  await snapshot(vydano);
  await page.getByRole('link', { name: /Tobiáš/ }).click();
  await tlacitko(page, vratit).click();
  await expect(tlacitko(list, 'Nechat u dítěte')).toBeFocused();
  await obrazovka(page, 'vraceni');
  await page.keyboard.press('Escape');
  await expect(tlacitko(page, vratit)).toBeFocused();
  await page.keyboard.press('Enter');
  api.konfliktVraceni = true;
  await tlacitko(list, potvrdit).click();
  await expect(list).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Návštěva se mezitím změnila');
  assert.deepEqual(api.vraceni, [{ cesta: '/api/zarizeni/b1/vratit', telo: { navsteva: navsteva.id, revize_vraceni: revizeBruna } }]);
  api.konfliktVraceni = false;
  const bezNavstevy = revize('Bruno bez návštěvy');
  await snapshot({ ...vydano, navstevy: {}, revize_vraceni: { b1: bezNavstevy } });
  await tlacitko(page, vratit).click();
  await expect(list).toContainText('Medvídek nemá aktivní návštěvu.');
  await expect(list).not.toContainText(/Návštěva se uzavře|rodiče|Záznam o návštěvě/);
  await tlacitko(list, potvrdit).click();
  await expect(list).toHaveCount(0);
  assert.deepEqual(api.vraceni[1].telo, { navsteva: null, revize_vraceni: bezNavstevy });
});

test('Při jiné návštěvě, změně role či výměně dítěte bez návštěvy se potvrzení i zpráva zavřou', async t => {
  const { page, list, api, snapshot } = await oddeleni(t);
  await snapshot(vydano);
  await page.getByRole('link', { name: /Tobiáš/ }).click();
  const zprava = page.getByLabel('Text zprávy');
  const zmeny = [
    { ...vydano, navstevy: { b1: { ...vydano.navstevy.b1, id: 'dalsi' } } },
    { ...vydano, navstevy: {} },
    { ...vydano, navstevy: {}, zarizeni: [{ ...vydano.zarizeni[0], CHILD_NAME: 'Pavel' }] },
  ];
  for (const zmena of zmeny) {
    await zprava.fill('Starý vzkaz');
    await tlacitko(page, vratit).click();
    await expect(tlacitko(list, potvrdit)).toBeVisible();
    await snapshot(zmena);
    await expect(list).toHaveCount(0);
    await expect(zprava).toHaveValue('');
  }
  await tlacitko(page, vratit).click();
  api.role = 'spravce';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(list).toHaveCount(0);
  await expect(tlacitko(page, vratit)).toBeVisible();
  assert.deepEqual(api.vraceni, []);
});

test('Pozdní konflikt nesmí zavřít potvrzení u dalšího dítěte', async t => {
  const { page, list, snapshot } = await oddeleni(t);
  await snapshot(vydano);
  await page.getByRole('link', { name: /Tobiáš/ }).click();
  await tlacitko(page, vratit).click();
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/vratit', () => tlacitko(list, potvrdit).click());
  await snapshot({
    ...vydano, zarizeni: [{ ...vydano.zarizeni[0], CHILD_NAME: 'Pavel' }],
    navstevy: { b1: { ...vydano.navstevy.b1, id: 'dalsi', dite_jmeno: 'Pavel', plan: null } },
  });
  await expect(list).toHaveCount(0);
  await tlacitko(page, vratit).click();
  await odpoved({ status: 409, json: { chyba: 'Předchozí dítě' } });
  await expect(list).toContainText('Pavel');
  await expect(tlacitko(list, potvrdit)).toBeEnabled();
  await expect(page.locator('.toast')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Předchozí dítě|Tobiáš|držet/);
});

test('Zámek odstraní i staré oznámení a pozdní odpověď, přivolání jde potvrdit PINem', async t => {
  const { page, api, snapshot } = await oddeleni(t);
  await snapshot(vydano);
  await page.getByRole('link', { name: /Tobiáš/ }).click();
  await page.route('**/api/zarizeni/b1/souhrn', r => r.fulfill({ status: 409, json: { chyba: 'Soukromý souhrn' } }));
  await tlacitko(page, 'Vyžádat souhrn').click();
  await expect(page.locator('.toast')).toContainText('Soukromý souhrn');
  await page.getByLabel('Text zprávy').fill('Soukromá zpráva');
  const odpoved = await pozastavit(page, '**/api/zarizeni/b1/rict', () => tlacitko(page, 'Poslat medvídkovi').click());
  api.zamceno = true;
  const upozorneni = [zkusebniVolani('a')];
  await snapshot({ ...zive, zarizeni: [], zamceno: true, upozorneni });
  const vyzva = page.getByRole('alertdialog');
  await expect(vyzva.getByText('Podrobnosti se zobrazí po odemknutí.')).toBeVisible();
  await odpoved({ status: 409, json: { chyba: 'Soukromá odpověď' } });
  await expect(page.locator('.toasty, textarea, .list')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet|Soukrom/);
  await obrazovka(page, 'zamcene-volani');
  await page.waitForTimeout(850);
  await tlacitko(vyzva, 'Jdu tam').click();
  await page.evaluate(s => window.poPripojeni(s), zive);
  const potvrzeni = page.waitForRequest('**/api/upozorneni/a/jdu');
  for (const cislo of '9356') await tlacitko(vyzva, cislo).click();
  const prevzeti = await potvrzeni;
  assert.equal(prevzeti.method(), 'POST');
  assert.equal(prevzeti.headers()['x-hugo-pohled'], zive.revize_pohledu);
  await expect(page.getByText('Medvídek je volný')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet|Soukrom/);
});

test('Stav připojení, upozornění a nastavení Androidu používají české popisky', async t => {
  const { page, snapshot } = await oddeleni(t);
  const adresa = 'https://centrum.detska.nemocnice.test:8443';
  await page.evaluate(url => {
    window.HugoAndroid = {
      notificationState: () => 'povoleno', serverAddress: () => url,
      changeServer: () => { window.obnoveno = true; },
    };
  }, adresa);
  await snapshot({ ...zive, spojeni: {}, zarizeni: [{ ...zvire, mac: 'test' }] });
  await expect(page.getByRole('link', { name: /Bruno.*Odpojený/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Vydat/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Upozornění' }).click();
  await expect(page.getByText('Žádná upozornění')).toBeVisible();
  await page.getByRole('link', { name: 'Já' }).click();
  await expect(page.getByRole('button', { name: /Oznámení Androidu.*Povolená/ })).toBeVisible();
  const obnova = page.getByRole('button', { name: /Odhlásit a obnovit připojení/ });
  await expect(obnova).toContainText(adresa);
  await expect(page.locator('body')).not.toContainText(/\b(online|offline|demo|npm)\b/i);
  await obrazovka(page, 'nastaveni');
  const odhlaseni = page.waitForRequest('**/api/ucet/odhlasit');
  await obnova.click();
  await odhlaseni;
  await page.waitForFunction(() => window.obnoveno);
  await expect(page.getByRole('button', { name: /Obnovit připojení/ })).toContainText('Zruší přihlášení v telefonu.');
});

test('Ruční zamčení potvrdí celý stav účtu a skryje oddělení', async t => {
  const { page, api } = await oddeleni(t);
  await page.getByRole('link', { name: 'Já' }).click();
  await page.evaluate(stav => window.poPripojeni(stav), { ...zive, zamceno: true, zarizeni: [], spojeni: {} });
  const potvrzeni = page.waitForResponse('**/api/ucet/zamknout');
  await page.getByRole('button', { name: /Zamknout teď/ }).click();
  const odpoved = await potvrzeni;
  assert.equal(odpoved.request().method(), 'POST');
  assert.deepEqual(await odpoved.json(), {
    prvniSpusteni: false, revize_pohledu: zive.revize_pohledu, zamceno: true,
    uzivatel: { ...sestra, id: 'demo', role: 'sestra', oddeleni: zive.nastaveni.oddeleni },
  });
  assert.equal(api.zamceno, true);
  await expect(page.getByRole('dialog', { name: /zamčená/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Zamknout teď/ })).toHaveCount(0);
});

test('Po zamčení během prvního přihlášení je možné nejdřív odemknout', async t => {
  const { page } = await oddeleni(t);
  await page.route('**/api/ucet/stav', route => route.fulfill({ json: {
    prvniSpusteni: false, revize_pohledu: zive.revize_pohledu, zamceno: true,
    uzivatel: { ...sestra, id: 'nova', role: 'sestra', oddeleni: ['Odběry'], ma_pin: false, musi_zmenit_heslo: true },
  } }));
  await page.reload();
  await expect(tlacitko(page, 'Odemknout')).toBeVisible();
  await expect(page.getByLabel('Nové heslo')).toHaveCount(0);
});

const zmenaUpozorneni = 'Upozornění se změnilo. Zkontrolujte aktuální znění a stav.';
const prijate = (text) => ({
  ...zkusebniVolani('a'), popis: text, stav: 'jde', jde_kdo: sestra.jmeno,
  jde_cas: new Date().toISOString(), revize_vyreseni: revize(text),
});
const vyrizene = (u, poznamka) => ({
  ...u, stav: 'vyreseno', vyreseno_cas: new Date().toISOString(), vyreseno_kdo: sestra.jmeno,
  poznamka, revize_vyreseni: revize('Vyřešeno ' + u.popis),
});

async function hlaseni(t, prvni) {
  const { page, list, api, snapshot } = await oddeleni(t);
  const zapisy = [];
  let aktualni = prvni;
  await page.route('**/api/upozorneni', route => route.fulfill({ json: [aktualni] }));
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/upozorneni/a/vyreseno') {
      zapisy.push({ pohled: req.headers()['x-hugo-pohled'], ...req.postDataJSON() });
    }
  });
  const zmenit = u => {
    aktualni = u;
    return snapshot({ ...zive, upozorneni: [u] });
  };
  await zmenit(prvni);
  return { page, api, list, snapshot, zapisy, zmenit };
}

test('Z tiché poznámky se stane přivolání se stejným číslem. Pozdní výsledek neruší „Jdu tam“', async t => {
  const tiche = { ...zkusebniVolani('a'), uroven: 'info', volat: false, popis: 'Tichý záznam', revize_vyreseni: revize('tiché') };
  const { page, zmenit, zapisy } = await hlaseni(t, tiche);
  await page.getByRole('link', { name: /Upozornění/ }).click();
  const precist = tlacitko(page.locator('li.upozorneni'), 'Přečteno');
  const dokoncit = await pozastavit(page, '**/api/upozorneni/a/vyreseno', () => precist.click());
  await expect(precist).toBeDisabled();
  await zmenit({ ...zkusebniVolani('a'), popis: 'Nové přivolání', revize_vyreseni: revize('naléhavé') });
  const volani = page.getByRole('alertdialog');
  await expect(volani).toContainText('Nové přivolání');
  await dokoncit({ status: 409, json: { chyba: zmenaUpozorneni } });
  await expect(volani).toBeVisible();
  await expect(volani).not.toContainText(zmenaUpozorneni);
  await expect(page.locator('.toast')).toHaveCount(0);
  await page.waitForTimeout(850);
  const prevzeti = page.waitForRequest('**/api/upozorneni/a/jdu');
  await tlacitko(volani, 'Jdu tam').click();
  assert.equal((await prevzeti).method(), 'POST');
  assert.deepEqual(zapisy, [{ pohled: zive.revize_pohledu, revize: tiche.revize_vyreseni }]);
});

test('Při změně „Přečteno“ na „Vyřizuji“ u téže prosby se pojistka spustí znovu jen jednou', async t => {
  const prosba = { ...zkusebniVolani('a'), uroven: 'dulezite', prosba: true, vzkaz: 'Prosí o deku', revize_vyreseni: revize('prosba') };
  const { page, zmenit, zapisy } = await hlaseni(t, { ...prosba, volat: false, revize_vyreseni: revize('tichá') });
  const pruh = page.locator('.pruh.prosba');
  const pokusy = [];
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/upozorneni/a/jdu') pokusy.push(req.method());
  });
  await expect(tlacitko(pruh, 'Přečteno')).toBeVisible();
  const zacatek = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(zacatek + 850));
  await zmenit(prosba);
  const prevzit = tlacitko(pruh, 'Vyřizuji');
  await prevzit.tap();

  await page.clock.setFixedTime(new Date(zacatek + 1700));
  await zmenit({ ...prosba, kratce: 'Prosí o teplou deku', revize_vyreseni: revize('doplnění') });
  await expect(pruh).toContainText('Prosí o teplou deku');
  assert.deepEqual(pokusy, []);
  const prevzeti = page.waitForResponse('**/api/upozorneni/a/jdu');
  await prevzit.tap();
  await prevzeti;
  assert.deepEqual(pokusy, ['POST']);
  assert.deepEqual(zapisy, []);
});

test('Tichá prosba se čte. Skutečná prosba, zápůjčka a dřívější návštěva se přebírají jedním krokem', async t => {
  const prosba = { ...zkusebniVolani('a'), uroven: 'dulezite', prosba: true, vzkaz: 'Prosí o deku' };
  const tiche = { ...prosba, volat: false, revize_vyreseni: revize('tichá prosba') };
  const { page, zmenit, zapisy } = await hlaseni(t, tiche);
  const pruh = page.locator('.pruhy');
  await page.route('**/api/upozorneni/a/vyreseno', route => route.fulfill({ json: vyrizene(tiche) }));
  const odpoved = page.waitForResponse('**/api/upozorneni/a/vyreseno');
  await tlacitko(pruh, 'Přečteno').click();
  await odpoved;
  for (const [u, popis] of [
    [prosba, 'Vyřizuji'],
    [{ ...zkusebniVolani('a'), domov: true }, 'Přebírám'],
    [{ ...zkusebniVolani('a'), predchozi: true }, 'Přebírám'],
  ]) {
    await zmenit(u);
    const tl = tlacitko(page, popis);
    await expect(tl).toBeVisible();
    await page.waitForTimeout(850);
    const prevzeti = page.waitForResponse('**/api/upozorneni/a/jdu');
    await tl.click();
    assert.equal((await prevzeti).request().method(), 'POST');
    await zmenit(vyrizene(u));
    await expect(tl).toHaveCount(0);
  }
  assert.deepEqual(zapisy, [{ pohled: zive.revize_pohledu, revize: tiche.revize_vyreseni }]);
});

test('Změna přivolání zruší rozepsanou poznámku. Pozdní potvrzení nezavře další list', async t => {
  const prvni = prijate('První zpráva');
  const { page, list, zmenit, zapisy, snapshot, api } = await hlaseni(t, prvni);
  const otevrit = tlacitko(page.locator('.pruhy'), 'Vyřešeno');
  const pole = list.getByLabel('Poznámka');
  await otevrit.click();
  await pole.fill('Pouze k první zprávě');
  const druhe = prijate('Druhá zpráva');
  await zmenit(druhe);
  await expect(list.getByRole('alert')).toHaveText(zmenaUpozorneni);
  await expect(list.getByRole('alert')).toBeFocused();
  await expect(page.locator('#poznamka-vyreseni')).toHaveCount(0);
  await expect(tlacitko(list, 'Vyřešeno')).toHaveCount(0);
  await obrazovka(page, 'upozorneni-zmenene', false);
  await page.keyboard.press('Escape');
  await expect(otevrit).toBeFocused();
  assert.deepEqual(zapisy, []);
  await otevrit.press('Enter');
  await expect(list).toContainText(druhe.popis);
  await expect(pole).toHaveValue('');
  await pole.fill('Jen druhá');
  const dokoncit = await pozastavit(page, '**/api/upozorneni/a/vyreseno', () => tlacitko(list, 'Vyřešeno').click());
  await expect(tlacitko(list, 'Vyřešeno')).toBeDisabled();
  await zmenit(prijate('Třetí zpráva'));
  await tlacitko(list, 'Zavřít').click();
  await otevrit.click();
  await expect(pole).toHaveValue('');
  await pole.fill('Jen třetí');
  await page.evaluate(() => { window.odezvy = []; window.HugoAndroid = { haptic: druh => window.odezvy.push(druh) }; });
  await dokoncit({ json: vyrizene(druhe, 'Jen druhá') });
  await expect(list).toContainText('Třetí zpráva');
  await expect(pole).toHaveValue('Jen třetí');
  await expect(tlacitko(list, 'Vyřešeno')).toBeEnabled();
  assert.deepEqual(await page.evaluate(() => window.odezvy), []);
  assert.deepEqual(zapisy, [{ pohled: zive.revize_pohledu, revize: druhe.revize_vyreseni, poznamka: 'Jen druhá' }]);
  api.zamceno = true;
  await snapshot({ ...zive, zarizeni: [], zamceno: true, upozorneni: [zkusebniVolani('a')] });
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expect(page.locator('#poznamka-vyreseni')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Jen třetí|Třetí zpráva/);
});

test('Bez revize ani po chybě telefon nic sám neodešle. Novou verzi lze zkontrolovat a jednou vyřešit', async t => {
  const u = prijate('Ověřit na oddělení');
  const { page, list, zmenit, zapisy } = await hlaseni(t, { ...u, revize_vyreseni: undefined });
  await page.getByRole('link', { name: /Upozornění/ }).click();
  const radek = page.locator('li.upozorneni');
  const otevrit = tlacitko(radek, 'Vyřešeno');
  await expect(radek.getByRole('alert')).toHaveText(zmenaUpozorneni);
  await expect(otevrit).toHaveCount(0);
  const nacteno = page.waitForResponse('**/api/upozorneni');
  await tlacitko(radek, 'Načíst znovu').click();
  await nacteno;
  assert.deepEqual(zapisy, []);
  await zmenit(u);
  await otevrit.click();
  const pole = list.getByLabel('Poznámka');
  await pole.fill('Ověřit výsledek');
  const potvrdit = tlacitko(list, 'Vyřešeno');
  await page.route('**/api/upozorneni/a/vyreseno', route => route.fulfill({ status: 204 }), { times: 1 });
  await potvrdit.click();
  await expect(list.getByRole('alert')).toContainText(/Centrum nepotvrdilo/);
  await expect(pole).toHaveValue('Ověřit výsledek');
  await obrazovka(page, 'upozorneni-nejisty-vysledek', false);
  assert.equal(zapisy.length, 1);
  await page.route('**/api/upozorneni/a/vyreseno', route => route.fulfill({ status: 409, json: { chyba: zmenaUpozorneni } }), { times: 1 });
  await potvrdit.click();
  await expect(list.getByRole('alert')).toHaveText(zmenaUpozorneni);
  await expect(pole).toHaveCount(0);
  await tlacitko(list, 'Zavřít').click();
  const nove = prijate('Aktuální znění');
  await zmenit(nove);
  await otevrit.click();
  await expect(pole).toHaveValue('');
  await pole.fill('Vyřízeno na místě');
  const hotovo = vyrizene(nove, 'Vyřízeno na místě');
  const dokoncit = await pozastavit(page, '**/api/upozorneni/a/vyreseno', () => potvrdit.evaluate(el => { el.click(); el.click(); }));
  assert.deepEqual(zapisy, [
    ...Array(2).fill({ pohled: zive.revize_pohledu, revize: u.revize_vyreseni, poznamka: 'Ověřit výsledek' }),
    { pohled: zive.revize_pohledu, revize: nove.revize_vyreseni, poznamka: 'Vyřízeno na místě' },
  ]);
  await dokoncit({ json: hotovo });
  await expect(list).toHaveCount(0);
  await zmenit(hotovo);
  await expect(radek).toContainText('Vyřízeno na místě');
  await expect(otevrit).toHaveCount(0);
});

test('Po PINu zůstane nepotvrzené převzetí u správného přivolání', async t => {
  const { page, api, snapshot } = await oddeleni(t);
  const a = zkusebniVolani('a');
  const vyzva = page.getByRole('alertdialog');
  const chyba = vyzva.getByText(/^Centrum nepotvrdilo převzetí/);
  let odeslano = 0;
  await page.route('**/api/upozorneni/a/jdu', route => {
    odeslano++;
    return route.fulfill({ status: 204 });
  });
  api.zamceno = true;
  await snapshot({ ...zive, zarizeni: [], zamceno: true, upozorneni: [a] });
  await expect(vyzva.getByText('Podrobnosti se zobrazí po odemknutí.')).toBeVisible();
  await page.waitForTimeout(850);
  await tlacitko(vyzva, 'Jdu tam').click();
  await page.evaluate(s => window.poPripojeni(s), { ...zive, upozorneni: [a] });
  for (const cislo of '9356') await tlacitko(vyzva, cislo).click();
  await expect(chyba).toBeVisible();
  await expect(tlacitko(vyzva, 'Jdu tam')).toBeEnabled();
  await obrazovka(page, 'nepotvrzene-prevzeti');
  await snapshot({ ...zive, upozorneni: [zkusebniVolani('b')] });
  await expect(vyzva).toBeVisible();
  await expect(chyba).toHaveCount(0);
  assert.equal(odeslano, 1);
});

test('Odchod od rozepsaného PINu ani opožděné ověření po skrytí nepřevezmou přivolání', async t => {
  const { page, api, snapshot } = await oddeleni(t);
  const vyzva = page.getByRole('alertdialog');
  const pokusy = [];
  page.on('request', req => {
    const cesta = new URL(req.url()).pathname;
    if (cesta === '/api/ucet/odemknout' || cesta === '/api/upozorneni/a/jdu') pokusy.push(cesta);
  });
  api.zamceno = true;
  await snapshot({ ...zive, zarizeni: [], zamceno: true, upozorneni: [zkusebniVolani('a')] });
  await expect(vyzva.getByText('Podrobnosti se zobrazí po odemknutí.')).toBeVisible();
  await page.waitForTimeout(850);
  await tlacitko(vyzva, 'Jdu tam').click();
  for (const cislo of '935') await tlacitko(vyzva, cislo).click();
  await expect(vyzva.getByRole('status', { name: 'Zadáno 3 ze 4 číslic' })).toBeVisible();
  // Odchod ve stejné úloze jako poslední číslice, ještě před krátkou prodlevou klávesnice.
  await tlacitko(vyzva, '6').evaluate(el => {
    el.click();
    window.dispatchEvent(new Event('pagehide'));
  });
  await expect(vyzva.getByRole('status', { name: 'Zadáno 0 ze 4 číslic' })).toBeVisible();
  await page.waitForTimeout(150);
  assert.deepEqual(pokusy, []);
  const dokoncit = await pozastavit(page, '**/api/ucet/odemknout', async () => {
    for (const cislo of '9356') await tlacitko(vyzva, cislo).click();
  });
  await expect(tlacitko(vyzva, '6')).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  api.zamceno = false;
  await dokoncit({ json: {
    prvniSpusteni: false, revize_pohledu: zive.revize_pohledu, zamceno: false,
    uzivatel: { ...sestra, id: 'demo', role: 'sestra', oddeleni: zive.nastaveni.oddeleni },
  } });
  await expect(vyzva.getByRole('alert')).toContainText('Ověřte se znovu.');
  await expect.poll(() => api.zamceno).toBe(true);
  await expect(tlacitko(vyzva, '6')).toBeEnabled();
  await expect(page.locator('body')).not.toContainText(/Tobiáš|držet/);
  assert.deepEqual(pokusy, ['/api/ucet/odemknout']);
  await obrazovka(page, 'prerusene-overeni');
});
