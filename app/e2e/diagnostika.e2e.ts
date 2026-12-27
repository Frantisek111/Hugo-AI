import { expect, test } from '@playwright/test';
import { MEDVIDEK, SPRAVCE, pripravit, prihlasitUI } from './pomocnici';

let id: string;
test.beforeAll(async () => { id = (await pripravit()).medvidek; });

for (const sirka of [320, 1280]) {
  test(`diagnostika při šířce ${sirka} px odliší hlášení od verze a skryje text zařízení`, async ({ page }, info) => {
    await prihlasitUI(page, SPRAVCE);
    await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
    await page.setViewportSize({ width: sirka, height: 900 });
    const soukrome = 'NEVEREJNY-DETAIL-42';
    const cas = '2026-11-27T09:05:08.000Z';
    await page.addInitScript(({ id, soukrome, cas }) => {
      window.EventSource = class extends EventSource {
        constructor(url: string | URL, init?: EventSourceInit) {
          super(url, init);
          this.addEventListener('snapshot', (e) => {
            const s = JSON.parse((e as MessageEvent).data);
            s.spojeni[id] = {
              ...s.spojeni[id], fw: '2.7.1', pripojeno: true, v_rozhovoru: false,
              ram_kb: 0, rssi: -65, uptime_s: 0, ota: { ok: true, zprava: soukrome, cas },
            };
            Object.defineProperty(e, 'data', { value: JSON.stringify(s) });
          });
        }
      };
    }, { id, soukrome, cas });
    // První čtení ověříme proti skutečné trase, jen staré hlášení vytvoříme v prohlížeči.
    let odpoved: 'starsi' | 'vadna' | 'aktualni' = 'starsi';
    await page.route('**/api/zarizeni/' + id + '/diagnostika', async (route) => {
      if (odpoved === 'aktualni') return route.continue();
      if (odpoved === 'vadna') return route.fulfill({ json: { posledni_chyby: [] } });
      const res = await route.fetch();
      expect(res.ok()).toBe(true);
      const data = await res.json();
      return route.fulfill({ json: {
        ...data, rozhovoru_dnes: 0, posledni_chyby: [
          { cas, zprava: soukrome }, { cas, zprava: 'Nepodařilo se rozpoznat řeč.' },
        ],
      } });
    });
    await page.goto('/zarizeni?zarizeni=' + id + '&tab=diagnostika');
    const panel = page.getByRole('tabpanel', { name: 'Diagnostika' });
    await expect(panel).toContainText('Medvídek ohlásil chybu.');
    await expect(panel).toContainText('Nepodařilo se rozpoznat řeč.');
    await expect(panel).not.toContainText(soukrome);
    await expect(panel).toContainText('Medvídek ohlásil dokončení aktualizace.');
    await expect(panel).toContainText('Po novém připojení medvídka ověřte verzi firmwaru.');
    const udaj = (nazev: string) => panel.locator('dl > div').filter({ has: page.getByText(nazev, { exact: true }) }).locator('dd');
    await expect(udaj('Poslední známá verze firmwaru')).toHaveText('2.7.1');
    await expect(udaj('Adresa MAC')).toHaveText(MEDVIDEK.mac);
    await expect(udaj('Rozhovory dnes')).toHaveText('0');
    await expect(udaj('Volná paměť')).toHaveText('0 kB');
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`diagnostika-${sirka}.png`), animations: 'disabled', fullPage: true });

    odpoved = 'vadna';
    await panel.getByRole('button', { name: 'Obnovit diagnostiku' }).click();
    await expect(panel.getByRole('alert')).toContainText('Údaje z diagnostiky nelze ověřit.');
    await expect(panel).not.toContainText(/Nepodařilo se rozpoznat řeč|Žádné zaznamenané chyby/);
    await expect(udaj('Rozhovory dnes')).toHaveText('—');
    odpoved = 'aktualni';
    await panel.getByRole('button', { name: 'Zkusit znovu' }).click();
    await expect(panel.getByRole('button', { name: 'Obnovit diagnostiku' })).toBeEnabled();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(panel).not.toContainText(soukrome);
  });
}
