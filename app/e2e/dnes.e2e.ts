import { expect, test } from '@playwright/test';
import type { Snapshot } from '../src/shared/schema';
import type { Dnes } from '../src/shared/udalosti';
import { SESTRA, pripravit, prihlasitUI } from './pomocnici';

function prehled(stav: Snapshot, id: string, prvni: boolean): Dnes {
  const d = stav.zarizeni.find((z) => z.id === id)!;
  const den = stav.cas.slice(0, 10);
  return {
    den, pas: { deti: 1, celkovy_cas_s: 125, upozorneni: { nalehave: 0, dulezite: 0, info: 0 }, prumerna_odezva_ms: 740 },
    karty: [{
      zarizeni: id, navsteva: stav.navstevy![id].id, nazev: d.nazev, oddeleni: d.oddeleni, umisteni: d.umisteni,
      dite: { jmeno: d.CHILD_NAME, vek: d.CHILD_AGE, procedura: d.PROCEDURE },
      generovani_dostupne: true, generuje_se: false, repliky: 2, upozorneni: [],
      souhrn: {
        zarizeni: id, den, vygenerovano: stav.cas, model: 'test', nalada: 'klidná',
        souhrn: prvni ? 'Ema vyprávěla o vláčcích.' : 'Ema mluvila o výletu do lesa.',
        temata: [prvni ? 'Vláčky' : 'Lesní zvířata'], co_pomohlo: ['Povídání s Hugem'],
        dulezite_momenty: [{
          cas: stav.cas, uroven: 'info', text: 'Oblíbená hračka', citace: prvni ? 'Mám modrou mašinku.' : 'Mám plyšovou lišku.',
        }],
      },
    }],
  };
}

