import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import { MEDVIDEK, ODDELENI, SESTRA, prihlasitUI, pripravit } from './pomocnici';

let id: string;
const dite = {
  id: 'Pt-1234', jmeno: 'Žofie', vek: 7, narozeni: '2019-03-16', oddeleni: ODDELENI, jazyk: 'cs',
  vysetreni_dnes: 'ekg', fhir_vyber: '029c0864-e6fd-4728-8ee1-9e83d03d2cab',
};
const nabidka = { zapnuto: true, pacienti: [], dalsi: false, nejednoznacne: false };
const cesta = '**/api/iris/pacienti*';
const otevrit = 'Hledat v nemocničním systému';
const jmeno = 'Křestní jméno';
const datum = 'Datum narození (nepovinné)';
const hledat = 'Vyhledat dítě';

test.beforeAll(async () => { id = (await pripravit()).medvidek; });

async function sestra(page: Page) {
  await page.setViewportSize({ width: 320, height: 720 });
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
}

async function bezPresahu(okno: Locator) {
  const presah = await okno.evaluate((e) => [e, ...e.querySelectorAll('fieldset, p, ul, input, button')]
    .filter((p) => p.clientWidth && p.scrollWidth > p.clientWidth + 1).map((p) => [p.tagName, p.textContent?.slice(0, 40), p.scrollWidth, p.clientWidth]));
  expect(presah).toEqual([]);
}

for (const telefon of [false, true]) {
  test((telefon ? 'telefon' : 'Centrum') + ' oddělí čekárnu od nemocnice a odešle jen ověřené dítě bez data narození', async ({ page }, info) => {
    const dotazy: { hledat: string; oddeleni: string; narozeni?: string }[] = [];
    await page.route(cesta, async (r) => {
      expect(r.request().method()).toBe('POST');
      expect(new URL(r.request().url()).search).toBe('');
      const d = r.request().postDataJSON();
      dotazy.push(d);
      const vysledek = !d.hledat ? {} : !d.narozeni ? { dalsi: true } : { pacienti: [dite] };
      await r.fulfill({ json: { ...nabidka, ...vysledek } });
    });
    await page.route('**/api/iris/profil', (r) => r.fulfill({ json: { text: '', zdroje: [], zpusob: 'sablona' } }));
    await page.route('**/api/zarizeni/*/vydat', (r) => r.fulfill({ status: 409, json: { chyba: 'Zkušební předání.' } }));
    await sestra(page);
    const nova = await page.request.post('/api/navstevy', {
      data: { jmeno: 'První', vek: '6', vysetreni: 'odber', oddeleni: ODDELENI },
    });
    expect(nova.ok()).toBe(true);
    const cekajici = (await nova.json()).id;
    try {
      if (telefon) await page.goto('/mobile-v2/web/');
      await page.getByRole('button', { name: (telefon ? 'Vydat dítěti: ' : 'Vydat: ') + MEDVIDEK.nazev }).click();
      const okno = page.getByRole('dialog');
      const mistni = okno.getByLabel('Hledat podle jména');
      await mistni.fill('prvni');
      await expect(okno.getByText(/První/).first()).toBeVisible();
      await okno.getByRole('button', { name: otevrit }).click();
      await okno.getByLabel(jmeno).fill('Žofie');
      await expect(okno.getByRole('button', { name: telefon ? 'Vydat' : 'Další', exact: true })).toBeDisabled();
      expect(dotazy.every((d) => d.hledat === '' && !d.narozeni)).toBe(true);
      await okno.getByLabel(jmeno).press('Enter');
      await expect(okno.getByText(/Záznamů je příliš mnoho/)).toBeVisible();
      await okno.getByLabel(datum, { exact: true }).fill('29. 2. 2025');
      await okno.getByRole('button', { name: hledat }).click();
      await expect(okno.getByText(/platné datum narození/)).toBeVisible();
      expect(dotazy.filter((d) => d.hledat)).toHaveLength(1);
      await okno.getByLabel(datum, { exact: true }).fill('16. 3. 2019');
      await okno.getByRole('button', { name: hledat }).click();
      const volba = okno.getByRole(telefon ? 'button' : 'radio', { name: /Žofie.*16\. 3\. 2019/ });
      await expect(volba).toBeVisible();
      await bezPresahu(okno);
      expect(dotazy.at(-1)).toEqual({ hledat: 'Žofie', narozeni: dite.narozeni, oddeleni: ODDELENI });
      if (telefon) await volba.scrollIntoViewIfNeeded();
      else await volba.evaluate((p) => p.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: info.outputPath('vyber.png'), animations: 'disabled' });
      await volba.click();
      if (!telefon) {
        await okno.getByRole('button', { name: 'Další' }).click();
        await expect(okno.getByRole('radio', { name: 'EKG' })).toBeChecked();
        await okno.getByRole('button', { name: 'Další' }).click();
      }
      const potvrzeni = telefon ? okno : okno.getByRole('region', { name: /Krok 3/ });
      await expect(potvrzeni.getByText(/nar\. 16\. 3\. 2019/)).toBeVisible();
      await bezPresahu(okno);
      const pozadavek = page.waitForRequest('**/api/zarizeni/*/vydat');
      await okno.getByRole('button', { name: telefon ? 'Vydat' : 'Vydat a začít', exact: true }).click();
      const telo = (await pozadavek).postDataJSON();
      expect(telo).toMatchObject({ jmeno: 'Žofie', fhir_patient: dite.id, fhir_vyber: dite.fhir_vyber, vysetreni: 'ekg' });
      expect(JSON.stringify(telo)).not.toMatch(/2019|narozeni|prvni/);
      expect(await page.evaluate(() => location.href + JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/Pt-1234|2019|Žofie/);
    } finally {
      await page.request.post('/api/navstevy/' + cekajici + '/uzavrit');
    }
  });
}

