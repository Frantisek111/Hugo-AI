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
import { DISCOVER_PREFIX, KROKY_DYCHANI, krokyPro, UDP_PORT, type Krok } from '../src/shared/protokol';
import readline from 'node:readline';
import { extractTags } from '../src/shared/tagy';
import WebSocket from 'ws';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// HUGO_DATA_DIR (E2E): tokeny vedle testovacích dat, ne vedle skutečných
const TOKENY = process.env.HUGO_DATA_DIR ? path.join(process.env.HUGO_DATA_DIR, '.sim-tokeny.json') : path.join(APP_DIR, '.sim-tokeny.json');

/* ------------------------------------------------------------ volby */
const args = process.argv.slice(2);
const volba = (j: string) => { const i = args.indexOf(`--${j}`); return i >= 0 ? args[i + 1] : undefined; };
const POCET = Math.min(3, Math.max(1, Number(volba('pocet') ?? 3) || 3));
const RYCHLOST = Math.max(0.1, Number(volba('rychlost') ?? 1) || 1);
const PEVNA_URL = volba('url');
const DOKOLA = args.includes('--dokola');
const HNED = args.includes('--hned');
/** FÁZE 6: na začátku rozhovoru pošle chybu rozpoznávání řeči (žlutý štítek v aplikaci) */
const CHYBA = args.includes('--chyba');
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

/* ------------------------------------------- FÁZE 5: kroky vyšetření (PROTOCOL 7) */
type Veta = { cs: string; uk: string };
const KROK_VETY: Record<Krok, Veta> = {
  priprava: { cs: 'Teď se připravíme. Sestřička si chystá věci a my si zatím povídáme.', uk: 'Зараз ми підготуємося. Медсестра готує речі, а ми поки поговоримо.' },
  gumicka: { cs: 'Teď ti dá sestřička na ruku gumičku. Trochu zmáčkne, jako když tě někdo drží za ruku.', uk: 'Зараз медсестра одягне тобі на руку гумку. Трохи стисне, наче хтось тримає тебе за руку.' },
  dezinfekce: { cs: 'Teď to chvilku studí, to je jen dezinfekce. Studí to jako zmrzlina.', uk: 'Зараз трохи холодно, це лише дезінфекція. Холодить, як морозиво.' },
  vpich: { cs: 'Teď spolu dýcháme. Nádech… a pomalu ven. Jsem tady s tebou.', uk: 'Зараз дихаємо разом. Вдих… і повільно видих. Я тут з тобою.' },
  hotovo: { cs: 'Hotovo. Byl jsi moc statečný. Ukaž mi na prstech, jak moc ses bál, od nuly do pěti.', uk: 'Готово. Ти був дуже сміливий. Покажи на пальчиках, як сильно ти боявся, від нуля до п’яти.' },
  nalepky: { cs: 'Teď ti sestřička nalepí nálepky s kabílky. Studí, ale nebolí.', uk: 'Зараз медсестра наклеїть наліпки з дротиками. Холодно, але не боляче.' },
  lezet: { cs: 'Teď ležíme jako socha. Kdo vydrží být nejtišší, ty, nebo já?', uk: 'Зараз лежимо, як статуя. Хто довше буде найтихішим, ти чи я?' },
  gel: { cs: 'Teď přijde studený gel. Trochu to lechtá.', uk: 'Зараз буде холодний гель. Трохи лоскоче.' },
  vysetreni: { cs: 'Teď po bříšku jezdí hladká myška. Vidíš ji na obrazovce?', uk: 'Зараз по животику їздить гладенька мишка. Бачиш її на екрані?' },
  zakrok: { cs: 'Teď spolu dýcháme. Nádech… a pomalu ven. Jsem tady s tebou.', uk: 'Зараз дихаємо разом. Вдих… і повільно видих. Я тут з тобою.' },
};
const DYCHANI: Veta = { cs: 'A znovu: nádech… a pomalu ven.', uk: 'І знову: вдих… і повільно видих.' };
const OTAZKA_STRACH: Veta = { cs: 'Ukaž mi na prstech, jak moc se teď bojíš, od nuly do pěti.', uk: 'Покажи на пальчиках, як сильно ти зараз боїшся, від нуля до п’яти.' };
/** krátký rozhovor ukrajinského dítěte (jazyk uk): dítě ukrajinsky, Hugo ukrajinsky + český překlad */
const SCENAR_UK: { dite: string; diteCs: string; hugo: string; hugoCs: string }[] = [
  { dite: 'Привіт. Мені страшно.', diteCs: 'Ahoj. Bojím se.', hugo: 'Привіт, я Гуго. Я тут з тобою. Хочеш загадку?', hugoCs: 'Ahoj, já jsem Hugo. Jsem tady s tebou. Chceš hádanku?' },
  { dite: 'Так, хочу.', diteCs: 'Ano, chci.', hugo: 'Що нявкає і любить молоко?', hugoCs: 'Co mňouká a má rádo mlíko?' },
  { dite: 'Кіт!', diteCs: 'Kočka!', hugo: 'Так! Ти дуже розумний.', hugoCs: 'Ano! Jsi moc chytrý.' },
];
const medvidci: FalesnyMedvidek[] = [];

