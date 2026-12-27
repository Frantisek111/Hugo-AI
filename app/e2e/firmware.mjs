/** Centrum v produkčním režimu, dočasná instalace a WebSocket klient. Žádné skutečné zařízení. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as cekat } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { spustit } from './spustit-centrum.mjs';

const testovaciHeslo = 'Ukazkove-heslo-99';

async function vyckat(podminka) {
  for (let i = 0; i < 80; i++) {
    const stav = await podminka();
    if (stav) return stav;
    await cekat(40);
  }
  assert.fail('Vypršel čas čekání na stav zkušebního medvídka.');
}

async function prihlasit(server) {
  assert.equal(server.kod, null, server.log());
  const heslo = testovaciHeslo;
  const prvni = await fetch(server.api + '/api/ucet/prvni-spravce', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jmeno: 'Správa testu', osobni_cislo: 'ukazka', heslo, heslo2: heslo }),
  });
  assert.equal(prvni.status, 200);
  const cookie = prvni.headers.get('set-cookie').split(';')[0];
  return async (cesta, telo, kod = 200) => {
    const binarni = Buffer.isBuffer(telo);
    const r = await fetch(server.api + '/api/' + cesta, {
      method: telo ? 'POST' : 'GET', signal: AbortSignal.timeout(10_000),
      headers: { cookie, ...(binarni ? { 'Content-Type': 'application/octet-stream', 'X-Nazev-Souboru': 'Hugo-2.4.0.bin' }
        : telo ? { 'Content-Type': 'application/json' } : {}) },
      body: binarni ? telo : telo ? JSON.stringify(telo) : undefined,
    });
    assert.equal(r.status, kod, cesta + ' – neočekávaná odpověď Centra');
    return r.json();
  };
}

/** Pro ověření sestaveného webu nevyměňujeme žádnou odpověď ani proud událostí. */
async function potvrditVProhlizeci(server, cil, data, stahnout) {
  const { chromium, expect } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, locale: 'cs-CZ' });
    page.setDefaultTimeout(9000);
    await page.goto(server.api);
    await page.getByLabel(/osobní číslo/i).fill('ukazka');
    await page.getByLabel('Heslo', { exact: true }).fill(testovaciHeslo);
    await page.getByRole('button', { name: /přihlásit/i }).click();
    await expect(page.getByRole('heading', { name: 'Medvídci', level: 1 })).toBeVisible();
    await page.goto(server.api + '/nastaveni#s-firmware-ota');
    const sekce = page.getByRole('region', { name: 'Firmware', exact: true });
    await sekce.locator('input[type=file]').setInputFiles({ name: cil.soubor, mimeType: 'application/octet-stream', buffer: data });
    await expect(sekce.getByRole('radio')).toBeChecked();
    await sekce.getByRole('button', { name: 'Aktualizovat – Medvídek Bruno' }).click();
    const okno = page.getByRole('dialog');
    await expect(okno).toContainText(cil.sha256);
    await expect(okno).toContainText(cil.mac);
    const odeslat = okno.getByRole('button', { name: 'Odeslat příkaz' });
    await expect(odeslat).toBeEnabled();
    assert.equal((await stahnout()).status, 404);
    await page.screenshot({ path: 'e2e/vysledky/firmware-kontrola.png', animations: 'disabled' });
    const odpoved = page.waitForResponse((r) => r.url().endsWith('/ota') && r.request().method() === 'POST');
    await odeslat.click();
    const r = await odpoved;
    assert.deepEqual(r.request().postDataJSON(), cil);
    assert.equal(r.status(), 200);
    await expect(okno).toContainText('Potvrzené příkazy (1/1)');
    await expect(okno).toContainText('Instalaci ověřte po novém připojení');
    await okno.getByRole('button', { name: 'Zavřít' }).click();
    await expect(sekce.getByRole('button', { name: 'Aktualizovat – Medvídek Bruno' })).toBeDisabled();
  } finally { await browser.close(); }
}

test('samotná brána ve výchozím stavu nezpřístupní firmware ani správci', { timeout: 55_000 }, async (t) => {
  const server = await spustit(t);
  const volat = await prihlasit(server);
  assert.deepEqual(await volat('firmware/prehled'), { povoleno: false, soubory: [] });
  assert.match((await volat('firmware', Buffer.from([0xe9]), 403)).chyba, /vypnuté/);
  assert.equal((await fetch(server.brana + '/ota/Hugo-2.4.0.bin')).status, 404);
});

