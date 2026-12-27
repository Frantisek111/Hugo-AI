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
    let vola = false;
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
            { ...d, mac: stav === 'bez-mac' ? '' : d.mac },
          ];
          snimek.navstevy = {};
          const zaklad = { ...snimek.spojeni?.[zarizeni], pripojeno: true, v_rozhovoru: false, stav: 'klid' };
          snimek.spojeni = { [druhy]: zaklad };
          if (stav !== 'bez-mac') {
            snimek.spojeni[zarizeni] = {
              ...zaklad, pripojeno: !['odpojen', 'ota'].includes(stav),
              stav: stav === 'neznamy' ? null : stav === 'chyba' ? 'chyba' : 'klid',
              nepotvrzeno: stav === 'ota' ? 'ota' : undefined,
            };
          }
          snimek.upozorneni = vola ? [{
            id: 'zkouska-platno', zarizeni: druhy, nazev_zarizeni: 'Medvídek Jonáš', umisteni: 'pokoj 2',
            cas: new Date().toISOString(), uroven: 'nalehave', popis: 'Přijďte na kontrolu', citace: '',
            zdroj: 'medvidek', stav: 'nove', volat: true, eskalovano: false, ponechat: false,
          }] : [];
          Object.defineProperty(e, 'data', { value: JSON.stringify(snimek) });
        });
        window.addEventListener('zkouska-platna', (e) => {
          const prikaz = (e as CustomEvent<string>).detail;
          if (prikaz === 'privolani') vola = true;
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
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`platno-${sirka}.png`), animations: 'disabled', fullPage: true });
    await zmenit(page, 'privolani');
    const volani = page.getByRole('article', { name: 'Přivolání sestry' });
    await expect(volani).toContainText('Jonáš');
    await expect(volani.getByRole('button', { name: 'Jdu tam' })).toBeEnabled();
    await expect(page.getByText('Volá sestru', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Jiný medvídek' }).click();
    await expect(vyber).toHaveValue('test-hugo');
    await expect(volani.getByRole('button', { name: 'Jdu tam' })).toBeVisible();
  });
}