test('nová návštěva odmítá dvojznačné jméno, neukáže staré výsledky a dovolí ruční zadání po výpadku', async ({ page }) => {
  let pozdrzeno = false;
  let pustit!: () => void;
  const cekani = new Promise<void>((ok) => { pustit = ok; });
  await page.route(cesta, async (r) => {
    const { hledat } = r.request().postDataJSON();
    if (hledat === 'Žofie') {
      pozdrzeno = true;
      await cekani;
      return r.fulfill({ json: { ...nabidka, pacienti: [dite] } });
    }
    if (hledat === 'Jana') return r.fulfill({ status: 502, json: { chyba: 'Chyba' } });
    return r.fulfill({ json: { ...nabidka, nejednoznacne: hledat === 'Ema' } });
  });
  await sestra(page);
  await page.getByRole('button', { name: 'Nová návštěva' }).click();
  const okno = page.getByRole('dialog');
  await okno.getByRole('button', { name: otevrit }).click();
  const pole = okno.getByLabel(jmeno);
  await pole.fill('Žofie');
  await pole.press('Enter');
  await expect.poll(() => pozdrzeno).toBe(true);
  await pole.fill('Ema');
  await pole.press('Enter');
  await expect(okno.getByText(/stejné jméno i datum/)).toBeVisible();
  pustit();
  await expect(okno.getByRole('button', { name: 'Založit návštěvu' })).toBeDisabled();
  await pole.fill('Jana');
  await pole.press('Enter');
  await expect(okno.getByText(/nepodařilo načíst/)).toBeVisible();
  await expect(okno.getByText(/Žofie|Žádný odpovídající/)).toHaveCount(0);
  await okno.getByRole('button', { name: 'Zpět k ručnímu zadání' }).click();
  await expect(okno.getByLabel('Křestní jméno dítěte')).toHaveValue('');
  await expect(okno.getByRole('button', { name: 'Založit návštěvu' })).toBeEnabled();
});

