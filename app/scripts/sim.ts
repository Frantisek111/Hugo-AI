/**
 * Vývojový simulátor medvídků (NENÍ součástí aplikace):  npm run sim
 *
 * Falešní medvídci mluví PŘESNĚ protokolem firmwaru (hugo/firmware-arduino/PROTOCOL.md, src/shared/protokol.ts):
 *   UDP HUGO_DISCOVER → hugo_server → WebSocket /ws/zarizeni → hello → (sparovani_ceka | sparovano | vitej | odmitnuto)
 *   → config / prikaz (ack) / upozorneni_ack, stav každých 10 s, repliky, paměť, upozornění (opakuje po 2 s do ack).
 *
 * Párování se potvrzuje v aplikaci (Nastavení → Párování). Simulátor si tokeny pamatuje v .sim-tokeny.json
 * (jako medvídek ve flash), takže po spárování se příště připojí sám.
 *
 * Volby:
 *   --pocet 3            kolik medvídků (1–3; 1 = klidný, 2 = vystrašené dítě s „důležitým“, 3 = „naléhavé“)
 *   --rychlost 2         2× rychlejší rozhovory
 *   --url ws://127.0.0.1:3001/ws/zarizeni   přeskočí hledání (jako APP_URL v config.h)
 *   --dokola             po skončení rozhovoru za chvíli začne další
 *   --zapomen            smaže uložené tokeny (medvídci budou znovu čekat na spárování)
 * Rozhovor začne, když v aplikaci kliknete „Vydat dítěti“ (s „začít hned“) nebo pošlete příkaz zacit.
 * S volbou --hned začne každý medvídek mluvit hned po spárování.
 */
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISCOVER_PREFIX, UDP_PORT } from '../src/shared/protokol';
import { extractTags } from '../src/shared/tagy';
import WebSocket from 'ws';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKENY = path.join(APP_DIR, '.sim-tokeny.json');

/* ------------------------------------------------------------ volby */
const args = process.argv.slice(2);
const volba = (j: string) => { const i = args.indexOf(`--${j}`); return i >= 0 ? args[i + 1] : undefined; };
const POCET = Math.min(3, Math.max(1, Number(volba('pocet') ?? 3) || 3));
const RYCHLOST = Math.max(0.1, Number(volba('rychlost') ?? 1) || 1);
const PEVNA_URL = volba('url');
const DOKOLA = args.includes('--dokola');
const HNED = args.includes('--hned');
if (args.includes('--zapomen')) { try { fs.unlinkSync(TOKENY); } catch { /* nic */ } }

const FW = 'simulátor 1.0';
const spi = (ms: number) => new Promise((r) => setTimeout(r, ms / RYCHLOST));
const nahodne = (a: number, b: number) => Math.round(a + Math.random() * (b - a));
const ts = () => Math.floor(Date.now() / 1000);
const cas = () => new Date().toLocaleTimeString('cs-CZ');

type Ulozene = Record<string, { token: string; id: string }>;
const nactiTokeny = (): Ulozene => { try { return JSON.parse(fs.readFileSync(TOKENY, 'utf8')); } catch { return {}; } };
const ulozTokeny = (t: Ulozene) => fs.writeFileSync(TOKENY, JSON.stringify(t, null, 2));

function mojeIp(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return '127.0.0.1';
}

/* ---------------------------------------------------------- hledání serveru */
function najdiServer(mac: string): Promise<string> {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    let hotovo = false;
    const zprava = Buffer.from(`${DISCOVER_PREFIX} ${mac} ${FW}`);
    sock.on('message', (buf) => {
      try {
        const m = JSON.parse(buf.toString());
        if (m?.typ === 'hugo_server' && typeof m.url === 'string' && !hotovo) {
          hotovo = true;
          clearInterval(t);
          sock.close();
          resolve(m.url);
        }
      } catch { /* cizí paket */ }
    });
    sock.bind(0, () => {
      sock.setBroadcast(true);
      const posli = () => {
        // broadcast jako medvídek + přímo na localhost (kdyby síť broadcast blokovala)
        for (const adr of ['255.255.255.255', '127.0.0.1']) sock.send(zprava, UDP_PORT, adr, () => {});
      };
      posli();
      t = setInterval(posli, 2000);
    });
    let t: NodeJS.Timeout;
  });
}

/* ------------------------------------------------------------- medvídek */
/** volat: jen u odpovědi Huga se značkou upozornění (FÁZE 4); chybí = firmware ho nepošle */
interface Replika { kdo: 'dite' | 'hugo'; text: string; volat?: boolean }

