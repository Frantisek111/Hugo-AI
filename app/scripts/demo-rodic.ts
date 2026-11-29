import { WebSocket } from 'ws';

const apiUrl = (process.env.HUGO_API_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const gatewayUrl = new URL(process.env.HUGO_BRANA_URL || 'http://127.0.0.1:3001');
const mac = '02:48:55:47:46:48';
const deviceName = 'Demo medvídek';
const ward = process.env.HUGO_DEMO_ODDELENI || 'Dětské oddělení';
const child = 'Ema';

function cookieFrom(response: Response): string {
  const value = response.headers.get('set-cookie');
  if (!value) throw new Error('Server nepřihlásil účet.');
  return value.split(';', 1)[0];
}

async function request<T>(path: string, options: RequestInit = {}, cookie?: string): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('content-type', 'application/json');
  if (cookie) headers.set('cookie', cookie);
  const response = await fetch(`${apiUrl}${path}`, { ...options, headers });
  const body = await response.text();
  if (!response.ok) throw new Error(`${options.method ?? 'GET'} ${path}: HTTP ${response.status} ${body}`);
  return body ? JSON.parse(body) as T : undefined as T;
}

async function prihlasit(): Promise<string> {
  const cookie = process.env.HUGO_DEMO_COOKIE;
  if (cookie) return cookie;
  const osobniCislo = process.env.HUGO_DEMO_OSOBNI_CISLO;
  const heslo = process.env.HUGO_DEMO_HESLO;
  if (!osobniCislo || !heslo) {
    throw new Error('Nastavte HUGO_DEMO_COOKIE, nebo HUGO_DEMO_OSOBNI_CISLO a HUGO_DEMO_HESLO správce.');
  }
  const response = await fetch(`${apiUrl}/api/ucet/prihlasit`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ osobni_cislo: osobniCislo, heslo }),
  });
  if (!response.ok) throw new Error(`Přihlášení správce: HTTP ${response.status} ${await response.text()}`);
  return cookieFrom(response);
}

function prijmoutZpravu(ws: WebSocket, typ: string, limitMs = 5000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const casovac = setTimeout(() => { uklidit(); reject(new Error(`Brána neodpověděla zprávou „${typ}".`)); }, limitMs);
    const chyba = (error: Error) => { uklidit(); reject(error); };
    const zprava = (raw: WebSocket.RawData) => {
      let data: Record<string, unknown>;
      try { data = JSON.parse(raw.toString()) as Record<string, unknown>; } catch { return; }
      if (data.typ === 'odmitnuto') { uklidit(); reject(new Error(`Brána odmítla medvídka: ${String(data.duvod ?? 'neznámý důvod')}`)); }
      if (data.typ === typ) { uklidit(); resolve(data); }
    };
    function uklidit() {
      clearTimeout(casovac);
      ws.off('error', chyba);
      ws.off('message', zprava);
    }
    ws.on('error', chyba);
    ws.on('message', zprava);
  });
}

async function cekatNaOtevreni(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.OPEN) return;
  await new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
}

