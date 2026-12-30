/** Jen výslovná místní ukázka. Nečte .env ani neposílá přihlašovací údaje do sítě. */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as cekat } from 'node:timers/promises';
import { WebSocket } from 'ws';
import type { Snapshot } from '../src/shared/schema.js';
import { KROKY_VYSETRENI, KROK_POPIS } from '../src/shared/protokol.js';
import { kodProCteni, type PozvankaRodice } from '../src/shared/rodic.js';
import type { PrikazVysledek, Upozorneni } from '../src/shared/udalosti.js';

const mac = '02:48:55:47:46:48';
const nazev = 'Demo medvídek';
const oddeleni = process.env.HUGO_DEMO_ODDELENI || 'Dětské oddělení';
const umisteni = 'Ukázková místnost';
const diteti = { jmeno: 'Ema', vek: '6', vysetreni: 'odber' };
const ted = () => Math.floor(Date.now() / 1000);
const krokMs = process.argv.includes('--rychle') ? 300 : 3000;

class ChybaUkazky extends Error {}

function mistniAdresa(hodnota: string, brana = false) {
  const adresa = new URL(hodnota);
  if (!['localhost', '127.0.0.1'].includes(adresa.hostname) || adresa.pathname !== '/' ||
      !adresa.port || adresa.username || adresa.password || adresa.search || adresa.hash ||
      (adresa.protocol !== 'http:' && !(brana && adresa.protocol === 'ws:'))) {
    throw new ChybaUkazky('Pro ukázku použijte adresu http://127.0.0.1 s číslem portu bez dalších údajů.');
  }
  return (brana ? 'ws' : 'http') + '://127.0.0.1:' + adresa.port;
}

function klient(api: string) {
  let cookie = process.env.HUGO_DEMO_COOKIE;
  const prihlasit = async () => {
    if (cookie) return;
    const osobni_cislo = process.env.HUGO_DEMO_OSOBNI_CISLO;
    const heslo = process.env.HUGO_DEMO_HESLO;
    if (!osobni_cislo || !heslo) {
      throw new ChybaUkazky('Pro ukázkového správce nastavte HUGO_DEMO_OSOBNI_CISLO a HUGO_DEMO_HESLO nebo HUGO_DEMO_COOKIE.');
    }
    const r = await fetch(api + '/api/ucet/prihlasit', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ osobni_cislo, heslo }), redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (r.ok) cookie = r.headers.get('set-cookie')?.split(';', 1)[0];
    if (!cookie) throw new ChybaUkazky('Přihlášení správce místní ukázky se nezdařilo.');
  };

  const volat = async <T>(cesta: string, telo?: object): Promise<T> => {
    if (!cookie) throw new ChybaUkazky('Chybí přihlášení správce.');
    const r = await fetch(api + '/api/' + cesta, {
      method: telo ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { cookie, ...(telo && { 'content-type': 'application/json' }) },
      body: telo ? JSON.stringify(telo) : undefined,
    });
    if (!r.ok) {
      if (cesta === 'ukazka/rodic') throw new ChybaUkazky('Centrum nepovolilo místní ukázku. Zkontrolujte režim, oprávnění a připojené služby podle docs/RODIC-API.md.');
      throw new ChybaUkazky('Centrum odmítlo požadavek ukázky (HTTP ' + r.status + '). Zkontrolujte stav návštěvy a medvídka.');
    }
    return r.status === 204 ? undefined as T : await r.json() as T;
  };
  return { prihlasit, volat };
}

type Volat = ReturnType<typeof klient>['volat'];

async function vyckat<T>(zkusit: () => Promise<T | undefined>, chyba: string): Promise<T> {
  const konec = Date.now() + 10_000;
  do {
    const x = await zkusit();
    if (x !== undefined) return x;
    await cekat(150);
  } while (Date.now() < konec);
  throw new ChybaUkazky(chyba);
}

