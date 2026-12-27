/** Spuštění fáze 2 a spojení s medvídky nad skutečným jádrem: háčky, místní cesty, brána, hledání a časovače. */
import { Uceni } from '../uceni/index.js';
import { registrovatUceni } from '../uceni/hooks.js';
import { spustitRelayKlient } from '../rodic/relay-klient.js';
import { adresyTohotoPocitace } from '../mobil.js';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { onRozhovorKonec, zrusSouhrn } from '../ai/souhrn.js';
import { vytvorBranu } from '../brana.js';
import { appendHistory } from '../history.js';
import { registerLink } from '../link/index.js';
import { inzerovatMdns } from '../link/mdns.js';
import { SpravceSpojeni } from '../link/spravce.js';
import { lokalniIpPro, spustitHledani } from '../link/udp.js';
import { DATA_DIR, FIRMWARE_SKLAD } from '../paths.js';
import { requireSpravce, sluzbaUctu } from '../ucty/pristup.js';
import { diagnostikaRoutes } from '../routes/diagnostika.js';
import { dnesRoutes } from '../routes/dnes.js';
import { firmwareRoutes, otaBrana } from '../routes/firmware.js';
import { parovaniRoutes } from '../routes/parovani.js';
import { publishSse, requireLocalRequest, sendApiError } from '../routes/stav.js';
import { getSecret, readSecrets } from '../secrets.js';
import { adresaRodicu, ChybaProvozu, demoPovoleno, jenMistniBrana, povolenaOta, produkce } from '../podminky.js';
import { zaznamenej, zaznamenejUpozorneni } from '../statistiky.js';
import { registrovatNavstevy } from '../vysetreni/hooks.js';
import { navstevyRoutes } from '../vysetreni/routes.js';
import { vytvoritIris } from '../iris/index.js';
import { nactiIrisConfig, overitOddeleniIris } from '../iris/config.js';
import { vytvoritRodice } from '../rodic/index.js';
import { VOICE_ID_VZOR } from '../../shared/hlas.js';
import { jeCestaDomov, vytvoritDomov } from '../domov/index.js';
import { chranitZarizeni } from '../domov/pristup.js';
import { getDevice, getSettings, notifyChange, onChange, pridatFakt, storage, StorageError } from '../storage/index.js';
import { vytvorFazi2 } from './faze2.js';
import { registerFaze2 } from './hooks.js';
import type { Jadro } from './jadro.js';

const jadro: Jadro = {
  getDevice, getSettings, pridatFakt, notifyChange, onChange, publishSse, appendHistory, getSecret,
  seznamZarizeni: () => storage.getSnapshot().zarizeni,
  pridejZarizeni: (zadani) => {
    storage.reload();
    if (!getSettings().oddeleni.includes(zadani.oddeleni)) throw new StorageError(409, 'Vyberte oddělení z aktuálního seznamu.');
    return storage.add(zadani);
  },
  upravZarizeni: (id, zmena) => storage.patch(id, zmena),
  smazatPamet: (id) => { if (getDevice(id)) storage.patch(id, { pamet: [] }); },
};

