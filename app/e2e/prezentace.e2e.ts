import { expect, test, type Page } from '@playwright/test';
import { MEDVIDEK, SESTRA, pripravit, prihlasitUI } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

const stavy = [
  ['bez-mac', 'Nespárovaný'],
  ['odpojen', 'Odpojený'],
  ['neznamy', 'Připojený'],
  ['klid', 'V klidu'],
  ['chyba', 'Chyba'],
  ['ota', 'Čeká na nové připojení po příkazu k aktualizaci'],
] as const;

async function pripravitPlatno(page: Page, sirka: number) {
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  await page.setViewportSize({ width: sirka, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((zarizeni) => {
    // Měníme jen kopii snímku v prohlížeči. Zkouška nezvoní ani nepřepne monitor do celé obrazovky.
    Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined });
    for (const klic of ['AudioContext', 'webkitAudioContext', 'Notification']) {
      Object.defineProperty(window, klic, { value: undefined });
    }
    let stav = 'bez-mac';
    let vysetreni = 'odber';
    let hovory = 0;
    let prosba = false;
    const cas = new Date().toISOString();
    window.EventSource = class extends EventSource {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        let puvodni: string;
        this.addEventListener('snapshot', (e) => {
          puvodni = (e as MessageEvent).data;
          const snimek = JSON.parse(puvodni);
          const d = snimek.zarizeni.find((z: { id: string }) => z.id === zarizeni);
          if (!d) return;
          const druhy = 'test-hugo';
          snimek.zarizeni = [
            { ...d, id: druhy, nazev: 'Medvídek Jonáš', mac: '02:48:55:47:4F:02', umisteni: 'pokoj 2' },
            { ...d, mac: stav === 'bez-mac' ? '' : d.mac, PROCEDURE: vysetreni },
          ];
          snimek.navstevy = {};
          const zaklad = { ...snimek.spojeni?.[zarizeni], pripojeno: true, v_rozhovoru: false, stav: 'klid' };
          snimek.spojeni = { [druhy]: zaklad };
          if (stav !== 'bez-mac') {
            snimek.spojeni[zarizeni] = {
              ...zaklad, pripojeno: !['odpojen', 'ota'].includes(stav),
              stav: stav === 'neznamy' ? null : stav === 'chyba' ? 'chyba' : 'klid',
              nepotvrzeno: stav === 'ota' ? 'ota' : undefined,
              dychani: stav === 'dech', faze: stav === 'dech' ? 'vpich' : null,
              strach_pred: stav === 'dech' ? 5 : null, strach_po: stav === 'dech' ? 2 : null,
            };
          }
          snimek.upozorneni = [{
            id: 'zkouska-platno', zarizeni: druhy, nazev_zarizeni: 'Medvídek Jonáš', umisteni: 'pokoj 2',
            cas, uroven: 'nalehave', popis: 'Přijďte na kontrolu', citace: '',
            zdroj: 'medvidek', stav: 'nove', volat: true, eskalovano: false, ponechat: false,
          }, {
            id: 'zkouska-druhy', zarizeni, nazev_zarizeni: d.nazev, umisteni: d.umisteni, cas,
            uroven: 'dulezite', popis: 'Zkušební přivolání', citace: '', zdroj: 'medvidek',
            stav: 'nove', volat: true, eskalovano: false, ponechat: false,
          }].slice(0, hovory);
          if (prosba) {
            snimek.upozorneni.push({
              id: 'zkouska-prosba', zarizeni, nazev_zarizeni: d.nazev, umisteni: d.umisteni, cas,
              uroven: 'info', popis: 'Je mi zima.', citace: '', vzkaz: 'Je mi zima.', zdroj: 'medvidek',
              stav: 'nove', volat: true, prosba: true, eskalovano: false, ponechat: false,
            });
          }
          Object.defineProperty(e, 'data', { value: JSON.stringify(snimek) });
        });
        window.addEventListener('zkouska-platna', (e) => {
          const prikaz = (e as CustomEvent<string>).detail;
          if (prikaz === 'privolani') hovory = 1;
          else if (prikaz === 'obe') hovory = 2;
          else if (prikaz === 'prosba') prosba = true;
          else if (prikaz === 'vyreseno') { hovory = 0; prosba = false; }
          else if (prikaz.startsWith('vysetreni-')) vysetreni = prikaz.slice('vysetreni-'.length);
          else stav = prikaz;
          if (puvodni) this.dispatchEvent(new MessageEvent('snapshot', { data: puvodni }));
        });
      }
    };
  }, id);
  await page.goto('/prezentace');
}

