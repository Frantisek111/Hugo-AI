/**
 * Jedna připojená návštěva, jedna sada časovačů, jeden token. Po změně návštěvy
 * nesmí ani opožděný snímek, ani původní WebSocket měnit nový stav.
 */
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { jeObjekt, jeVysetreni, precistNavstevu } from '../store/obnova';
import { dataPripravy, odemknoutStatecny, oznacitZNemocnice, ziskat, zmenit } from '../store/store';
import * as api from './api';
import { poUdalosti, prazdnyPohled, precistSnimek, precistUdalost, type Pohled } from './snapshot';

export type { Udalost } from './snapshot';

export interface Zive extends Pohled {
  spojeni: 'ne' | 'pripojuji' | 'ano' | 'obnovuji';
  aktualni: number | null;
  odesilam: boolean;
  pozdniZmena: boolean;
  chyba: 'vyprselo' | 'uloziste' | null;
}

const zacatek = (): Zive => ({
  ...prazdnyPohled(), spojeni: 'ne', aktualni: null, odesilam: false, pozdniZmena: false, chyba: null,
});
let zive = zacatek();
const posluchaci = new Set<() => void>();
function nastavit(z: Partial<Zive>) {
  zive = { ...zive, ...z };
  posluchaci.forEach((p) => p());
}