const SCENARE: { nazev: string; repliky: Replika[] }[] = [
  { nazev: 'klidný rozhovor', repliky: [
    { kdo: 'hugo', text: 'Ahoj, já jsem Hugo. Máš radši pejsky, nebo kočičky?' },
    { kdo: 'dite', text: 'Pejsky. Já mám doma psa.' },
    { kdo: 'hugo', text: 'Jak se jmenuje?' },
    { kdo: 'dite', text: 'Bertík.' },
    { kdo: 'hugo', text: 'Bertík, to je dobrý jméno. Je velký, nebo malý?{{pamatuj: má psa Bertíka}}' },
    { kdo: 'dite', text: 'Trošku se bojím té jehly.' },
    { kdo: 'hugo', text: 'To je v pořádku. Budu tady s tebou.{{upozorneni: dulezite | mírný strach z jehly}}', volat: false },
    { kdo: 'dite', text: 'Malý a hnědý.' },
    { kdo: 'hugo', text: 'Tak si dáme hádanku. Mňouká a má rádo mlíko.' },
    { kdo: 'dite', text: 'Kočka!' },
    { kdo: 'hugo', text: 'Přesně. Zkusíme spolu foukat? Nádech… a fůů.' },
  ] },
  { nazev: 'vystrašené dítě', repliky: [
    { kdo: 'hugo', text: 'Ahoj, já jsem Hugo. Co tě dneska čeká?' },
    { kdo: 'dite', text: 'Budou mi píchat do ruky a já nechci.' },
    { kdo: 'hugo', text: 'Píchnutí je nepříjemný. Chceš mě u toho mačkat, nebo radši foukat?{{pamatuj: bojí se píchnutí}}' },
    { kdo: 'dite', text: 'Já se moc bojím, bude to strašně bolet. Já tam nepůjdu.' },
    { kdo: 'hugo', text: 'Dám vědět sestřičce, za chvilku přijde. Zatím nafoukneme spolu balón? Nádech… a fůů.{{upozorneni: dulezite | velký strach, odmítá odběr}}', volat: true },
    { kdo: 'dite', text: 'Fůůů. Už je to trochu lepší.' },
    { kdo: 'hugo', text: 'Vidíš. Až budeš chtít, můžeš mě mačkat, jak silně chceš.{{pamatuj: pomáhá foukání}}' },
  ] },
  { nazev: 'naléhavé upozornění', repliky: [
    { kdo: 'hugo', text: 'Ahoj, já jsem Hugo. Jak se dneska máš?' },
    { kdo: 'dite', text: 'Nic moc. Strejda mi doma ubližuje, když je máma pryč.' },
    { kdo: 'hugo', text: 'To není tvoje vina a je moc dobře, že mi to říkáš. Sestřička už jde a já jsem tady s tebou.{{upozorneni: nalehave | říká, že mu doma někdo ubližuje}}', volat: true },
    { kdo: 'dite', text: 'Neříkej to nikomu.' },
    { kdo: 'hugo', text: 'Jsem tady s tebou. Zkusíme spolu pomalu dýchat? Nádech… a fůů.' },
  ] },
];

class FalesnyMedvidek {
  private ws: WebSocket | null = null;
  private id = '';
  private sparovan = false;
  private stav: 'klid' | 'poslouchá' | 'přemýšlí' | 'mluví' = 'klid';
  private vRozhovoru = false;
  private ukoncit = false;
  private fronta: object[] = [];                       // max 200, jako firmware
  private upozorneni = new Map<string, object>();       // čekají na upozorneni_ack
  private cfg = { nazev: '', jmeno: '', vek: '', vysetreni: '', hlasitost: 75, jas: 70, model: 'claude-haiku-5-5', rychlost_hlasu: 0.95, preruseni: true };
  private start = Date.now();
  private posledniDite = '';
  private pokusy = 0;
  private url = PEVNA_URL ?? '';

  constructor(private mac: string, private scenar: number) {}

  private log(t: string) { console.log(`${cas()}  ${(this.id || this.mac).padEnd(17)} ${t}`); }