/** volat před app.listen() */
export async function spustitFazi2(app: FastifyInstance) {
  const env = readSecrets();
  const ota = povolenaOta(env);
  const rodicUrl = adresaRodicu(env);
  const irisConfig = nactiIrisConfig(env);
  overitOddeleniIris(irisConfig, getSettings().oddeleni);
  let tunelPripojen = false;
  const primo = !produkce();
  const jenMistne = jenMistniBrana(env);
  const f2 = vytvorFazi2({ dataDir: DATA_DIR, jadro });
  // Stejný medvídek může postupně sloužit doma i na oddělení. Události rodiny nepatří k nové návštěvě.
  const nemocnicniUpozorneni = () => f2.getUpozorneni().filter((u) => !u.domov && !u.predchozi);
  f2.registrujDalsi({ zaznamenej, zaznamenejUpozorneni, onRozhovorKonec, zrusSouhrn });
  const verejnaUrl = () => rodicUrl || (primo
    ? `http://${jenMistne ? '127.0.0.1' : [...adresyTohotoPocitace()][0] ?? 'localhost'}:${getSettings().brana.port}` : '');
  const domov = vytvoritDomov({
    dataDir: DATA_DIR, getDevice, verejnaUrl,
    zarizeniProPredani: (id) => {
      storage.reload();
      if (storage.getSnapshot().chybySouboru.length) throw new StorageError(409, 'Před předáním opravte chyby v nastavení Centra.');
      // Přehled oddělení zapůjčeného medvídka skrývá. MAC musí přijít přímo z knihy párování.
      const d = getDevice(id);
      return d && spravce.overlay([d])[0];
    },
    tunelPripojen: primo ? undefined : () => tunelPripojen,
    oddeleni: () => getSettings().oddeleni,
    hlasy: () => getSettings().hlasy.filter(({ id }) => VOICE_ID_VZOR.test(id)).map(({ id, nazev }) => ({ id, nazev })),
    spojeni: (id) => spravce.spojeni(id),
    najit: (id) => spravce.prikaz(id, { prikaz: 'najit' }),
    vydany: (id) => Boolean(f2.navstevy.aktivni(id)),
    vycistit: async (id) => {
      if (!(await spravce.prikaz(id, { prikaz: 'vratit' })).ok) return false;
      spravce.zapomenoutRozhovor(id);
      await f2.hooks.noveDite(id);
      return true;
    },
    zmena: notifyChange,
    nalehave: (d, cas) => f2.upozorneni.nahlasit({
      domov: true, zarizeni: d.id, nazev_zarizeni: d.nazev, oddeleni: d.oddeleni, umisteni: 'Doma', cas,
      uroven: 'nalehave', popis: 'Naléhavé upozornění ze zápůjčky domů', citace: '', zdroj: 'medvidek', volat: true,
    }),
  });
  chranitZarizeni(app, (id) => domov.sluzba.rezervovano(id));
  const spravce: SpravceSpojeni = new SpravceSpojeni({
    jadro, f2, soubor: path.join(DATA_DIR, 'parovani.json'), domov: domov.sluzba,
    predAktualizaci: ota ? () => {
      storage.reload();
      if (storage.getSnapshot().chybySouboru.length) throw new StorageError(409, 'Před aktualizací opravte chyby v nastavení Centra.');
    } : undefined,
  });
  const odhlasitDomov = onChange(() => domov.sluzba.zmeneno());
  const odhlasitOddeleni = storage.hlidatOddeleni({
    oddeleniIris: irisConfig.zapnuto ? irisConfig.oddeleni : undefined,
    personal: () => {
      const ucty = sluzbaUctu();
      return ucty && !ucty.uloziste.poskozeno ? ucty.seznam() : undefined;
    },
    domov: () => domov.sluzba.ucty.seznam(),
    navstevy: () => [...f2.navstevy.vse('ceka'), ...Object.values(f2.navstevy.aktivniVsechny())],
  });
  registerLink(spravce);
  registerFaze2(spravce.hacky(f2.hooks));
  registrovatNavstevy(f2.navstevy);

  await app.register(async (mistni) => {
    // přepisy, upozornění a párování jen pro místní aplikaci (i proti cizí stránce přes DNS rebinding)
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
    await mistni.register(f2.routes);
    await mistni.register(async (parovani) => {
      parovani.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
      await parovani.register(parovaniRoutes, { spravce, pristup: requireSpravce });
    });
  });
  await app.register(navstevyRoutes, { kniha: f2.navstevy, oddeleniZarizeni: (id) => getDevice(id)?.oddeleni });
  await app.register(dnesRoutes, {
    getUpozorneni: nemocnicniUpozorneni, nactiPrepis: (id) => f2.prepisy.nacti(id),
    odPrevzeti: (id) => f2.zive.casNovehoDitete(id), rezervovano: (id) => domov.sluzba.rezervovano(id),
  });
  // FÁZE 7: InterSystems IRIS for Health (FHIR + vektory); bez IRIS jen nepersonalizuje
  // FÁZE 10: Hugo se učí z minulých rozhovorů (hodnocení → lekce → schválení → config lekce)
  const uceni = new Uceni({
    dataDir: DATA_DIR, aktivni: (id) => f2.navstevy.aktivni(id), aktivniVsechny: () => f2.navstevy.aktivniVsechny(),
    prepis: (id) => f2.prepisy.nacti(id), upozorneni: nemocnicniUpozorneni, idZarizeni: () => storage.getSnapshot().zarizeni.map((d) => d.id),
    spojeni: (id) => spravce.spojeni(id), posliConfig: (id, z) => spravce.posliConfig(id, z), apiKey: () => getSecret('ANTHROPIC_API_KEY'),
  });
  registrovatUceni((id) => uceni.zachytit(id));
  const iris = vytvoritIris({
    dataDir: DATA_DIR, kniha: f2.navstevy, upozorneni: nemocnicniUpozorneni, zarizeni: getDevice, onChange,
    demoUceni: async () => { uceni.naplnitDemo(); await uceni.pregenerovat(); },
  }, irisConfig);
  const odhlasitUceni = onChange(() => { try { uceni.zmeneno(); } catch { /* další změna */ } });
  await app.register(async (mistni) => {
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
    await mistni.register(uceni.routes());
  });
  // FÁZE 9: rodiče (příprava doma, živé sledování); veřejně jen přes bránu / relay
  const rodice = vytvoritRodice({
    vyberPacienta: iris.vyberPacienta,
    oddeleni: () => getSettings().oddeleni, zmena: notifyChange,
    kniha: f2.navstevy, dataDir: DATA_DIR, upozorneni: nemocnicniUpozorneni, spojeni: (id) => spravce.spojeni(id),
    posliConfig: (id, zmeny) => spravce.posliConfig(id, zmeny),
    // V produkci je bez veřejné adresy vydávání pozvánek vypnuté.
    verejnaUrl,
  });
  const odhlasitRodice = onChange(() => rodice.sluzba.zmeneno());
  // relay pro rodiče z internetu: odchozí tunel na VPS, žádné otevřené porty v nemocnici (RELAY_URL + RELAY_TOKEN v .env)
  for (const klic of ['RELAY_URL', 'RELAY_TOKEN'] as const) process.env[klic] = env[klic] ?? '';
  const zastavitRelay = spustitRelayKlient({
    spojeni: (pripojen) => { tunelPripojen = pripojen; },
    http: (r) => jeCestaDomov(r.metoda, r.cesta) ? domov.http(r) : rodice.handler.http(r),
    wsOtevrit: (_id, token, ip, posli, zavri) => ({
      ...(domov.wsOtevrit(token, posli, zavri) ?? rodice.handler.wsOtevrit(token, ip, posli, zavri)),
      zprava: () => { /* rodič nic neposílá */ },
    }),
  });
  await app.register(async (mistni) => {
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
    // Skript ukázky nikdy nevytváří záznamy v běžném Centru, ani na produkčním počítači správce.
    if (demoPovoleno(env) && jenMistne && !env.RELAY_URL && !env.RELAY_TOKEN
        && (!env.IRIS_ENABLED || env.IRIS_ENABLED === '0') && verejnaUrl() === 'http://127.0.0.1:' + getSettings().brana.port) {
      const port = getSettings().brana.port;
      mistni.get('/api/ukazka/rodic', { onRequest: requireSpravce }, async () => ({ port }));
    }
    await mistni.register(rodice.sestraRoutes);
    await mistni.register(domov.sestraRoutes);
  });
  await app.register(async (mistni) => {
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
    await mistni.register(iris.routes);
  });

  const { port } = getSettings().brana;
  await app.register(diagnostikaRoutes, {
    store: storage, link: spravce, nactiPrepis: (id) => f2.prepisy.nacti(id),
    naposledy: (id) => { const d = getDevice(id); return d ? spravce.overlay([d])[0].posledni_aktivita : ''; },
  });
  await app.register(firmwareRoutes, {
    predani: spravce.firmware, slozka: FIRMWARE_SKLAD, portBrany: () => port,
    adresaProMedvidka: async (id) => spravce.adresaServeru(id) ?? lokalniIpPro(spravce.spojeni(id)?.ip ?? ''),
  });

  const zavirani: (() => unknown)[] = [
    () => spravce.zastavit(), () => iris.zastavit(), () => rodice.zastavit(), () => domov.sluzba.zastavit(),
    odhlasitUceni, odhlasitRodice, odhlasitDomov, odhlasitOddeleni, zastavitRelay,
  ];
  const brana = vytvorBranu({
    naSpojeni: (ws, ip, mistni) => spravce.prijmout(ws, ip, mistni),
    naRodice: primo ? (ws, token, ip) => { if (!domov.naWebSocket(ws, token)) rodice.naWebSocket(ws, token, ip); } : undefined,
    pluginy: [
      otaBrana({ slozka: FIRMWARE_SKLAD, predani: spravce.firmware, overToken: (token) => spravce.overToken(token) }),
      ...(primo ? [rodice.branaRoutes, domov.branaRoutes] : []),
    ],
  });
  try {
    await brana.listen({ port, host: jenMistne ? '127.0.0.1' : '0.0.0.0' });
    console.log(`Brána pro medvídky běží na portu ${port} ${jenMistne ? 'jen na tomto počítači' : 'v místní síti'}.`);
    if (!jenMistne) {
      zavirani.push(inzerovatMdns(port));
      try {
        zavirani.push((await spustitHledani({ portBrany: port })).zavrit);
      } catch (e) {
        console.error(`Hledání medvídků (UDP 47800) se nepodařilo spustit (${(e as NodeJS.ErrnoException).code ?? 'chyba'}).`);
      }
    }
  } catch (e) {
    if (produkce()) throw new ChybaProvozu(`Bránu pro medvídky se nepodařilo spustit na portu ${port}. Zkontrolujte port a restartujte Centrum.`);
    console.error(`Bránu pro medvídky se nepodařilo spustit na portu ${port} (${(e as NodeJS.ErrnoException).code ?? 'chyba'}). Aplikace běží dál bez ní.`);
  }

  zavirani.push(f2.spustit());
  app.addHook('onClose', async () => {
    for (const zavrit of zavirani.reverse()) await zavrit();
    await brana.close();
  });
  return { vyberPacienta: iris.vyberPacienta };
}