export const stavNavstevy = () => zive;
export function useZive<T>(vyber: (z: Zive) => T): T {
  return useSyncExternalStore(
    (p) => {
      posluchaci.add(p);
      return () => { posluchaci.delete(p); };
    },
    () => vyber(zive),
  );
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

async function povolitOznameni() {
  try {
    const s = await Notifications.getPermissionsAsync();
    if (!s.granted && s.canAskAgain) await Notifications.requestPermissionsAsync();
  } catch {
    // Aplikace funguje i bez oprávnění.
  }
}

function upozornit(hotovo: boolean) {
  if (AppState.currentState === 'active') return;
  void Notifications.scheduleNotificationAsync({
    content: {
      title: 'HUGO pro rodiče',
      body: hotovo ? 'Návštěva skončila. Podrobnosti najdete v aplikaci.' : 'V aplikaci je nová zpráva z návštěvy.',
    },
    trigger: null,
  }).catch(() => {});
}

type Casovac = ReturnType<typeof setTimeout>;
interface Relace {
  server: string;
  vysetreni: string;
  token: string | null;
  ctrl: AbortController;
  ws: WebSocket | null;
  pokus: number;
  revize: number;
  overeno: boolean;
  otviram: boolean;
  dalsi?: Casovac;
  kontrola?: Casovac;
  opakovani?: ReturnType<typeof setInterval>;
  odber?: { remove: () => void };
  odesilani?: AbortController;
}

const ODSTUPY = [1000, 2000, 5000, 10000];
let relace: Relace | null = null;
let parovani: AbortController | null = null;
let poradi = 0;
const novaVazba = () => `${Date.now()}-${++poradi}`;
const konec = (e: unknown) => e instanceof api.ApiChyba && [401, 404, 409, 410].includes(e.status);

function ukoncitSocket(r: Relace) {
  clearTimeout(r.kontrola);
  const stary = r.ws;
  r.ws = null;
  stary?.close();
}

export function zastavit() {
  zrusitParovani();
  clearTimeout(demoCasovac);
  const r = relace;
  relace = null;
  if (!r) return;
  r.ctrl.abort();
  r.odesilani?.abort();
  r.odber?.remove();
  clearTimeout(r.dalsi);
  clearInterval(r.opakovani);
  ukoncitSocket(r);
}

export function zrusitParovani() {
  parovani?.abort();
  parovani = null;
}

const bezNavstevy = {
  server: '', vazba: null, sdileni: false, fronta: null, navsteva: null, demo: false,
};

export async function odpojit(vyprselo = false): Promise<boolean> {
  zastavit();
  nastavit({ ...zacatek(), chyba: vyprselo ? 'vyprselo' : null });
  zmenit(() => bezNavstevy);
  try {
    await api.pristup.smazat();
    return true;
  } catch {
    if (!ziskat().navsteva && !parovani) nastavit({ chyba: 'uloziste' });
    return false;
  }
}

export async function pripojitKodem(adresa: string, zadanyKod: string) {
  const server = api.adresaCentra(adresa);
  if (!server) throw new api.ApiChyba(-1, 'Zkontrolujte adresu centra. Použijte HTTPS.');
  if (AppState.currentState !== 'active') return;
  const kod = api.kodProSpojeni(zadanyKod);
  zastavit();
  const pokus = new AbortController();
  parovani = pokus;
  // Pozdní odpověď po zhasnutí telefonu nesmí připojit ani uložit novou návštěvu.
  const odber = AppState.addEventListener('change', (stav) => {
    if (stav !== 'active' && parovani === pokus) zrusitParovani();
  });
  nastavit(zacatek());
  try {
    if (ziskat().navsteva) {
      zmenit(() => bezNavstevy);
      await api.pristup.smazat();
    }
    if (pokus.signal.aborted) return;
    const r = await api.pripojit(server, kod, pokus.signal);
    if (pokus.signal.aborted) return;
    const vazba = novaVazba();
    await api.pristup.ulozit(r.token, server, vazba, pokus.signal);
    if (pokus.signal.aborted) return;
    const v = r.navsteva.vysetreni;
    parovani = null;
    zmenit(() => ({
      ...bezNavstevy, server, vazba, navsteva: r.navsteva, vysetreni: jeVysetreni(v) ? v : null,
    }));
    void povolitOznameni();
    spustit();
    return true;
  } catch (e) {
    if (!pokus.signal.aborted) throw e;
  } finally {
    odber.remove();
    if (parovani === pokus) parovani = null;
  }
}

function pouzit(r: Relace, pohled: Pohled, snimek?: unknown) {
  r.revize++;
  const n = precistNavstevu(snimek);
  const ulozena = ziskat().navsteva;
  if (n && n.vysetreni === r.vysetreni && (n.jmeno !== ulozena?.jmeno || n.cas !== ulozena?.cas)) {
    zmenit(() => ({ navsteva: n }));
  }
  nastavit({ ...pohled, ...(zive.pozdniZmena ? { stav: 'hotovo', krok: 'hotovo' } : {}), aktualni: Date.now(), chyba: null });
  const v = r.vysetreni;
  if (jeVysetreni(v)) {
    for (const k of pohled.pripraveno) oznacitZNemocnice(v, k);
  }
  if (pohled.stav === 'hotovo') {
    if (ziskat().sdileni) zastavitSdileni();
    odemknoutStatecny();
  }
}

/** Novější živá událost má přednost před dříve vyžádaným snímkem. */
async function obnovitSnimek(r: Relace) {
  if (!r.token) return false;
  const revize = ++r.revize;
  try {
    const data = await api.navsteva(r.server, r.token, r.ctrl.signal);
    if (relace !== r || r.revize !== revize) return false;
    if (jeObjekt(data) && data.stav === 'uzavreno') {
      void odpojit(true);
      return false;
    }
    const snimek = precistSnimek(data, r.vysetreni);
    if (!snimek) return false;
    pouzit(r, snimek, data);
    return true;
  } catch (e) {
    if (relace === r && konec(e)) void odpojit(true);
    return false;
  }
}

function naplanovat(r: Relace) {
  if (relace !== r || r.dalsi) return;
  nastavit({ spojeni: 'obnovuji' });
  r.dalsi = setTimeout(() => {
    r.dalsi = undefined;
    void otevrit(r);
  }, ODSTUPY[Math.min(r.pokus++, ODSTUPY.length - 1)]);
}

function naslouchat(r: Relace, token: string) {
  const sock = new WebSocket(api.wsAdresa(r.server, token));
  r.ws = sock;
  const aktualni = () => relace === r && r.ws === sock;
  function hlidat(ms: number) {
    clearTimeout(r.kontrola);
    r.kontrola = setTimeout(() => {
      if (!aktualni()) return;
      ukoncitSocket(r);
      naplanovat(r);
    }, ms);
  }
  hlidat(10000);
  sock.onopen = () => {
    if (!aktualni()) return;
    r.pokus = 0;
    nastavit({ spojeni: 'ano' });
    hlidat(50000);
  };
  sock.onmessage = (e) => {
    if (!aktualni()) return;
    hlidat(50000); // brána posílá ping po 20 s
    let data: unknown;
    try { data = JSON.parse(String(e.data)); } catch { return; }
    if (!jeObjekt(data)) return;
    if (data.typ === 'konec' || (data.typ === 'snapshot' && data.stav === 'uzavreno')) return void odpojit(true);
    if (data.typ === 'snapshot') {
      const snimek = precistSnimek(data, r.vysetreni);
      if (snimek) pouzit(r, snimek, data);
      return;
    }
    const u = precistUdalost(data, r.vysetreni);
    if (!u) return;
    pouzit(r, poUdalosti(zive, u));
    if (u.typ === 'krok' || u.typ === 'hotovo') upozornit(u.typ === 'hotovo');
  };
  sock.onclose = (e) => {
    if (!aktualni()) return;
    clearTimeout(r.kontrola);
    r.ws = null;
    if (e.code === 4001) void odpojit(true);
    else naplanovat(r);
  };
  sock.onerror = () => { /* onclose nebo časový limit */ };
}

async function otevrit(r: Relace) {
  if (relace !== r || r.otviram || r.ws) return;
  r.otviram = true;
  r.overeno = false;
  nastavit({ spojeni: zive.aktualni ? 'obnovuji' : 'pripojuji' });
  try {
    if (!r.token) {
      const { vazba } = ziskat();
      const t = await api.pristup.nacist(r.server, vazba, !vazba);
      if (relace !== r) return;
      if (!t || !api.adresaCentra(r.server)) return void odpojit(true);
      if (!vazba) {
        const nova = novaVazba();
        await api.pristup.ulozit(t, r.server, nova);
        if (relace !== r) return;
        zmenit(() => ({ vazba: nova }));
      }
      r.token = t;
    }
    const ok = await obnovitSnimek(r);
    if (relace !== r) return;
    if (!ok) return naplanovat(r);
    r.overeno = true;
    void odeslatPripravu();
    naslouchat(r, r.token);
  } catch {
    if (relace !== r) return;
    if (!r.token) nastavit({ chyba: 'uloziste' });
    naplanovat(r);
  } finally {
    r.otviram = false;
  }
}

export function obnovitSpojeni() {
  const r = relace;
  if (!r || r.otviram) return;
  clearTimeout(r.dalsi);
  r.dalsi = undefined;
  if (r.ws && zive.spojeni === 'ano') {
    // Odpověď na zápis je sama nový snímek. Souběžné čtení by ho mohlo přepsat.
    if (ziskat().fronta) void odeslatPripravu();
    else void obnovitSnimek(r);
  } else {
    ukoncitSocket(r);
    void otevrit(r);
  }
}

export function spustit() {
  const s = ziskat();
  if (relace || !s.navsteva || s.demo) return;
  // Starší záznam bez adresy nikdy nespojujeme s jiným centrem, ani při obnově tokenu.
  if (!api.adresaCentra(s.server)) return void odpojit(true);
  const r: Relace = {
    server: s.server, vysetreni: s.navsteva.vysetreni, token: null, ctrl: new AbortController(),
    ws: null, pokus: 0, revize: 0, otviram: false, overeno: false,
  };
  relace = r;
  r.odber = AppState.addEventListener('change', (stav) => {
    if (relace === r && stav === 'active') obnovitSpojeni();
  });
  r.opakovani = setInterval(() => { if (relace === r && ziskat().fronta) void odeslatPripravu(); }, 30000);
  void otevrit(r);
}

/** Souhlas platí jen pro návštěvu zobrazenou v okamžiku otevření potvrzení. */
export function sdiletPripravu(vazba: string) {
  const s = ziskat();
  const data = dataPripravy(s);
  if (!relace || !s.navsteva?.jmeno || s.vazba !== vazba || !data || zive.stav === 'hotovo') return;
  zmenit(() => ({ sdileni: true, fronta: data.plan || data.pripraveno?.length ? data : null }));
  void odeslatPripravu();
}

export function zastavitSdileni() {
  relace?.odesilani?.abort();
  if (relace) relace.odesilani = undefined;
  zmenit(() => ({ sdileni: false, fronta: null }));
  nastavit({ odesilam: false });
}

/** Vždy jen jeden požadavek. Změny provedené za jeho běhu zůstanou v uložené frontě. */
export async function odeslatPripravu(): Promise<boolean> {
  const r = relace;
  if (!r?.token || !r.overeno || r.odesilani || !ziskat().sdileni || !ziskat().fronta) return false;
  const pokus = new AbortController();
  r.odesilani = pokus;
  nastavit({ odesilam: true });
  try {
    while (ziskat().fronta) {
      const data = ziskat().fronta!;
      const revize = ++r.revize;
      const odpoved = await api.priprava(r.server, r.token, data, pokus.signal);
      if (relace !== r || pokus.signal.aborted) return false;
      if (jeObjekt(odpoved) && odpoved.stav === 'uzavreno') {
        void odpojit(true);
        return false;
      }
      const snimek = precistSnimek(odpoved, r.vysetreni);
      if (!snimek && !(jeObjekt(odpoved) && odpoved.ok === true)) return false;
      if (snimek && r.revize === revize) pouzit(r, snimek, odpoved);
      else if (snimek && r.ws && ziskat().fronta === data) void obnovitSnimek(r);
      if (ziskat().fronta === data) zmenit(() => ({ fronta: null }));
    }
    return true;
  } catch (e) {
    if (relace !== r || pokus.signal.aborted) return false;
    if (e instanceof api.ApiChyba && e.status === 409) {
      // Centrum po dokončení odmítne pozdní zápis, výsledek je ale dál dostupný.
      zastavitSdileni();
      nastavit({ stav: 'hotovo', krok: 'hotovo', pozdniZmena: true });
      void obnovitSnimek(r);
    } else if (konec(e)) void odpojit(true);
    return false;
  } finally {
    if (relace === r && r.odesilani === pokus) {
      r.odesilani = undefined;
      nastavit({ odesilam: false });
    }
  }
}

/** Ukázka nepřidává trvalé nálepky ani kroky a nikdy nezobrazuje oznámení. */
let demoCasovac: Casovac | undefined;
export function zapnoutDemo() {
  const scenar: typeof import('../../mock-server/scenar.json') | null =
    __DEV__ ? require('../../mock-server/scenar.json') : null;
  if (!scenar) return;
  zastavit();
  void api.pristup.smazat().catch(() => {});
  zmenit(() => ({ ...bezNavstevy, navsteva: scenar.navsteva, demo: true }));
  nastavit({ ...zacatek(), spojeni: 'ano' });
  let index = 0;
  const dalsi = () => {
    if (!ziskat().demo) return;
    if (index >= scenar.udalosti.length) {
      index = 0;
      nastavit(prazdnyPohled());
    } else {
      const u = precistUdalost({ ...scenar.udalosti[index++], ts: Math.floor(Date.now() / 1000) }, scenar.navsteva.vysetreni);
      if (u) nastavit(poUdalosti(zive, u));
    }
    const prodleva = index >= scenar.udalosti.length ? scenar.pauzaNaKonciSekund : scenar.krokSekund;
    demoCasovac = setTimeout(dalsi, prodleva * 1000);
  };
  demoCasovac = setTimeout(dalsi, 800);
}