async function cekatNaVydani(cookie: string, navsteva: string): Promise<string> {
  const konec = Date.now() + 60_000;
  while (Date.now() < konec) {
    const seznam = await request<Array<{ id: string; stav: string; zarizeni: string }>>('/api/navstevy?stav=probiha', {}, cookie);
    const nalezena = seznam.find((n) => n.id === navsteva && n.stav === 'probiha');
    if (nalezena) return nalezena.zarizeni;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Návštěva se nepřiřadila medvídkovi.');
}

async function vyriditProsbu(cookie: string, zarizeni: string): Promise<void> {
  const konec = Date.now() + 10_000;
  while (Date.now() < konec) {
    const seznam = await request<Array<{ id: string; zarizeni: string; prosba?: boolean; vzkaz?: string; stav: string }>>('/api/upozorneni', {}, cookie);
    const prosba = seznam.find((u) => u.zarizeni === zarizeni && u.prosba && u.vzkaz === 'chce pít' && u.stav === 'nove');
    if (prosba) {
      await request(`/api/upozorneni/${encodeURIComponent(prosba.id)}/vyreseno`, {
        method: 'POST', body: JSON.stringify({ poznamka: 'Ema dostala vodu.' }),
      }, cookie);
      console.log(`${new Date().toLocaleTimeString('cs-CZ')}  Prosba vyřízena: Ema dostala vodu.`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Ukázkovou prosbu se nepodařilo načíst a vyřídit.');
}

async function main() {
  const cookie = await prihlasit();
  const snapshot = await request<{ zarizeni: Array<{ id: string; nazev: string; mac: string }> }>('/api/stav', {}, cookie);
  let device = snapshot.zarizeni.find((item) => item.nazev === deviceName);
  if (device?.mac && device.mac !== mac) throw new Error('Demo medvídek má spárovanou jinou adresu. Zkontrolujte zařízení se stejným názvem.');
  if (!device) {
    device = await request<{ id: string; nazev: string; mac: string }>('/api/zarizeni', {
      method: 'POST', body: JSON.stringify({ nazev: deviceName, oddeleni: ward }),
    }, cookie);
  }
  const id = device.id;
  const navsteva = await request<{ id: string }>('/api/navstevy', {
    method: 'POST', body: JSON.stringify({ jmeno: child, vek: '6', vysetreni: 'odber', oddeleni: ward }),
  }, cookie);
  const invite = await request<{ kod: string; vyprsi: string; qr: { url: string } }>(`/api/navstevy/${encodeURIComponent(navsteva.id)}/rodic`, { method: 'POST', body: '{}' }, cookie);
  console.log(`Návštěva Ema (6 let, odběr) založena na oddělení ${ward}.`);
  console.log(`Kód rodiče: ${invite.kod.slice(0, 3)}-${invite.kod.slice(3)} (platí do ${new Date(invite.vyprsi).toLocaleString('cs-CZ')})`);
  console.log(`Rodič zadá tento kód v aplikaci na adrese ${invite.qr.url}.`);

  let koncim = false;
  let vydano = false;
  let ws: WebSocket | undefined;
  const uklid = () => {
    if (koncim) return;
    koncim = true;
    if (ws?.readyState === WebSocket.OPEN) ws.close();
    else if (ws?.readyState === WebSocket.CONNECTING) ws.terminate();
  };
  process.once('SIGINT', uklid);
  process.once('SIGTERM', uklid);
  ws = new WebSocket(new URL('/ws/zarizeni', gatewayUrl));
  const spojeniZavreno = new Promise<void>((resolve) => ws!.once('close', resolve));
  try {
    await cekatNaOtevreni(ws);
    const cekani = prijmoutZpravu(ws, 'sparovani_ceka');
    ws.send(JSON.stringify({ typ: 'hello', mac, token: '', id: '', fw: 'demo-rodic', ip: '127.0.0.1', rssi: -30 }));
    await cekani;
    const sparovanoCekam = prijmoutZpravu(ws, 'sparovano');
    const configCekam = prijmoutZpravu(ws, 'config');
    await request('/api/parovani', { method: 'POST', body: JSON.stringify({ mac, id, nazev: deviceName, oddeleni: ward, umisteni: 'Ukázková místnost' }) }, cookie);
    const [sparovano] = await Promise.all([sparovanoCekam, configCekam]);
    const zarizeni = String(sparovano.id);
    await request(`/api/zarizeni/${encodeURIComponent(zarizeni)}/vydat`, {
      method: 'POST', body: JSON.stringify({ jmeno: child, vek: '6', vysetreni: 'odber', zacit: false, jazyk: 'cs', navsteva: navsteva.id }),
    }, cookie);
    vydano = true;
    await cekatNaVydani(cookie, navsteva.id);
    console.log(`Simulovaný medvídek ${zarizeni} se připojil a spustí ukázku. Ukončení Ctrl+C.`);

    const poslat = async (zprava: object, popis: string) => {
      if (koncim) return;
      ws.send(JSON.stringify({ ...zprava, ts: Math.floor(Date.now() / 1000) }));
      console.log(`${new Date().toLocaleTimeString('cs-CZ')}  ${popis}`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    };
    const kroky = ['priprava', 'gumicka', 'dezinfekce', 'vpich', 'hotovo'];
    for (const krok of kroky) await poslat({ typ: 'pruvodce', krok, jak: 'vysvetleno', vysetreni: 'odber' }, `Hugo vysvětluje krok ${krok}.`);
    await poslat({ typ: 'plan', text: 'Tatínek drží za ruku. Dýcháme pomalu.' }, 'Hugo sdílí statečný plán.');
    await poslat({ typ: 'strach', hodnota: 4, kdy: 'pred' }, 'Strach před vyšetřením: 4/5.');
    await poslat({ typ: 'faze', faze: 'priprava' }, 'Vyšetření začíná.');
    await poslat({ typ: 'strach', hodnota: 1, kdy: 'po' }, 'Strach po vyšetření: 1/5.');
    await poslat({ typ: 'faze', faze: 'hotovo' }, 'Vyšetření je hotové.');
    const upozorneniId = `demo-${Date.now()}`;
    await poslat({
      typ: 'upozorneni', id: upozorneniId, uroven: 'info', popis: 'Ema prosí o pití', citace: 'chce pít',
      zdroj: 'medvidek', volat: false, prosba: true, vzkaz: 'chce pít',
    }, 'Ema prosí o pití.');
    if (koncim) return;
    await vyriditProsbu(cookie, zarizeni);
    console.log('Ukázka skončila. Úklízím návštěvu a medvídka.');
    return;
  } finally {
    uklid();
    process.off('SIGINT', uklid);
    process.off('SIGTERM', uklid);
    await spojeniZavreno;
    try {
      await request(`/api/navstevy/${encodeURIComponent(navsteva.id)}/uzavrit`, { method: 'POST', body: '{}' }, cookie);
      console.log('Demo návštěva uzavřena a kód rodiče zneplatněn.');
    } catch (error) {
      console.error(`Demo návštěvu se nepodařilo uzavřít: ${error instanceof Error ? error.message : error}`);
    }
    if (vydano) {
      try {
        await request(`/api/zarizeni/${encodeURIComponent(id)}/vratit`, { method: 'POST', body: '{}' }, cookie);
        console.log('Demo medvídek vrácen.');
      } catch (error) {
        console.error(`Demo medvídka se nepodařilo vrátit: ${error instanceof Error ? error.message : error}`);
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