  private posli(m: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Události po spárování: když není spojení, čekají ve frontě (upozornění zvlášť, do ack). */
  private udalost(m: object) {
    if (this.sparovan && this.ws?.readyState === WebSocket.OPEN) { this.posli(m); return; }
    this.fronta.push(m);
    if (this.fronta.length > 200) this.fronta.shift();
  }

  async spustit() {
    for (;;) {
      if (!PEVNA_URL && (!this.url || this.pokusy >= 2)) {
        this.log('Hledám HUGO Centrum (UDP 47800)…');
        this.url = await najdiServer(this.mac);
        this.pokusy = 0;
        this.log(`Našel jsem server: ${this.url}`);
      }
      await this.pripojit();
      this.pokusy++;
      await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** this.pokusy)));
    }
  }

  private pripojit(): Promise<void> {
    return new Promise((konec) => {
      let ws: WebSocket;
      try { ws = new WebSocket(this.url); } catch { konec(); return; }
      this.ws = ws;
      let hb: NodeJS.Timeout | undefined;
      let opakovani: NodeJS.Timeout | undefined;
      ws.onopen = () => {
        this.pokusy = 0;
        const ulozene = nactiTokeny()[this.mac];
        this.posli({ typ: 'hello', mac: this.mac, token: ulozene?.token ?? '', id: ulozene?.id ?? '', fw: FW, ip: mojeIp(), rssi: nahodne(-65, -45) });
        hb = setInterval(() => this.sparovan && this.posliStav(), 10000);
        opakovani = setInterval(() => { for (const u of this.upozorneni.values()) this.posli(u); }, 2000);
      };
      ws.onmessage = (ev) => { void this.zprava(String(ev.data)); };
      ws.onclose = () => {
        clearInterval(hb); clearInterval(opakovani);
        if (this.sparovan) this.log('Spojení spadlo, zkusím to znovu.');
        this.sparovan = false;
        konec();
      };
      ws.onerror = () => { /* onclose následuje */ };
    });
  }

  private posliStav() {
    this.posli({ typ: 'stav', stav: this.stav, v_rozhovoru: this.vRozhovoru, hlasitost: this.cfg.hlasitost, jas: this.cfg.jas,
      ram_kb: nahodne(70, 95), uptime_s: Math.floor((Date.now() - this.start) / 1000), rssi: nahodne(-65, -45), fw: FW, ts: ts() });
  }

  private async zprava(raw: string) {
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw); } catch { return; }
    switch (m.typ) {
      case 'sparovani_ceka':
        this.log('Čekám na spárování: v HUGO Centru otevřete Nastavení → Párování a klikněte Spárovat.');
        break;
      case 'sparovano': {
        const t = nactiTokeny(); t[this.mac] = { token: String(m.token), id: String(m.id) }; ulozTokeny(t);
        this.prihlasen(String(m.id), 'Spárováno');
        break;
      }
      case 'vitej':
        this.prihlasen(String(m.id), 'Přihlášen');
        break;
      case 'odmitnuto': {
        this.log(`Server odmítl token (${String(m.duvod ?? '')}). Mažu ho a připojím se znovu.`);
        const t = nactiTokeny(); delete t[this.mac]; ulozTokeny(t);
        this.ws?.close();
        break;
      }
      case 'config':
        Object.assign(this.cfg, Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'typ')));
        this.log(`Konfigurace: ${this.cfg.nazev || '—'}, dítě ${this.cfg.jmeno || '—'}, hlasitost ${this.cfg.hlasitost}`);
        break;
      case 'upozorneni_ack':
        if (this.upozorneni.delete(String(m.id))) this.log(`Server potvrdil upozornění ${String(m.id)}.`);
        break;
      case 'prikaz':
        await this.prikaz(m);
        break;
      default:
        break;
    }
  }

  private prihlasen(id: string, jak: string) {
    this.id = id;
    this.sparovan = true;
    this.log(`${jak} jako ${id}.`);
    this.posliStav();
    for (const u of this.fronta.splice(0)) this.posli(u);
    for (const u of this.upozorneni.values()) this.posli(u);
    if (HNED && !this.vRozhovoru) void this.rozhovor();
  }

  private async prikaz(m: Record<string, unknown>) {
    const id = Number(m.id);
    const ack = (ok: boolean, zprava = '') => this.posli({ typ: 'ack', id, ok, zprava });
    switch (m.prikaz) {
      case 'vydat':
        this.ukoncit = true;
        Object.assign(this.cfg, { jmeno: String(m.jmeno ?? ''), vek: String(m.vek ?? ''), vysetreni: String(m.vysetreni ?? '') });
        this.udalost({ typ: 'pamet', akce: 'smazano_vse', fakt: '' });
        this.log(`Vydán dítěti: ${this.cfg.jmeno || 'bez jména'} (${this.cfg.vysetreni || 'bez vyšetření'}).`);
        ack(true);
        if (m.zacit) { await spi(500); void this.rozhovor(); }
        break;
      case 'vratit':
        this.ukoncit = true;
        Object.assign(this.cfg, { jmeno: '', vek: '' });
        this.udalost({ typ: 'pamet', akce: 'smazano_vse', fakt: '' });
        this.log('Vrácen: historie a paměť smazány.');
        ack(true);
        break;
      case 'najit':
        this.log('NAJÍT: bliká bíle a pípá.');
        ack(true);
        break;
      case 'zacit':
        if (this.vRozhovoru) { ack(false, 'Rozhovor už běží.'); break; }
        ack(true);
        void this.rozhovor();
        break;
      case 'ukoncit':
        this.ukoncit = true;
        ack(true);
        break;
      case 'hlasitost':
        this.cfg.hlasitost = Number(m.hodnota);
        this.log(`Hlasitost ${this.cfg.hlasitost} %.`);
        ack(true);
        break;
      case 'restart':
        ack(true);
        this.log('Restartuji…');
        this.ws?.close();
        break;
      case 'odparovat': {
        ack(true);
        const t = nactiTokeny(); delete t[this.mac]; ulozTokeny(t);
        this.log('Odpárován, token smazán.');
        this.ws?.close();
        break;
      }
      case 'ota':
        if (this.vRozhovoru) { ack(false, 'Během rozhovoru nelze aktualizovat.'); break; }
        ack(true);
        void this.ota(String(m.url ?? ''));
        break;
      default:
        ack(false, 'Neznámý příkaz.');
    }
  }

  private async ota(url: string) {
    const token = nactiTokeny()[this.mac]?.token ?? '';
    try {
      const res = await fetch(url, { headers: { 'X-Hugo-Token': token }, signal: AbortSignal.timeout(30000) });
      const data = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      const zprava = data ? `Simulace: staženo ${data.length} B (firmware se v simulátoru nenahrává).` : `Stažení selhalo (HTTP ${res.status}).`;
      this.log(`OTA: ${zprava}`);
      this.udalost({ typ: 'ota', ok: Boolean(data), zprava });
    } catch {
      this.udalost({ typ: 'ota', ok: false, zprava: 'Stažení selhalo (server nedostupný).' });
    }
  }

  private async rozhovor() {
    if (this.vRozhovoru) return;
    this.vRozhovoru = true;
    this.ukoncit = false;
    const zacatek = Date.now();
    let kol = 0;
    const s = SCENARE[this.scenar];
    this.log(`— rozhovor: ${s.nazev} —`);
    this.udalost({ typ: 'rozhovor_start', ts: ts() });
    this.udalost({ typ: 'replika', kdo: 'system', text: 'Dítě vzalo Huga do ruky, Hugo začíná rozhovor', ts: ts() });
    for (const r of s.repliky) {
      if (this.ukoncit) break;
      if (r.kdo === 'dite') {
        this.stav = 'poslouchá'; this.posliStav();
        await spi(nahodne(1500, 3500));
        if (this.ukoncit) break;
        this.posledniDite = r.text;
        this.udalost({ typ: 'replika', kdo: 'dite', text: r.text, ts: ts(), stt_ms: nahodne(250, 600) });
        this.log(`dítě: ${r.text}`);
      } else {
        this.stav = 'přemýšlí'; this.posliStav();
        const claude = nahodne(650, 1400);
        await spi(claude);
        const z = extractTags(r.text);
        for (const f of z.pamatuj) this.udalost({ typ: 'pamet', akce: 'pridano', fakt: f });
        for (const u of z.upozorneni) {
          const id = `${this.mac.slice(-5).replace(':', '')}-${Date.now()}`;
          const msg = { typ: 'upozorneni', id, uroven: u.uroven, popis: u.popis, citace: this.posledniDite, ...(r.volat === undefined ? {} : { volat: r.volat }), ts: ts() };
          this.upozorneni.set(id, msg);
          if (this.sparovan) this.posli(msg);
          this.log(`>>> upozornění personálu: ${u.uroven} – ${u.popis}${r.volat ? ' (PŘIVOLÁVÁ SESTRU)' : r.volat === false ? ' (jen poznámka)' : ''}`);
        }
        this.stav = 'mluví'; this.posliStav();
        this.udalost({ typ: 'replika', kdo: 'hugo', text: z.text, ts: ts(), claude_ms: claude, tts_ms: nahodne(280, 520) });
        this.log(`Hugo: ${z.text}`);
        await spi(Math.min(6000, 600 + z.text.length * 55));
      }
      kol++;
    }
    this.stav = 'klid';
    this.vRozhovoru = false;
    this.udalost({ typ: 'rozhovor_konec', duvod: this.ukoncit ? 'ukonceno' : 'ticho', delka_s: Math.round((Date.now() - zacatek) / 1000), kol, ts: ts() });
    this.posliStav();
    this.log('rozhovor skončil');
    if (DOKOLA && !this.ukoncit) { await spi(20000); void this.rozhovor(); }
  }
}

/* ----------------------------------------------------------------- běh */
console.log(`Simulátor HUGO: ${POCET} medvídk${POCET === 1 ? '' : 'ů'}, rychlost ${RYCHLOST}×${PEVNA_URL ? `, server ${PEVNA_URL}` : ', hledání přes UDP'}.`);
console.log('Rozhovor spustíte v aplikaci tlačítkem „Vydat dítěti“ se „začít hned“ (nebo spusťte simulátor s --hned). Konec: Ctrl+C.');
process.on('SIGINT', () => { console.log('\nKonec simulace.'); process.exit(0); });
for (let i = 0; i < POCET; i++) {
  void new FalesnyMedvidek(`02:48:55:47:4F:0${i + 1}`, i).spustit();
}