const zmenit = (page: Page, stav: string) => page.evaluate((detail) => {
  window.dispatchEvent(new CustomEvent('zkouska-platna', { detail }));
}, stav);

const postupy = {
  odber: ['Příprava', 'Gumička', 'Dezinfekce', 'Vpich', 'Hotovo'],
  ekg: ['Příprava', 'Nálepky', 'Ležet bez hnutí', 'Hotovo'],
  uzv: ['Příprava', 'Gel', 'Vyšetření', 'Hotovo'],
  jine: ['Příprava', 'Zákrok', 'Hotovo'],
};

/** I když stránka nemá posuvník, text může přesahovat do vedlejšího tlačítka. */
async function overitKroky(page: Page, sirka: number) {
  const kroky = page.getByRole('list', { name: 'Kroky vyšetření' }).getByRole('button');
  for (const [vysetreni, nazvy] of Object.entries(postupy)) {
    await zmenit(page, 'vysetreni-' + vysetreni);
    await expect(kroky).toHaveCount(nazvy.length);
    await expect(kroky).toContainText(nazvy);
    const rozmery = await kroky.evaluateAll((tlacitka) => tlacitka.map((b) => {
      const box = b.getBoundingClientRect();
      const popis = b.querySelector('span:first-child > span:last-child')!;
      const okraj = popis.getBoundingClientRect();
      return {
        nazev: popis.textContent,
        radek: box.top,
        vevnitr: okraj.left >= box.left && okraj.right <= box.right && okraj.top >= box.top
          && okraj.bottom <= box.bottom && b.scrollWidth <= b.clientWidth && box.height >= 44,
      };
    }));
    expect(rozmery.filter((r) => !r.vevnitr)).toEqual([]);
    if (sirka === 1440) expect(new Set(rozmery.map((r) => r.radek)).size).toBe(1);
  }
  await zmenit(page, 'vysetreni-odber');
  await expect(kroky).toHaveCount(5);
}

for (const sirka of [320, 1440]) {
  test(`prezentace při šířce ${sirka} px rozliší párování, spojení a potvrzení příkazu`, async ({ page }, info) => {
    await pripravitPlatno(page, sirka);
    const vyber = page.getByRole('combobox', { name: 'Medvídek' });
    const stavVyberu = page.locator('form [role="status"]');
    await expect(vyber).toHaveValue('test-hugo');
    await expect(stavVyberu).toHaveText('V klidu');
    await vyber.selectOption(id);
    for (const [klic, popis] of stavy) {
      await zmenit(page, klic);
      await expect(vyber).toHaveValue(id);
      await expect(vyber.locator('option:checked')).toContainText(popis);
      await expect(stavVyberu).toHaveText(popis);
      await expect(stavVyberu).toBeInViewport({ ratio: 1 });
    }
    await expect(vyber.locator('option:checked')).toContainText(MEDVIDEK.umisteni);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`vyber-${sirka}.png`), animations: 'disabled', fullPage: true });

    await vyber.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Spustit prezentaci' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: MEDVIDEK.nazev, level: 1 })).toBeVisible();
    const paticka = page.locator('footer [role="status"]').first();
    for (const [klic, popis] of [...stavy].reverse()) {
      await zmenit(page, klic);
      await expect(paticka).toHaveText(popis);
      expect(await paticka.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    }
    await zmenit(page, 'ota');
    await expect(paticka).toHaveText(stavy[5][1]);
    await overitKroky(page, sirka);
    for (const nazev of ['Celá obrazovka', 'Jiný medvídek', 'Ukončit prezentaci']) {
      const tlacitko = page.getByRole('button', { name: nazev, exact: true });
      await expect(tlacitko).toBeVisible();
      expect(await tlacitko.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`platno-${sirka}.png`), animations: 'disabled', fullPage: true });
    await zmenit(page, 'dech');
    const mereni = page.getByRole('region', { name: 'Strach dítěte' });
    await expect(mereni).toContainText('Hugo vede dýchání');
    await expect(mereni.getByText('5', { exact: true })).toBeVisible();
    await expect(mereni.getByText('2', { exact: true })).toBeVisible();
    expect(await mereni.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`dychani-${sirka}.png`), animations: 'disabled', fullPage: true });
    await page.getByRole('button', { name: 'Jiný medvídek' }).click();
    await expect(vyber).toHaveValue('test-hugo');
  });
}