test('při údržbě jen vybraný medvídek stáhne ukázková data a po novém spojení ho lze zase vydat', { timeout: 65_000 }, async (t) => {
  const server = await spustit(t, { HUGO_OTA: '1' });
  const volat = await prihlasit(server);
  assert.deepEqual(await volat('firmware/prehled'), { povoleno: true, soubory: [] });
  const soubor = 'Hugo-2.4.0.bin';
  const data = Buffer.alloc(15_000, 0xe9); // pouze zkušební bajty
  const sha256 = createHash('sha256').update(data).digest('hex');
  const mac = '02:00:00:00:01:F0';
  const prikazy = [];
  let token = '';
  async function pripojit(fw) {
    const ws = new WebSocket(server.brana.replace('http:', 'ws:') + '/ws/zarizeni', { handshakeTimeout: 5000 });
    t.after(() => ws.terminate());
    const poslat = (z) => ws.send(JSON.stringify(z));
    await once(ws, 'open');
    ws.on('message', (raw) => {
      const z = JSON.parse(String(raw));
      if (z.typ === 'sparovano') token = z.token;
      if (z.typ === 'sparovano' || z.typ === 'vitej') poslat({ typ: 'stav', stav: 'klid', v_rozhovoru: false, fw });
      if (z.typ === 'prikaz') {
        prikazy.push(z);
        poslat({ typ: 'ack', id: z.id, ok: true });
      }
    });
    poslat({ typ: 'hello', mac, id: '', token, fw, ip: '127.0.0.1', rssi: -30 });
    return ws;
  }
  const prvni = await pripojit('2.3.0');
  const oddeleni = (await volat('stav')).nastaveni.oddeleni[0];
  const zadost = await vyckat(async () => (await volat('stav')).cekajiciNaParovani.find((c) => c.mac === mac));
  const { id, nazev, umisteni } = await volat('parovani', {
    mac, puvodni_mac: '', ceka_od: zadost.od, nazev: 'Medvídek Bruno', oddeleni, umisteni: 'Přípravna',
  });
  const cesta = 'zarizeni/' + id + '/';
  const klid = () => vyckat(async () => (await volat('stav')).spojeni[id]?.ota_revize);
  const ota_revize = await klid();
  assert.ok(token);
  const stahnout = async () => fetch(server.brana + '/ota/Hugo-2.4.0.bin', { headers: { 'X-Hugo-Token': token } });
  const cil = { mac, ota_revize, soubor, sha256 };
  const vydani = { jmeno: 'Ema', vek: '6', vysetreni: 'odber', zacit: false, cil: { mac, oddeleni, nazev, umisteni } };
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    const tep = setInterval(() => prvni.send(JSON.stringify({ typ: 'stav', stav: 'klid', v_rozhovoru: false, fw: '2.3.0' })), 5000);
    try { await potvrditVProhlizeci(server, cil, data, stahnout); }
    finally { clearInterval(tep); }
  } else {
    assert.equal((await volat('firmware', data, 201)).sha256, sha256);
    assert.equal((await stahnout()).status, 404);
    assert.equal((await volat(cesta + 'ota', cil)).ok, true);
  }
  assert.equal(prikazy[0].url, server.brana + '/ota/Hugo-2.4.0.bin');
  assert.equal((await volat('stav')).spojeni[id].nepotvrzeno, 'ota');
  const predVydanim = (await volat('stav')).revize_vraceni[id];
  await volat(cesta + 'vratit', { navsteva: null, revize_vraceni: predVydanim }, 409);
  await volat(cesta + 'vydat', vydani, 409);
  const r = await stahnout();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.ok(data.equals(Buffer.from(await r.arrayBuffer())));
  assert.equal((await stahnout()).status, 404);
  prvni.send(JSON.stringify({ typ: 'ota', ok: true, zprava: 'Zkušební soubor stažen' }));
  await vyckat(async () => (await volat('stav')).spojeni[id]?.ota?.ok);
  await volat(cesta + 'vydat', vydani, 409);
  prvni.close();
  await once(prvni, 'close');
  await pripojit('2.4.0');
  const novaRevize = await klid();
  assert.notEqual(novaRevize, ota_revize);
  await volat(cesta + 'ota', cil, 409);
  await volat(cesta + 'vydat', { ...vydani, cil: { mac, oddeleni } }, 400);
  for (const zmena of [{ umisteni: 'Pokoj 7' }, { nazev: 'Medvídek Eda' }]) {
    await volat(cesta + 'vydat', { ...vydani, cil: { ...vydani.cil, ...zmena } }, 409);
  }
  assert.ok(!(await volat('stav')).navstevy?.[id]);
  assert.deepEqual(prikazy.map((p) => p.prikaz), ['ota']);
  assert.equal((await volat(cesta + 'vydat', { ...vydani, umisteni: 'Pokoj 3' })).odlozeno, false);
  await volat(cesta + 'ota', { ...cil, ota_revize: novaRevize }, 409);
  const kontrola = await volat('stav');
  assert.equal(kontrola.navstevy[id].umisteni, 'Pokoj 3');
  const navsteva = kontrola.navstevy[id].id;
  const revize_vraceni = kontrola.revize_vraceni[id];
  assert.match(revize_vraceni, /^[a-f0-9]{64}$/);
  await volat(cesta + 'vratit', { navsteva }, 409);
  await volat(cesta + 'vratit', { navsteva, revize_vraceni: predVydanim }, 409);
  assert.equal((await volat('stav')).navstevy[id].id, navsteva);
  assert.equal((await volat(cesta + 'vratit', { navsteva, revize_vraceni })).odlozeno, false);
  assert.deepEqual(prikazy.map((p) => p.prikaz), ['ota', 'vydat', 'vratit']);
  assert.ok(!Object.hasOwn(prikazy[1], 'cil'));
  assert.ok(!Object.hasOwn(prikazy[2], 'revize_vraceni'));
  assert.ok(!server.log().includes(token));
});