async function pripravitMedvidka(volat: Volat, ws: WebSocket) {
  await once(ws, 'open', { signal: AbortSignal.timeout(6000) });
  const stav = await volat<Snapshot>('stav');
  if (!stav.nastaveni.oddeleni.includes(oddeleni)) throw new ChybaUkazky('Nastavte HUGO_DEMO_ODDELENI na oddělení z místní ukázky.');
  const shody = stav.zarizeni.filter((d) => d.nazev === nazev || d.mac === mac);
  const pred = shody[0];
  if (shody.length > 1 || (pred && (pred.nazev !== nazev || pred.mac !== mac || pred.oddeleni !== oddeleni ||
      pred.umisteni !== umisteni || stav.spojeni?.[pred.id]?.pripojeno || stav.navstevy?.[pred.id] ||
      pred.CHILD_NAME || pred.CHILD_AGE || pred.pamet.length || pred.pas))) {
    throw new ChybaUkazky('Záznam ukázkového medvídka není jednoznačný nebo je obsazený. Ověřte ho na stránce Medvídci.');
  }
  if (stav.cekajiciNaParovani?.some((c) => c.mac === mac)) throw new ChybaUkazky('Na tuto adresu už čeká jiná žádost o párování.');
  let overeny = false;
  ws.on('message', (raw) => {
    let zprava;
    try { zprava = JSON.parse(raw.toString()); } catch { return; }
    if (zprava?.typ === 'sparovano') {
      overeny = true;
      ws.send(JSON.stringify({ typ: 'stav', stav: 'klid', v_rozhovoru: false, ts: ted() }));
    }
    if (overeny && zprava?.typ === 'prikaz' && Number.isSafeInteger(zprava.id)) {
      ws.send(JSON.stringify({ typ: 'ack', id: zprava.id, ok: ['vydat', 'vratit'].includes(zprava.prikaz) }));
    }
  });
  ws.send(JSON.stringify({ typ: 'hello', mac, token: '', id: '', fw: 'demo-rodic', ip: '127.0.0.1', rssi: -30 }));
  const zadost = await vyckat(async () => (await volat<Snapshot>('stav')).cekajiciNaParovani?.find((c) => c.mac === mac),
    'Ukázkový medvídek nečeká na spárování. Zkontrolujte bránu.');
  const { id } = await volat<{ id: string }>('parovani', {
    mac, id: pred?.id, puvodni_mac: pred?.mac ?? '', ceka_od: zadost.od, nazev, oddeleni, umisteni,
  });
  return vyckat(async () => {
    const s = await volat<Snapshot>('stav');
    const spoj = s.spojeni?.[id];
    return overeny && spoj?.pripojeno && spoj.stav === 'klid' && !spoj.nepotvrzeno && !s.navstevy?.[id]
      && s.zarizeni.some((d) => d.id === id && d.mac === mac) ? id : undefined;
  }, 'Medvídek nepotvrdil připravenost. Zkontrolujte ho v Centru.');
}

async function ukazatPrubeh(volat: Volat, ws: WebSocket, id: string, navsteva: string, signal: AbortSignal) {
  function aktualni() {
    return volat<Snapshot>('stav').then((s) => {
      if (s.navstevy?.[id]?.id !== navsteva || !s.spojeni?.[id]?.pripojeno || ws.readyState !== WebSocket.OPEN) {
        throw new ChybaUkazky('Vazba medvídka na ukázkovou návštěvu se změnila. Ukázka končí.');
      }
    });
  }
  async function poslat(zprava: object, popis: string) {
    signal.throwIfAborted();
    await aktualni();
    ws.send(JSON.stringify({ ...zprava, ts: ted() }));
    console.log(new Date().toLocaleTimeString('cs-CZ') + '  ' + popis);
    await cekat(krokMs, undefined, { signal });
  }
  for (const krok of KROKY_VYSETRENI.odber) {
    await poslat({ typ: 'pruvodce', krok, jak: 'vysvetleno', vysetreni: 'odber' }, 'Hugo vysvětluje krok „' + KROK_POPIS[krok] + '“.');
  }
  await poslat({ typ: 'plan', text: 'Tatínek mě drží za ruku. Dýcháme pomalu.' }, 'Hugo sdílí statečný plán.');
  await poslat({ typ: 'strach', hodnota: 4, kdy: 'pred' }, 'Strach před vyšetřením je 4 z 5.');
  await poslat({ typ: 'faze', faze: 'priprava' }, 'Vyšetření začíná.');
  await poslat({ typ: 'strach', hodnota: 1, kdy: 'po' }, 'Strach po vyšetření je 1 z 5.');
  await poslat({ typ: 'faze', faze: 'hotovo' }, 'Vyšetření je hotové.');
  await poslat({
    typ: 'upozorneni', id: randomUUID(), uroven: 'info', popis: 'Ema prosí o deku',
    citace: 'chci deku', volat: false, prosba: true, vzkaz: 'Prosí o deku.',
  }, 'Ema prosí o deku.');
  const prosba = await vyckat(async () => {
    await aktualni();
    return (await volat<Upozorneni[]>('upozorneni')).find((u) => u.zarizeni === id && !u.domov && !u.predchozi
      && u.prosba && u.vzkaz === 'Prosí o deku.' && u.stav === 'nove');
  }, 'Ukázková prosba se nezobrazila. Ověřte ji v Centru.');
  if (!prosba.revize_vyreseni || prosba.volat !== false) {
    throw new ChybaUkazky('Ukázkovou prosbu nelze potvrdit. Zkontrolujte ji v Centru.');
  }
  await volat('upozorneni/' + encodeURIComponent(prosba.id) + '/vyreseno', {
    revize: prosba.revize_vyreseni, poznamka: 'Ema dostala deku.',
  });
  console.log('Ema dostala deku. Prosba je vyřízená.');
}