test('Dnes zruší čtení i obnovu při předání stejně pojmenovanému dítěti a zamčení', async ({ page }, info) => {
  const { medvidek: id } = await pripravit();
  await prihlasitUI(page, SESTRA);
  await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
  const url = '/api/zarizeni/' + id;
  const vydat = async (prvni: boolean) => {
    const r = await page.request.post(url + '/vydat', { data: { jmeno: 'Ema', vek: '7', vysetreni: 'odber', zacit: false } });
    expect(r.status(), await r.text()).toBe(200);
    return prehled(await (await page.request.get('/api/stav')).json(), id, prvni);
  };
  const vratit = (d: Dnes) => page.request.post(url + '/vratit', { data: { navsteva: d.karty[0].navsteva } });
  const prvni = await vydat(true);
  let aktualni = prvni;
  let odpoved = prvni;
  let vypadek = false;
  let pozdrzet = false;
  let pustit!: () => void;
  const cekani = new Promise<void>((resolve) => { pustit = resolve; });
  let cekaCteni = false;
  let cteniVyrizeno = false;
  let obnovaVyrizena = false;
  let blokovatPriZamceni = false;
  let dokoncitPriZamceni!: () => void;
  const zamceni = new Promise<void>((resolve) => { dokoncitPriZamceni = resolve; });
  const pozadavky: unknown[] = [];
  await page.route('**/api/dnes', async (route) => {
    if (vypadek) return route.abort();
    const json = odpoved;
    if (pozdrzet) {
      cekaCteni = true;
      await cekani;
      await route.fulfill({ json });
      cteniVyrizeno = true;
      return;
    }
    await route.fulfill({ json });
  });
  await page.route('**/api/dnes/' + id + '/pregenerovat', async (route) => {
    pozadavky.push(route.request().postDataJSON());
    if (pozadavky.length === 1) return route.fulfill({ status: 502, json: { chyba: 'Chyba služby.' } });
    if (blokovatPriZamceni) await zamceni;
    await cekani;
    await route.fulfill({ json: prvni.karty[0].souhrn });
    obnovaVyrizena = true;
  });
  const obnovit = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const tlacitko = page.getByRole('button', { name: /Vytvořit souhrn znovu/ });
  const puvodni = page.getByText(/vláčcích|modrou mašinku|Připravuji nový souhrn|se nepovedlo vytvořit/);
  const bezPresahu = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  };
  try {
    await page.goto('/dnes');
    await expect(page.getByText('Mám modrou mašinku.')).toBeVisible();
    await tlacitko.click();
    await expect(page.getByText('Nový souhrn se nepovedlo vytvořit.')).toBeVisible();
    await expect(tlacitko).toBeEnabled();
    await tlacitko.click();
    await expect(page.getByText(/Připravuji nový souhrn/)).toBeVisible();
    const cil = { navsteva: prvni.karty[0].navsteva };
    await expect.poll(() => pozadavky).toEqual([cil, cil]);
    pozdrzet = true;
    await obnovit();
    await expect.poll(() => cekaCteni).toBe(true);

    // Živé předání proběhne i při výpadku čtení přehledu. Jméno, věk i vyšetření zůstávají stejné.
    pozdrzet = false;
    vypadek = true;
    expect((await vratit(prvni)).ok()).toBe(true);
    aktualni = await vydat(false);
    expect(aktualni.karty[0].navsteva).not.toBe(cil.navsteva);
    await expect(page.getByText('Dnešní souhrn se nepodařilo načíst')).toBeVisible();
    await expect(puvodni).toHaveCount(0);
    vypadek = false;
    const znovu = page.getByRole('button', { name: 'Zkusit znovu' });
    await znovu.click();
    await expect(page.getByText(/Návštěva se mezitím změnila/)).toBeVisible();
    await expect(puvodni).toHaveCount(0);

    odpoved = aktualni;
    await znovu.click();
    await expect(page.getByText('Mám plyšovou lišku.')).toBeVisible();
    pustit();
    await expect.poll(() => cteniVyrizeno && obnovaVyrizena).toBe(true);
    await expect(tlacitko).toBeEnabled();
    await expect(puvodni).toHaveCount(0);

    // Odpověď POST sama návštěvu nenese. Zobrazit se smí jen obsah z nového GET.
    odpoved.karty[0].souhrn!.souhrn = 'Ema vyprávěla o výletu do lesa a o lišce.';
    await tlacitko.click();
    await expect(page.getByText('Ema vyprávěla o výletu do lesa a o lišce.')).toBeVisible();
    expect(pozadavky[2]).toEqual({ navsteva: aktualni.karty[0].navsteva });
    await expect(puvodni).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.evaluate(() => document.fonts.ready.then(() => window.scrollTo(0, 0)));
    await bezPresahu();
    await page.screenshot({ path: info.outputPath('dnes.png'), fullPage: true });

    odpoved.karty[0].generovani_dostupne = false;
    await obnovit();
    await expect(page.getByText('Automatické souhrny nejsou dostupné')).toBeVisible();
    await expect(tlacitko).toBeDisabled();
    await page.setViewportSize({ width: 320, height: 640 });
    await bezPresahu();
    await page.getByRole('article').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 72));
    await expect(page.getByText('Automatické souhrny nejsou dostupné')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('dnes-uzke.png') });
    await page.setViewportSize({ width: 1180, height: 820 });
    odpoved.karty[0].generovani_dostupne = true;
    await obnovit();
    await expect(tlacitko).toBeEnabled();
    blokovatPriZamceni = true;
    await tlacitko.click();
    await expect.poll(() => pozadavky.length).toBe(4);
    await page.getByRole('button', { name: SESTRA.jmeno }).click();
    await page.getByRole('menuitem', { name: 'Zamknout obrazovku' }).click();
    const zamek = page.getByRole('dialog', { name: 'Obrazovka je zamčená' });
    await expect(zamek).toBeVisible();
    dokoncitPriZamceni();
    await expect(page.getByText(/Ema|plyšovou lišku/)).toHaveCount(0);
    await zamek.getByLabel('Heslo', { exact: true }).fill(SESTRA.heslo);
    await zamek.getByRole('button', { name: 'Odemknout', exact: true }).click();
    await expect(zamek).toBeHidden();
    await expect(page.getByText('Mám plyšovou lišku.')).toBeVisible();
    await expect(puvodni).toHaveCount(0);
  } finally {
    pustit();
    dokoncitPriZamceni();
    await vratit(aktualni);
  }
});
