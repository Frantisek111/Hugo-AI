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
import { requireSpravce } from '../ucty/pristup.js';
import { diagnostikaRoutes } from '../routes/diagnostika.js';
import { dnesRoutes } from '../routes/dnes.js';
import { firmwareRoutes, otaBrana } from '../routes/firmware.js';
import { parovaniRoutes } from '../routes/parovani.js';
import { publishSse, requireLocalRequest, sendApiError } from '../routes/stav.js';
import { getSecret } from '../secrets.js';
import { zaznamenej, zaznamenejUpozorneni } from '../statistiky.js';
import { registrovatNavstevy } from '../vysetreni/hooks.js';
import { navstevyRoutes } from '../vysetreni/routes.js';
import { vytvoritIris } from '../iris/index.js';
import { vytvoritRodice } from '../rodic/index.js';
import { jeCestaDomov, vytvoritDomov } from '../domov/index.js';
import { nastavitSmerovani } from '../domov/smerovani.js';
import { getDevice, getSettings, notifyChange, onChange, pridatFakt, storage } from '../storage/index.js';
import { vytvorFazi2 } from './faze2.js';
import { registerFaze2 } from './hooks.js';
import type { Jadro } from './jadro.js';

const jadro: Jadro = {
  getDevice, getSettings, pridatFakt, notifyChange, onChange, publishSse, appendHistory, getSecret,
  seznamZarizeni: () => storage.getSnapshot().zarizeni,
  pridejZarizeni: (zadani) => storage.add(zadani),
  upravZarizeni: (id, zmena) => storage.patch(id, zmena),
  smazatPamet: (id) => { if (getDevice(id)) storage.patch(id, { pamet: [] }); },
};