test('nová návštěva vyžaduje výslovný výběr dítěte a neposílá datum narození', async ({ page }) => {
  await page.route(cesta, (r) => r.fulfill({ json: {
    ...nabidka, pacienti: r.request().postDataJSON().hledat ? [dite] : [],
  } }));
  await page.route('**/api/navstevy', (r) => r.fulfill({ status: 409, json: { chyba: 'Zkouška.' } }));
  await sestra(page);
  await page.getByRole('button', { name: 'Nová návštěva' }).click();
  const okno = page.getByRole('dialog');
  await okno.getByRole('button', { name: otevrit }).click();
  await okno.getByLabel(jmeno).fill('Žof');
  await okno.getByLabel(jmeno).press('Enter');
  const zalozit = okno.getByRole('button', { name: 'Založit návštěvu' });
  await expect(zalozit).toBeDisabled();
  await okno.getByRole('button', { name: /Žofie.*16\. 3\. 2019/ }).click();
  await expect(okno.getByText(/nar\. 16\. 3\. 2019/)).toBeVisible();
  await bezPresahu(okno);
  const post = page.waitForRequest('**/api/navstevy');
  await zalozit.click();
  const data = (await post).postDataJSON();
  expect(data).toMatchObject({ jmeno: 'Žofie', vek: '7', fhir_patient: dite.id, fhir_vyber: dite.fhir_vyber, vysetreni: 'ekg' });
  expect(JSON.stringify(data)).not.toMatch(/2019|narozeni/);
});

test('detail hospitalizovaného dítěte načte historii až na pokyn a odliší chybu od prázdného výsledku', async ({ page }) => {
  await sestra(page);
  // Jediná umělá vazba na nemocnici je ve snímku této stránky. Není zapsaná u simulovaného medvídka.
  const stav: Snapshot = await (await page.request.get('/api/stav')).json();
  const medvidek = stav.zarizeni.find((d) => d.id === id)!;
  medvidek.CHILD_NAME = dite.jmeno;
  medvidek.CHILD_AGE = '7';
  stav.navstevy = { [id]: {
    id: '00000000-0000-4000-8000-000000000001', zarizeni: id, nazev_zarizeni: medvidek.nazev,
    oddeleni: ODDELENI, umisteni: medvidek.umisteni, vysetreni: 'ekg', jazyk: 'cs', dite_jmeno: dite.jmeno,
    dite_vek: '7', zacatek: new Date().toISOString(), konec: null, faze_aktualni: null, casova_osa: [],
    strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false, fhir_patient: dite.id,
  } };
  await page.addInitScript((snapshot) => {
    window.EventSource = class extends EventTarget {
      static CLOSED = 2;
      constructor() {
        super();
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(snapshot) })));
      }
      close() {}
    } as unknown as typeof EventSource;
  }, stav);
  let cteni = 0;
  let profil = 0;
  await page.route('**/api/iris/historie', async (r) => {
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({ patient: dite.id, navsteva: stav.navstevy![id].id });
    if (++cteni === 1) return r.fulfill({ status: 502, json: { chyba: 'Údaje nelze ověřit.' } });
    return r.fulfill({ json: [] });
  });
  await page.route('**/api/iris/profil', (r) => { profil++; return r.fulfill({ status: 502, json: {} }); });
  await page.goto('/?zarizeni=' + id + '&tab=vysetreni');
  const otevrit = page.getByRole('button', { name: 'Zobrazit předchozí návštěvy' });
  await expect(otevrit).toBeVisible();
  expect(cteni).toBe(0);
  await otevrit.click();
  await expect(page.getByText('Údaje nelze ověřit.')).toBeVisible();
  const prazdny = page.getByText(/V systému nejsou dostupné/);
  await expect(prazdny).toHaveCount(0);
  await page.getByRole('button', { name: 'Načíst návštěvy znovu' }).click();
  await expect(prazdny).toBeVisible();
  expect(cteni).toBe(2);
  expect(profil).toBe(0);
  await page.getByRole('button', { name: 'Skrýt předchozí návštěvy' }).click();
  await expect(prazdny).toHaveCount(0);
});