class FalesnyMedvidek {
  private ws: WebSocket | null = null;
  private id = '';
  private sparovan = false;
  private stav: 'klid' | 'poslouchá' | 'přemýšlí' | 'mluví' = 'klid';
  private vRozhovoru = false;
  private ukoncit = false;
  private fronta: object[] = [];                       // max 200, jako firmware
  private upozorneni = new Map<string, object>();       // čekají na upozorneni_ack
  private cfg = { nazev: '', jmeno: '', vek: '', vysetreni: '', hlasitost: 75, jas: 70, model: 'claude-haiku-5-5', rychlost_hlasu: 0.95, preruseni: true, jazyk: 'cs' };
  /* FÁZE 5 */
  private faze: Krok | null = null;
  private dychani = false;
  private dychaniDo = 0;
  private strachPred: number | null = null;
  private strachPo: number | null = null;
  private start = Date.now();
  private posledniDite = '';
  private pokusy = 0;
  private url = PEVNA_URL ?? '';

  constructor(private mac: string, private scenar: number) { medvidci.push(this); }
  get jmenoId() { return this.id; }
  get maDite() { return Boolean(this.cfg.jmeno); }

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
      ram_kb: nahodne(70, 95), uptime_s: Math.floor((Date.now() - this.start) / 1000), rssi: nahodne(-65, -45), fw: FW, ts: ts(),
      faze: this.faze ?? undefined, jazyk: this.cfg.jazyk, dychani: this.dychani,
      ...(this.strachPred === null ? {} : { strach_pred: this.strachPred }), ...(this.strachPo === null ? {} : { strach_po: this.strachPo }) });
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
        Object.assign(this.cfg, { jmeno: String(m.jmeno ?? ''), vek: String(m.vek ?? ''), vysetreni: String(m.vysetreni ?? ''), jazyk: String(m.jazyk ?? 'cs') });
        this.resetVysetreni();
        this.udalost({ typ: 'pamet', akce: 'smazano_vse', fakt: '' });
        this.log(`Vydán dítěti: ${this.cfg.jmeno || 'bez jména'} (${this.cfg.vysetreni || 'bez vyšetření'}, jazyk ${this.cfg.jazyk}).`);
        ack(true);
        if (m.zacit) { await spi(500); void this.rozhovor(); }
        break;
      case 'vratit':
        this.ukoncit = true;
        Object.assign(this.cfg, { jmeno: '', vek: '', jazyk: 'cs' });
        this.resetVysetreni();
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
      case 'faze':
        ack(true);
        void this.krok(String(m.faze) as Krok, 'aplikace');
        break;
      case 'souhrn':
        ack(true);
        this.poslatSouhrn();
        break;
      case 'rict': {
        ack(true);
        const text = String(m.text ?? '').slice(0, 500);
        this.log(`SESTRA (${m.hlas === 'hugo' ? 'Hugovým hlasem' : 'hlasem sestry'}): ${text}`);
        this.udalost({ typ: 'replika', kdo: 'sestra', text, ts: ts() });
        break;
      }
      default:
        ack(false, 'Neznámý příkaz.');
    }
  }

  /* ---------------------------------------- FÁZE 5: vyšetření, strach, souhrn */
  /** FÁZE 6: dítě o něco požádá → upozornění s prosbou a vzkazem (opakuje se do upozorneni_ack) */
  private async prosba() {
    const uk = this.cfg.jazyk === 'uk';
    const dite = uk ? 'Мені холодно.' : 'Je mi zima.';
    this.stav = 'poslouchá'; this.posliStav();
    await spi(1500);
    this.posledniDite = dite;
    this.udalost({ typ: 'replika', kdo: 'dite', text: dite, ts: ts(), stt_ms: nahodne(250, 600) });
    this.log(`dítě: ${dite}`);
    const id = `${this.mac.slice(-5).replace(':', '')}-p${Date.now()}`;
    const msg = { typ: 'upozorneni', id, uroven: 'info', popis: 'Dítě prosí o deku', citace: dite, volat: true, prosba: true, vzkaz: 'Je mu zima, chce deku', ts: ts() };
    this.upozorneni.set(id, msg);
    if (this.sparovan) this.posli(msg);
    this.log('>>> PROSBA: Je mu zima, chce deku');
    this.stav = 'mluví'; this.posliStav();
    this.hugoVeta({ cs: 'Řeknu sestřičce, ať ti přinese deku. Hned to bude.', uk: 'Я скажу медсестрі, щоб принесла тобі ковдру. Зараз буде.' });
    await spi(2500);
  }

  private resetVysetreni() {
    this.faze = null; this.dychani = false; this.dychaniDo = 0; this.strachPred = null; this.strachPo = null;
  }

  /** Hugova věta v jazyce dítěte; u jiného jazyka než čeština s českým překladem (PROTOCOL 7d). */
  private hugoVeta(v: Veta, navic: Record<string, unknown> = {}) {
    const uk = this.cfg.jazyk === 'uk';
    const text = uk ? v.uk : v.cs;
    this.udalost({ typ: 'replika', kdo: 'hugo', text, ts: ts(), claude_ms: nahodne(600, 1200), tts_ms: nahodne(280, 500), ...(uk ? { preklad: v.cs } : {}), ...navic });
    this.log(`Hugo: ${text}${uk ? `  [česky: ${v.cs}]` : ''}`);
  }

  private zmeritStrach(kdy: 'pred' | 'po', hodnota: number) {
    if (kdy === 'pred') this.strachPred = hodnota; else this.strachPo = hodnota;
    this.udalost({ typ: 'strach', hodnota, kdy, faze: this.faze ?? undefined, ts: ts() });
    this.log(`STRACH ${kdy === 'pred' ? 'před' : 'po'}: ${hodnota} z 5`);
    this.posliStav();
  }

  /** Další krok, jako když sestřička stiskne K2 na medvídkovi. */
  dalsiKrok() {
    const kroky = krokyPro(this.cfg.vysetreni);
    const i = this.faze ? kroky.indexOf(this.faze) : -1;
    if (i >= kroky.length - 1) { this.log('K2: vyšetření už je hotové.'); return; }
    void this.krok(kroky[i + 1], 'K2');
  }

  private async krok(f: Krok, odkud: 'aplikace' | 'K2') {
    this.faze = f;
    this.udalost({ typ: 'faze', faze: f, ts: ts() });
    this.log(`KROK ${f} (${odkud === 'K2' ? 'tlačítko K2 na medvídkovi' : 'z aplikace'})`);
    if (f === 'priprava' && this.strachPred === null) {
      this.hugoVeta(OTAZKA_STRACH);
      await spi(2500);
      this.zmeritStrach('pred', 4);
    }
    this.stav = 'mluví';
    this.dychani = (KROKY_DYCHANI as readonly string[]).includes(f);
    this.posliStav();
    this.hugoVeta(KROK_VETY[f]);
    if (this.dychani) {
      // firmware dýchá 90 s; v simulaci 30 s (zrychleno --rychlost), každých ~7 s krátce pokračuje
      const konec = Date.now() + 30000 / RYCHLOST;
      this.dychaniDo = konec;
      while (Date.now() < konec && this.faze === f && this.dychaniDo === konec) {
        await spi(7000);
        if (this.faze !== f || this.dychaniDo !== konec) break;
        this.hugoVeta(DYCHANI);
      }
      if (this.faze === f && this.dychaniDo === konec) { this.dychani = false; this.posliStav(); }
      return;
    }
    if (f === 'hotovo') {
      this.dychani = false;
      this.posliStav();
      await spi(3000);
      this.zmeritStrach('po', 1);
      await spi(1500);
      this.poslatSouhrn();
    }
    this.stav = 'klid';
    this.posliStav();
  }

  private poslatSouhrn() {
    const jmeno = this.cfg.jmeno || 'Dítě';
    const vek = this.cfg.vek ? `, ${this.cfg.vek} let` : '';
    const jazyk = this.cfg.jazyk === 'uk' ? ', mluví ukrajinsky' : '';
    const pred = this.strachPred ?? '?';
    const po = this.strachPo ?? '?';
    const text = `1. Dítě: ${jmeno}${vek}${jazyk}, spolupracovalo.\n2. Strach a co pomohlo: před ${pred}, po ${po}; pomohlo dýchání a hádanky.\n3. Pozor: bojí se jehel, ocení pochvalu na konci.`;
    this.udalost({ typ: 'souhrn', text, ...(this.strachPred === null ? {} : { strach_pred: this.strachPred }), ...(this.strachPo === null ? {} : { strach_po: this.strachPo }), ts: ts() });
    this.log('SOUHRN pro sestru odeslán.');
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
    this.log(`— rozhovor: ${this.cfg.jazyk === 'uk' ? 'ukrajinské dítě' : s.nazev} —`);
    this.udalost({ typ: 'rozhovor_start', ts: ts() });
    if (CHYBA) {
      this.udalost({ typ: 'chyba', faze: 'soniox', zprava: 'Soniox neodpověděl do 5 s (simulace).', ts: ts() });
      this.log('CHYBA: rozpoznávání řeči (soniox)');
    }
    this.udalost({ typ: 'replika', kdo: 'system', text: 'Dítě vzalo Huga do ruky, Hugo začíná rozhovor', ts: ts() });
    if (this.cfg.jazyk === 'uk') {
      for (const r of SCENAR_UK) {
        if (this.ukoncit) break;
        this.stav = 'poslouchá'; this.posliStav();
        await spi(nahodne(1500, 3000));
        this.posledniDite = r.dite;
        this.udalost({ typ: 'replika', kdo: 'dite', text: r.dite, ts: ts(), stt_ms: nahodne(250, 600) });
        this.log(`dítě: ${r.dite}`);
        this.stav = 'mluví'; this.posliStav();
        await spi(nahodne(700, 1300));
        this.udalost({ typ: 'replika', kdo: 'hugo', text: r.hugo, preklad: r.hugoCs, preklad_dite: r.diteCs, ts: ts(), claude_ms: nahodne(600, 1200), tts_ms: nahodne(280, 500) });
        this.log(`Hugo: ${r.hugo}  [česky: ${r.hugoCs}; dítě česky: ${r.diteCs}]`);
        kol += 2;
        if (kol === 2 && this.strachPred === null) { await spi(1500); this.zmeritStrach('pred', 4); }
      }
      if (!this.ukoncit) await this.prosba();
    }
    for (const r of this.cfg.jazyk === 'uk' ? [] : s.repliky) {
      if (this.ukoncit) break;
      if (kol === 4 && this.strachPred === null) { this.hugoVeta(OTAZKA_STRACH); await spi(2000); this.zmeritStrach('pred', this.scenar === 1 ? 5 : 3); }
      if (kol === 6) await this.prosba();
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
console.log('Tlačítko K2 (další krok vyšetření): napište „k2“ a Enter (první medvídek s dítětem), nebo „k2 hugo-02“.');
readline.createInterface({ input: process.stdin }).on('line', (radek) => {
  const [prikaz, kdo] = radek.trim().split(/\s+/);
  if (prikaz?.toLowerCase() !== 'k2') return;
  const m = kdo ? medvidci.find((x) => x.jmenoId === kdo) : medvidci.find((x) => x.maDite);
  if (!m) { console.log('K2: žádný medvídek s dítětem (nejdřív „Vydat dítěti“).'); return; }
  m.dalsiKrok();
});
for (let i = 0; i < POCET; i++) {
  void new FalesnyMedvidek(`02:48:55:47:4F:0${i + 1}`, i).spustit();
}