async function predat(volat: Volat, ws: WebSocket, id: string, signal: AbortSignal) {
  const cesta = 'zarizeni/' + encodeURIComponent(id);
  const { id: navsteva } = await volat<{ id: string }>('navstevy', { ...diteti, oddeleni });
  const nav = 'navstevy/' + encodeURIComponent(navsteva);
  let revize: string | null = null;
  try {
    const pozvanka = await volat<PozvankaRodice>(nav + '/rodic', {});
    revize = pozvanka.revize;
    signal.throwIfAborted();
    const vydani = await volat<PrikazVysledek>(cesta + '/vydat', { ...diteti, zacit: false, jazyk: 'cs', navsteva });
    if (!vydani.ok || vydani.odlozeno) throw new ChybaUkazky('Medvídek nepotvrdil vydání.');
    console.log('Ema má 6 let. Začíná ukázková návštěva na oddělení „' + oddeleni + '“.');
    console.log('Adresa pro rodiče ' + pozvanka.qr.url + '. Kód pro místní ukázku ' + kodProCteni(pozvanka.kod) + '.');
    console.log('Ukázku ukončíte stisknutím Ctrl+C.');
    await ukazatPrubeh(volat, ws, id, navsteva, signal);
  } finally {
    // Vrátit jen vlastní návštěvu, s původním ID a ještě otevřeným spojením pro potvrzení.
    const stav = await volat<Snapshot>('stav');
    let cekame = false;
    if (stav.navstevy?.[id]?.id === navsteva) {
      const vraceni = await volat<PrikazVysledek>(cesta + '/vratit', { navsteva });
      cekame = !vraceni.ok || !!vraceni.odlozeno;
    }
    await volat(nav + '/uzavrit', { revize });
    console.log('Ukázková návštěva skončila. Přístup rodiče je zrušený.');
    if (cekame) throw new ChybaUkazky('Ukončení návštěvy se uložilo. Medvídek zatím nepotvrdil vymazání paměti.');
  }
}

async function main() {
  if (process.env.HUGO_DEMO !== '1' || !['', 'development', 'test'].includes((process.env.NODE_ENV ?? '').trim().toLowerCase())) {
    throw new ChybaUkazky('Místní ukázka vyžaduje HUGO_DEMO=1 mimo produkční režim.');
  }
  const api = mistniAdresa(process.env.HUGO_API_URL || 'http://127.0.0.1:8787');
  const adresa = process.env.HUGO_BRANA_URL ? mistniAdresa(process.env.HUGO_BRANA_URL, true) : null;
  const { prihlasit, volat } = klient(api);
  const konec = new AbortController();
  const zastavit = () => konec.abort();
  process.once('SIGINT', zastavit);
  process.once('SIGTERM', zastavit);
  let ws: WebSocket | undefined;
  let prihlasen = false;
  try {
    await prihlasit();
    prihlasen = true;
    const { port } = await volat<{ port: number }>('ukazka/rodic');
    const brana = mistniAdresa('http://127.0.0.1:' + port, true);
    if (adresa && adresa !== brana) throw new ChybaUkazky('Vybraná brána nepatří tomuto Centru.');
    konec.signal.throwIfAborted();
    ws = new WebSocket(brana + '/ws/zarizeni', { handshakeTimeout: 5000 });
    ws.on('error', () => { /* Stav spojení ověřujeme při každém kroku. */ });
    const id = await pripravitMedvidka(volat, ws);
    konec.signal.throwIfAborted();
    await predat(volat, ws, id, konec.signal);
  } catch (e) {
    if (!(konec.signal.aborted && e instanceof Error && e.name === 'AbortError')) throw e;
  } finally {
    ws?.terminate();
    process.off('SIGINT', zastavit);
    process.off('SIGTERM', zastavit);
    if (prihlasen && !process.env.HUGO_DEMO_COOKIE) await volat('ucet/odhlasit', {});
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof ChybaUkazky ? e.message : 'Ukázku se nepodařilo dokončit. Ověřte místní připojení, návštěvu a medvídka podle docs/RODIC-API.md.');
  process.exitCode = 1;
});