for (const sirka of [320, 1440]) {
  test(`přivolání při šířce ${sirka} px zachová výběr a zablokuje skryté kroky`, async ({ page }, info) => {
    await pripravitPlatno(page, sirka);
    const pokyny: string[] = [];
    // Žádný pokyn ze zkoušky nesmí dojít ani k simulátoru.
    await page.route(/\/api\/(?:zarizeni\/[^/]+\/faze|upozorneni\/[^/]+\/jdu)$/, (route) => {
      pokyny.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 204 });
    });
    const vyber = page.getByRole('combobox', { name: 'Medvídek' });
    await vyber.selectOption(id);
    const dialog = page.getByRole('alertdialog');
    const jdu = dialog.getByRole('button', { name: 'Jdu tam' });
    await zmenit(page, 'privolani');
    await expect(dialog).toContainText('Jonáš');
    await expect(jdu).toBeInViewport();
    await expect(page.locator('#aplikace')).toHaveAttribute('inert', '');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await zmenit(page, 'vyreseno');
    await expect(dialog).toBeHidden();
    await expect(vyber).toHaveValue(id);

    await zmenit(page, 'klid');
    await page.getByRole('button', { name: 'Spustit prezentaci' }).click();
    const priprava = page.getByRole('list', { name: 'Kroky vyšetření' }).getByRole('button', { name: /Příprava/ });
    await expect(priprava).toBeEnabled();
    await priprava.focus();
    await priprava.scrollIntoViewIfNeeded();
    const poloha = await priprava.boundingBox();
    expect(poloha).toBeTruthy();
    await zmenit(page, 'obe');
    await expect(jdu).toHaveCount(2);
    await expect(dialog).toContainText('Jonáš');
    await expect(dialog).toContainText('Bruno');
    await expect(dialog.locator('[data-prvni]')).toBeFocused();
    await expect(page.locator('#aplikace')).toHaveAttribute('inert', '');
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    if (poloha) {
      expect(await dialog.evaluate((el, poloha) => el.contains(document.elementFromPoint(
        poloha.x + poloha.width / 2, poloha.y + poloha.height / 2,
      )), poloha)).toBe(true);
    }
    await expect(jdu.first()).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`privolani-${sirka}.png`), animations: 'disabled' });
    expect(pokyny).toEqual([]);

    // Až po ochranné lhůtě. Neúplný výsledek nesmí vypadat jako potvrzení.
    await page.clock.setFixedTime(new Date(Date.now() + 3000));
    await jdu.first().click();
    await expect(dialog.getByRole('alert')).toContainText('Centrum nepotvrdilo převzetí.');
    expect(pokyny).toEqual(['/api/upozorneni/zkouska-platno/jdu']);
    await expect(jdu).toHaveCount(2);
    await zmenit(page, 'vyreseno');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { name: MEDVIDEK.nazev, level: 1 })).toBeVisible();
    await expect(priprava).toBeEnabled();

    await zmenit(page, 'prosba');
    const prosba = page.getByRole('article', { name: 'Dítě prosí' });
    await expect(prosba).toContainText('Je mi zima.');
    await expect(dialog).toHaveCount(0);
    const vyrizuji = prosba.getByRole('button', { name: 'Vyřizuji' });
    // Hodiny stále stojí na čase vzniku prosby. Okamžitý další dotyk ji nesmí převzít.
    await vyrizuji.click();
    expect(pokyny).toHaveLength(1);
    await page.clock.setFixedTime(new Date(Date.now() + 6000));
    await vyrizuji.click();
    await expect(prosba.getByRole('alert')).toContainText('Centrum nepotvrdilo převzetí.');
    expect(pokyny).toEqual(['/api/upozorneni/zkouska-platno/jdu', '/api/upozorneni/zkouska-prosba/jdu']);
    expect(await prosba.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`prosba-${sirka}.png`), animations: 'disabled', fullPage: true });
    await zmenit(page, 'vyreseno');
    await expect(prosba).toHaveCount(0);
    const ukoncit = page.getByRole('button', { name: 'Ukončit prezentaci', exact: true });
    await ukoncit.scrollIntoViewIfNeeded();
    await expect(ukoncit).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath(`konec-${sirka}.png`), animations: 'disabled' });
    await ukoncit.click();
    await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  });
}