/** volat před app.listen() */
export async function spustitFazi2(app: FastifyInstance): Promise<void> {
  const f2 = vytvorFazi2({ dataDir: DATA_DIR, jadro });
  f2.registrujDalsi({ zaznamenej, zaznamenejUpozorneni, onRozhovorKonec, zrusSouhrn });
  const spravce = new SpravceSpojeni({ jadro, f2, soubor: path.join(DATA_DIR, 'parovani.json') });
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
  await app.register(dnesRoutes, { getUpozorneni: f2.getUpozorneni, nactiPrepis: (id) => f2.prepisy.nacti(id) });
  // FÁZE 7: InterSystems IRIS for Health (FHIR + vektory); bez IRIS jen nepersonalizuje
  // FÁZE 10: Hugo se učí z minulých rozhovorů (hodnocení → lekce → schválení → config lekce)
  const uceni = new Uceni({
    dataDir: DATA_DIR, aktivni: (id) => f2.navstevy.aktivni(id), aktivniVsechny: () => f2.navstevy.aktivniVsechny(),
    prepis: (id) => f2.prepisy.nacti(id), upozorneni: f2.getUpozorneni, idZarizeni: () => storage.getSnapshot().zarizeni.map((d) => d.id),
    spojeni: (id) => spravce.spojeni(id), posliConfig: (id, z) => spravce.posliConfig(id, z), apiKey: () => getSecret('ANTHROPIC_API_KEY'),
    doPameti: (z) => iris.doPameti(z),
  });
  registrovatUceni((id) => uceni.zachytit(id));
  const iris = vytvoritIris({
    dataDir: DATA_DIR, kniha: f2.navstevy, upozorneni: f2.getUpozorneni, zarizeni: getDevice, onChange,
    demoUceni: async () => { uceni.naplnitDemo(); await uceni.pregenerovat(); }, coNefungovalo: (p) => uceni.coNefungovalo(p),
  });
  onChange(() => { try { uceni.zmeneno(); } catch { /* další změna */ } });
  await app.register(async (mistni) => {
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
    await mistni.register(uceni.routes());
  });
  // FÁZE 9: rodiče (příprava doma, živé sledování); veřejně jen přes bránu / relay
  const rodice = vytvoritRodice({
    kniha: f2.navstevy, dataDir: DATA_DIR, upozorneni: f2.getUpozorneni, spojeni: (id) => spravce.spojeni(id),
    posliConfig: (id, zmeny) => spravce.posliConfig(id, zmeny),
    // RODIC_URL = veřejná adresa (Caddy / relay); bez ní adresa tohoto počítače v síti (rodič na stejné Wi-Fi)
    verejnaUrl: () => getSecret('RODIC_URL').trim() || `http://${[...adresyTohotoPocitace()][0] ?? 'localhost'}:${getSettings().brana.port}`,
  });
  onChange(() => rodice.sluzba.zmeneno());
  // HUGO DOMŮ: medvídek zapůjčený domů, rodič ho ovládá v aplikaci; upozornění jdou rodiči (naléhavé i sestrám)
  const domov = vytvoritDomov({
    dataDir: DATA_DIR, getDevice, upravZarizeni: (id, zmena) => storage.patch(id, zmena), spojeni: (id) => spravce.spojeni(id),
    najit: (id) => spravce.prikaz(id, { prikaz: 'najit' }), upozorneni: f2.getUpozorneni,
    vydany: (id) => Boolean(f2.navstevy.aktivni(id)),
    hlasy: () => {
      const s = getSettings();
      const vsechny = Object.entries(s.hlas_oddeleni).map(([oddeleni, h]) => ({ id: h.voice_id, nazev: `Hlas oddělení ${oddeleni}` }));
      return vsechny.filter((h, i) => h.id && vsechny.findIndex((x) => x.id === h.id) === i);
    },
    verejnaUrl: () => getSecret('RODIC_URL').trim() || `http://${[...adresyTohotoPocitace()][0] ?? 'localhost'}:${getSettings().brana.port}`,
  });
  nastavitSmerovani((u) => domov.sluzba.skrytSestre(u), (id) => domov.sluzba.jeDoma(id));
  let souladDomova: NodeJS.Timeout | null = null;
  onChange(() => {
    if (souladDomova) return;
    souladDomova = setTimeout(() => { souladDomova = null; try { domov.sluzba.soulad(); } catch { /* další změna */ } }, 300);
  });
  // strach a souhrn od medvídka doma → schránka rodiče (kniha návštěv je zpracuje jako dosud)
  const puvodniStrach = f2.navstevy.strach.bind(f2.navstevy);
  f2.navstevy.strach = (z, m, cas) => { try { domov.sluzba.strach(z.zarizeni, m.hodnota, m.kdy); } catch { /* rodič počká */ } return puvodniStrach(z, m, cas); };
  const puvodniSouhrn = f2.navstevy.souhrn.bind(f2.navstevy);
  f2.navstevy.souhrn = (z, m, cas) => { try { domov.sluzba.souhrn(z.zarizeni, m.text, m.strach_pred, m.strach_po); } catch { /* rodič počká */ } return puvodniSouhrn(z, m, cas); };
  // relay pro rodiče z internetu: odchozí tunel na VPS, žádné otevřené porty v nemocnici (RELAY_URL + RELAY_TOKEN v .env)
  for (const klic of ['RELAY_URL', 'RELAY_TOKEN'] as const) if (!process.env[klic] && getSecret(klic)) process.env[klic] = getSecret(klic);
  const zastavitRelay = spustitRelayKlient({
    http: (r) => (jeCestaDomov(r.metoda, r.cesta) ? domov.http(r) : rodice.handler.http(r)),
    wsOtevrit: (_id, token, ip, posli, zavri) => ({
      ...(domov.wsOtevrit(token, posli, zavri) ?? rodice.handler.wsOtevrit(token, ip, posli, zavri)), zprava: () => { /* rodič nic neposílá */ },
    }),
  });
  await app.register(async (mistni) => {
    mistni.addHook('onRequest', async (request) => requireLocalRequest(request));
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
    store: storage, link: spravce, slozka: FIRMWARE_SKLAD, portBrany: () => port,
    adresaProMedvidka: async (id) => spravce.adresaServeru(id) ?? lokalniIpPro(spravce.spojeni(id)?.ip ?? ''),
  });

  const zavirani: (() => unknown)[] = [() => spravce.zastavit(), () => iris.zastavit(), () => rodice.zastavit(), zastavitRelay];
  const brana = vytvorBranu({
    naSpojeni: (ws, ip, mistni) => spravce.prijmout(ws, ip, mistni),
    naRodice: (ws, token, ip) => { if (!domov.naWebSocket(ws, token)) rodice.naWebSocket(ws, token, ip); },
    pluginy: [otaBrana({ slozka: FIRMWARE_SKLAD, overToken: (token) => spravce.overToken(token) }), rodice.branaRoutes, domov.branaRoutes],
  });
  try {
    await brana.listen({ port, host: '0.0.0.0' });
    console.log(`Brána pro medvídky běží na portu ${port}`);
    zavirani.push(inzerovatMdns(port));
    try {
      zavirani.push((await spustitHledani({ portBrany: port })).zavrit);
    } catch (e) {
      console.error(`Hledání medvídků (UDP 47800) se nepodařilo spustit (${(e as NodeJS.ErrnoException).code ?? 'chyba'}).`);
    }
  } catch (e) {
    console.error(`Bránu pro medvídky se nepodařilo spustit na portu ${port} (${(e as NodeJS.ErrnoException).code ?? 'chyba'}). Aplikace běží dál bez ní.`);
  }

  zavirani.push(f2.spustit());
  app.addHook('onClose', async () => {
    for (const zavrit of zavirani.reverse()) await zavrit();
    await brana.close();
  });
}
