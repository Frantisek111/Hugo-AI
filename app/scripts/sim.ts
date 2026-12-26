/** Vývojový simulátor medvídků. Spuštění a příklady jsou v docs/SIMULATOR.md. */
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { JAZYKY, KROKY_DYCHANI, KROK_POPIS, type Krok } from '../src/shared/protokol';
import { extractTags } from '../src/shared/tagy';
import { TokenySimulatoru, UdajeParovani, adresaOta, krokySimulatoru, stahnoutOta, volbySimulatoru } from './simulator';

function volby() {
  try { return volbySimulatoru(process.argv.slice(2)); }
  catch {
    // Chybová zpráva parseru může obsahovat celou adresu včetně omylem vloženého hesla.
    console.error('Neplatné volby. Použijte například --url ws://127.0.0.1:3001/ws/zarizeni. Více v docs/SIMULATOR.md.');
    process.exit(1);
  }
}

const { pocet: POCET, rychlost: RYCHLOST, url: SERVER, dokola: DOKOLA, hned: HNED, chyba: CHYBA, zapomen } = volby();
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tokeny = new TokenySimulatoru(process.env.HUGO_DATA_DIR || APP_DIR, SERVER);
function chybaTokenu(): never {
  console.error('Párování simulátoru nelze bezpečně načíst nebo uložit. Zkontrolujte složku pro testovací data.');
  process.exit(1);
}
if (zapomen) {
  try { tokeny.ulozit(); } catch { chybaTokenu(); }
}

const FW = 'simulátor 1.0';
const spi = (ms: number) => new Promise((r) => setTimeout(r, ms / RYCHLOST));
const nahodne = (a: number, b: number) => Math.round(a + Math.random() * (b - a));
const ts = () => Math.floor(Date.now() / 1000);
const cas = () => new Date().toLocaleTimeString('cs-CZ');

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
    { kdo: 'dite', text: 'Trošku se bojím.' },
    { kdo: 'hugo', text: 'To je v pořádku. Budu tady s tebou.{{upozorneni: dulezite | mírný strach}}', volat: false },
    { kdo: 'dite', text: 'Malý a hnědý.' },
    { kdo: 'hugo', text: 'Tak si dáme hádanku. Mňouká a má rádo mlíko.' },
    { kdo: 'dite', text: 'Kočka!' },
    { kdo: 'hugo', text: 'Přesně. Zkusíme spolu foukat? Nádech… a fůů.' },
  ] },
  { nazev: 'vystrašené dítě', repliky: [
    { kdo: 'hugo', text: 'Ahoj, já jsem Hugo. Co tě dneska čeká?' },
    { kdo: 'dite', text: 'Nevím, co se bude dít.' },
    { kdo: 'hugo', text: 'Můžeme se zeptat sestřičky. Chceš mě mačkat, nebo radši foukat?{{pamatuj: chce vědět, co se bude dít}}' },
    { kdo: 'dite', text: 'Já se moc bojím, bude to strašně bolet. Já tam nepůjdu.' },
    { kdo: 'hugo', text: 'Dám vědět sestřičce. Zatím nafoukneme spolu balón? Nádech… a fůů.{{upozorneni: dulezite | velký strach, nechce pokračovat}}', volat: true },
    { kdo: 'dite', text: 'Fůůů. Už je to trochu lepší.' },
    { kdo: 'hugo', text: 'Vidíš. Až budeš chtít, můžeš mě mačkat, jak silně chceš.{{pamatuj: pomáhá foukání}}' },
  ] },
  { nazev: 'naléhavé upozornění', repliky: [
    { kdo: 'hugo', text: 'Ahoj, já jsem Hugo. Jak se dneska máš?' },
    { kdo: 'dite', text: 'Nic moc. Strejda mi doma ubližuje, když je máma pryč.' },
    { kdo: 'hugo', text: 'To není tvoje vina a je moc dobře, že mi to říkáš. Dám vědět sestřičce a jsem tady s tebou.{{upozorneni: nalehave | říká, že mu doma někdo ubližuje}}', volat: true },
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
  gel: { cs: 'Na kůži ti dají gel. Může tě trochu lechtat.', uk: 'На шкіру нанесуть гель. Може трохи лоскотати.' },
  vysetreni: { cs: 'Teď ti po kůži přejedou sondou. Na obrazovce se ukáže obrázek z ultrazvuku.', uk: 'Зараз по шкірі проведуть датчиком. На екрані з’явиться зображення з УЗД.' },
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
const jazyk = (j: unknown) => JAZYKY.find((kod) => kod === j) ?? 'cs';
const celeCislo = (n: unknown, max: number): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;

class FalesnyMedvidek {
  private ws: WebSocket | null = null;
  private id = '';
  private sparovan = false;
  private stav: 'klid' | 'poslouchá' | 'přemýšlí' | 'mluví' = 'klid';
  private vRozhovoru = false;
  private ukoncit = false;
  private upozorneni = new Map<string, object>();       // čekají na upozorneni_ack
  private cfg = { vydan: false, vysetreni: '', hlasitost: 75, jas: 70, jazyk: 'cs' };
  /* FÁZE 5 */
  private faze: Krok | null = null;
  private dychani = false;
  private dychaniDo = 0;
  private strachPred: number | null = null;
  private strachPo: number | null = null;
  private start = Date.now();
  private posledniDite = '';
  private pokusy = 0;
  private prihlaseni?: { id: string; token: string };
  private spojeni = new AbortController();
  private navsteva = 0;

  constructor(private mac: string, private scenar: number) { medvidci.push(this); }
  get jmenoId() { return this.id; }
  get maDite() { return this.sparovan && this.cfg.vydan; }

  private log(t: string) { console.log(`${cas()}  ${this.mac} ${t}`); }

  private posli(m: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private udalost(m: object) {
    if (this.sparovan) this.posli(m);
  }

  async spustit() {
    for (;;) {
      await this.pripojit();
      this.pokusy++;
      await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** this.pokusy)));
    }
  }

  private pripojit(): Promise<void> {
    return new Promise((konec) => {
      const ws = new WebSocket(SERVER, { followRedirects: false, handshakeTimeout: 10_000, maxPayload: 64 * 1024 });
      this.ws = ws;
      this.spojeni = new AbortController();
      let hb: NodeJS.Timeout | undefined;
      let opakovani: NodeJS.Timeout | undefined;
      ws.onopen = () => {
        this.pokusy = 0;
        try { this.prihlaseni = tokeny.pro(this.mac); } catch { chybaTokenu(); }
        this.posli({ typ: 'hello', mac: this.mac, token: this.prihlaseni?.token ?? '', id: this.prihlaseni?.id ?? '',
          fw: FW, ip: '', rssi: nahodne(-65, -45) });
        hb = setInterval(() => this.sparovan && this.posliStav(), 10000);
        opakovani = setInterval(() => {
          if (this.sparovan) for (const u of this.upozorneni.values()) this.posli(u);
        }, 2000);
      };
      ws.onmessage = (ev) => {
        if (ws.readyState === WebSocket.OPEN && typeof ev.data === 'string') this.zprava(ev.data);
      };
      ws.onclose = () => {
        clearInterval(hb); clearInterval(opakovani);
        if (this.sparovan) this.log('Spojení se přerušilo. Zkusím to znovu.');
        this.spojeni.abort();
        this.sparovan = false;
        this.id = '';
        this.prihlaseni = undefined;
        this.resetNavstevy(false);
        konec();
      };
      ws.onerror = () => { this.log('Centrum není dostupné. Zkusím stejnou adresu znovu.'); };
    });
  }

  private posliStav() {
    this.posli({ typ: 'stav', stav: this.stav, v_rozhovoru: this.vRozhovoru, hlasitost: this.cfg.hlasitost, jas: this.cfg.jas,
      ram_kb: nahodne(70, 95), uptime_s: Math.floor((Date.now() - this.start) / 1000), rssi: nahodne(-65, -45), fw: FW, ts: ts(),
      faze: this.faze ?? undefined, jazyk: this.cfg.jazyk, dychani: this.dychani,
      ...(this.strachPred === null ? {} : { strach_pred: this.strachPred }), ...(this.strachPo === null ? {} : { strach_po: this.strachPo }) });
  }

  private zprava(raw: string) {
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    if (m.typ === 'odmitnuto') {
      this.log('Centrum odmítlo připojení. Při dalším pokusu požádám o spárování.');
      this.zapomenout();
      return;
    }
    if (!this.sparovan) {
      if (m.typ === 'sparovani_ceka') {
        this.log('V Centru otevřete Nastavení → Párování medvídků a zkontrolujte adresu MAC.');
      } else if (m.typ === 'sparovano') {
        const overeno = UdajeParovani.safeParse(m);
        if (!overeno.success) { this.ws?.close(); return; }
        try { tokeny.ulozit(this.mac, overeno.data); } catch { chybaTokenu(); }
        this.prihlaseni = overeno.data;
        this.upozorneni.clear();
        this.prihlasen(overeno.data.id, 'Spárováno.');
      } else if (m.typ === 'vitej' && this.prihlaseni && m.id === this.prihlaseni.id) {
        this.prihlasen(this.prihlaseni.id, 'Připojeno.');
      }
      return;
    }
    switch (m.typ) {
      case 'config':
        if ('jmeno' in m) {
          const vydan = typeof m.jmeno === 'string' && !!m.jmeno.trim();
          if (!vydan && this.cfg.vydan) this.resetNavstevy();
          this.cfg.vydan = vydan;
        }
        if ('vysetreni' in m) this.nastavitVysetreni(m.vysetreni);
        if ('jazyk' in m) this.cfg.jazyk = jazyk(m.jazyk);
        if (celeCislo(m.hlasitost, 100)) this.cfg.hlasitost = m.hlasitost;
        if (celeCislo(m.jas, 255)) this.cfg.jas = m.jas;
        this.log('Nastavení přijato.');
        break;
      case 'upozorneni_ack':
        if (typeof m.id === 'string' && this.upozorneni.delete(m.id)) this.log('Centrum potvrdilo upozornění.');
        break;
      case 'prikaz':
        if (celeCislo(m.id, Number.MAX_SAFE_INTEGER)) void this.prikaz(m, m.id);
        break;
    }
  }

  private zapomenout() {
    try { tokeny.ulozit(this.mac); } catch { chybaTokenu(); }
    this.prihlaseni = undefined;
    this.sparovan = false;
    this.upozorneni.clear();
    this.ws?.close();
  }

  private prihlasen(id: string, jak: string) {
    this.id = id;
    this.sparovan = true;
    this.log(jak);
    this.posliStav();
    for (const u of this.upozorneni.values()) this.posli(u);
    if (HNED && !this.vRozhovoru) void this.rozhovor();
  }

  private async prikaz(m: Record<string, unknown>, id: number) {
    const ack = (ok: boolean, zprava = '') => this.posli({ typ: 'ack', id, ok, zprava });
    switch (m.prikaz) {
      case 'vydat': {
        this.resetNavstevy();
        this.cfg.vydan = typeof m.jmeno === 'string' && !!m.jmeno.trim();
        this.cfg.jazyk = jazyk(m.jazyk);
        this.nastavitVysetreni(m.vysetreni);
        this.udalost({ typ: 'pamet', akce: 'smazano_vse', fakt: '' });
        this.log('Přijat pokyn k vydání medvídka.');
        ack(true);
        const navsteva = this.navsteva;
        if (m.zacit === true) {
          await spi(500);
          if (navsteva === this.navsteva) void this.rozhovor();
        }
        break;
      }
      case 'vratit':
        this.resetNavstevy();
        this.udalost({ typ: 'pamet', akce: 'smazano_vse', fakt: '' });
        this.log('Medvídek vrácen. Údaje z návštěvy jsou smazané.');
        ack(true);
        this.posliStav();
        break;
      case 'najit':
        this.log('Medvídek bliká bíle a pípá.');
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
        if (!celeCislo(m.hodnota, 100)) { ack(false, 'Neplatná hlasitost.'); break; }
        this.cfg.hlasitost = m.hodnota;
        this.log(`Hlasitost ${this.cfg.hlasitost} %.`);
        ack(true);
        break;
      case 'restart':
        ack(true);
        this.log('Restartuji…');
        this.ws?.close();
        break;
      case 'odparovat':
        ack(true);
        this.zapomenout();
        this.log('Odpárováno. Přístupový údaj je smazaný.');
        break;
      case 'ota':
        if (this.vRozhovoru) { ack(false, 'Během rozhovoru nelze aktualizovat.'); break; }
        if (!this.prihlaseni || !adresaOta(SERVER, m.url)) {
          ack(false, 'Firmware lze stáhnout jen z vybraného Centra.');
          this.log('Adresa aktualizace byla odmítnuta.');
          break;
        }
        ack(true);
        void this.ota(m.url, this.prihlaseni.token, this.spojeni.signal);
        break;
      case 'faze': {
        const krok = krokySimulatoru(this.cfg.vysetreni).find((k) => k === m.faze);
        if (!this.maDite || !krok) { ack(false, 'Krok nepatří k aktuálnímu vyšetření.'); break; }
        ack(true);
        void this.krok(krok, 'aplikace');
        break;
      }
      case 'souhrn':
        ack(true);
        this.poslatSouhrn();
        break;
      case 'rict': {
        if (typeof m.text !== 'string') { ack(false, 'Chybí text zprávy.'); break; }
        ack(true);
        this.log('Přijata zpráva od sestry.');
        this.udalost({ typ: 'replika', kdo: 'sestra', text: m.text.slice(0, 500), ts: ts() });
        break;
      }
      default:
        ack(false, 'Neznámý příkaz.');
    }
  }

  /* ---------------------------------------- FÁZE 5: vyšetření, strach, souhrn */
  /** FÁZE 6: dítě o něco požádá → upozornění s prosbou a vzkazem (opakuje se do upozorneni_ack) */
  private async prosba() {
    const navsteva = this.navsteva;
    const uk = this.cfg.jazyk === 'uk';
    const dite = uk ? 'Мені холодно.' : 'Je mi zima.';
    this.stav = 'poslouchá'; this.posliStav();
    await spi(1500);
    if (navsteva !== this.navsteva || this.ukoncit) return;
    this.posledniDite = dite;
    this.udalost({ typ: 'replika', kdo: 'dite', text: dite, ts: ts(), stt_ms: nahodne(250, 600) });
    const id = `${this.mac.slice(-5).replace(':', '')}-p${Date.now()}`;
    const msg = { typ: 'upozorneni', id, uroven: 'info', popis: 'Dítě prosí o deku', citace: dite, volat: true, prosba: true, vzkaz: 'Je mu zima, chce deku', ts: ts() };
    this.upozorneni.set(id, msg);
    if (this.sparovan) this.posli(msg);
    this.log('Odeslána prosba.');
    this.stav = 'mluví'; this.posliStav();
    this.hugoVeta({ cs: 'Poprosím sestřičku o deku.', uk: 'Я попрошу медсестру принести тобі ковдру.' });
    await spi(2500);
  }

  // Přeruší i rozpracované kroky a rozhovory, aby po návratu z časovače nezasáhly do další návštěvy.
  private resetNavstevy(smazatUpozorneni = true) {
    this.navsteva++;
    this.ukoncit = true;
    this.vRozhovoru = false;
    this.stav = 'klid';
    this.cfg.vydan = false;
    this.cfg.vysetreni = '';
    this.cfg.jazyk = 'cs';
    this.posledniDite = '';
    if (smazatUpozorneni) this.upozorneni.clear();
    this.resetVysetreni();
  }

  private nastavitVysetreni(kod: unknown) {
    const vysetreni = typeof kod === 'string' && krokySimulatoru(kod).length ? kod : '';
    if (vysetreni !== this.cfg.vysetreni) this.resetVysetreni();
    this.cfg.vysetreni = vysetreni;
  }

  private resetVysetreni() {
    this.faze = null; this.dychani = false; this.dychaniDo = 0; this.strachPred = null; this.strachPo = null;
  }

  /** Hugova věta v jazyce dítěte; u jiného jazyka než čeština s českým překladem (PROTOCOL 7d). */
  private hugoVeta(v: Veta, navic: Record<string, unknown> = {}) {
    const uk = this.cfg.jazyk === 'uk';
    const text = uk ? v.uk : v.cs;
    this.udalost({ typ: 'replika', kdo: 'hugo', text, ts: ts(), claude_ms: nahodne(600, 1200), tts_ms: nahodne(280, 500), ...(uk ? { preklad: v.cs } : {}), ...navic });
  }

  private zmeritStrach(kdy: 'pred' | 'po', hodnota: number) {
    if (kdy === 'pred') this.strachPred = hodnota; else this.strachPo = hodnota;
    this.udalost({ typ: 'strach', hodnota, kdy, faze: this.faze ?? undefined, ts: ts() });
    this.log('Odesláno hodnocení obav.');
    this.posliStav();
  }

  /** Další krok, jako když sestřička stiskne K2 na medvídkovi. */
  dalsiKrok() {
    const kroky = krokySimulatoru(this.cfg.vysetreni);
    if (!this.maDite || !kroky.length) {
      this.log('K2 nemá další krok. Není přiřazeno vyšetření.');
      return;
    }
    const i = this.faze ? kroky.indexOf(this.faze) : -1;
    if (i >= kroky.length - 1) { this.log('K2 je na posledním kroku.'); return; }
    void this.krok(kroky[i + 1], 'K2');
  }

  private async krok(f: Krok, odkud: 'aplikace' | 'K2') {
    const navsteva = this.navsteva;
    this.faze = f;
    const plati = () => this.navsteva === navsteva && this.faze === f;
    this.udalost({ typ: 'faze', faze: f, ts: ts() });
    this.log(`${KROK_POPIS[f]} (${odkud === 'K2' ? 'tlačítko K2' : 'z aplikace'}).`);
    if (f === 'priprava' && this.strachPred === null) {
      this.hugoVeta(OTAZKA_STRACH);
      await spi(2500);
      if (!plati()) return;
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
      while (Date.now() < konec && plati() && this.dychaniDo === konec) {
        await spi(7000);
        if (!plati() || this.dychaniDo !== konec) return;
        this.hugoVeta(DYCHANI);
      }
      if (!plati() || this.dychaniDo !== konec) return;
      this.dychani = false;
    }
    if (f === 'hotovo') {
      this.dychani = false;
      this.posliStav();
      await spi(3000);
      if (!plati()) return;
      this.zmeritStrach('po', 1);
      await spi(1500);
      if (!plati()) return;
      this.poslatSouhrn();
    }
    this.stav = 'klid';
    this.posliStav();
  }

  private poslatSouhrn() {
    const pred = this.strachPred ?? 'nezjištěno';
    const po = this.strachPo ?? 'nezjištěno';
    const text = `Ukázkový souhrn. Obavy před vyšetřením ${pred}, po vyšetření ${po}.`;
    this.udalost({ typ: 'souhrn', text, ...(this.strachPred === null ? {} : { strach_pred: this.strachPred }), ...(this.strachPo === null ? {} : { strach_po: this.strachPo }), ts: ts() });
    this.log('Souhrn pro sestru odeslán.');
  }

  private async ota(url: string, token: string, signal: AbortSignal) {
    let bajty = 0;
    try { bajty = await stahnoutOta(SERVER, url, token, signal); }
    catch { /* Adresa ani podrobnosti síťové chyby do výpisu nepatří. */ }
    if (signal.aborted || !this.sparovan) return;
    const zprava = bajty ? `Staženo ${bajty} B. Simulátor firmware neinstaluje.` : 'Stažení firmwaru se nezdařilo.';
    this.log(zprava);
    this.udalost({ typ: 'ota', ok: bajty > 0, zprava });
  }

  private async rozhovor() {
    if (this.vRozhovoru || !this.sparovan) return;
    const navsteva = this.navsteva;
    this.vRozhovoru = true;
    this.ukoncit = false;
    const zacatek = Date.now();
    let kol = 0;
    const s = SCENARE[this.scenar];
    this.log('Rozhovor začal.');
    this.udalost({ typ: 'rozhovor_start', ts: ts() });
    if (CHYBA) {
      this.udalost({ typ: 'chyba', faze: 'soniox', zprava: 'Soniox neodpověděl do 5 s (simulace).', ts: ts() });
      this.log('Simulovaná chyba rozpoznávání řeči.');
    }
    this.udalost({ typ: 'replika', kdo: 'system', text: 'Dítě vzalo Huga do ruky, Hugo začíná rozhovor', ts: ts() });
    if (this.cfg.jazyk === 'uk') {
      for (const r of SCENAR_UK) {
        if (this.ukoncit) break;
        this.stav = 'poslouchá'; this.posliStav();
        await spi(nahodne(1500, 3000));
        if (navsteva !== this.navsteva) return;
        if (this.ukoncit) break;
        this.posledniDite = r.dite;
        this.udalost({ typ: 'replika', kdo: 'dite', text: r.dite, ts: ts(), stt_ms: nahodne(250, 600) });
        this.stav = 'mluví'; this.posliStav();
        await spi(nahodne(700, 1300));
        if (navsteva !== this.navsteva) return;
        if (this.ukoncit) break;
        this.udalost({ typ: 'replika', kdo: 'hugo', text: r.hugo, preklad: r.hugoCs, preklad_dite: r.diteCs, ts: ts(), claude_ms: nahodne(600, 1200), tts_ms: nahodne(280, 500) });
        kol += 2;
        if (kol === 2 && this.strachPred === null && this.cfg.vysetreni) {
          await spi(1500);
          if (navsteva !== this.navsteva) return;
          if (this.ukoncit) break;
          this.zmeritStrach('pred', 4);
        }
      }
      if (!this.ukoncit) await this.prosba();
      if (navsteva !== this.navsteva) return;
    }
    for (const r of this.cfg.jazyk === 'uk' ? [] : s.repliky) {
      if (this.ukoncit) break;
      if (kol === 4 && this.strachPred === null && this.cfg.vysetreni) {
        this.hugoVeta(OTAZKA_STRACH);
        await spi(2000);
        if (navsteva !== this.navsteva) return;
        if (this.ukoncit) break;
        this.zmeritStrach('pred', this.scenar === 1 ? 5 : 3);
      }
      if (kol === 6) await this.prosba();
      if (navsteva !== this.navsteva) return;
      if (this.ukoncit) break;
      if (r.kdo === 'dite') {
        this.stav = 'poslouchá'; this.posliStav();
        await spi(nahodne(1500, 3500));
        if (navsteva !== this.navsteva) return;
        if (this.ukoncit) break;
        this.posledniDite = r.text;
        this.udalost({ typ: 'replika', kdo: 'dite', text: r.text, ts: ts(), stt_ms: nahodne(250, 600) });
      } else {
        this.stav = 'přemýšlí'; this.posliStav();
        const claude = nahodne(650, 1400);
        await spi(claude);
        if (navsteva !== this.navsteva) return;
        if (this.ukoncit) break;
        const z = extractTags(r.text);
        for (const f of z.pamatuj) this.udalost({ typ: 'pamet', akce: 'pridano', fakt: f });
        for (const u of z.upozorneni) {
          const id = `${this.mac.slice(-5).replace(':', '')}-${Date.now()}`;
          const msg = { typ: 'upozorneni', id, uroven: u.uroven, popis: u.popis, citace: this.posledniDite, ...(r.volat === undefined ? {} : { volat: r.volat }), ts: ts() };
          this.upozorneni.set(id, msg);
          if (this.sparovan) this.posli(msg);
          this.log('Odesláno upozornění personálu.');
        }
        this.stav = 'mluví'; this.posliStav();
        this.udalost({ typ: 'replika', kdo: 'hugo', text: z.text, ts: ts(), claude_ms: claude, tts_ms: nahodne(280, 520) });
        await spi(Math.min(6000, 600 + z.text.length * 55));
        if (navsteva !== this.navsteva) return;
        if (this.ukoncit) break;
      }
      kol++;
    }
    this.stav = 'klid';
    this.vRozhovoru = false;
    this.udalost({ typ: 'rozhovor_konec', duvod: this.ukoncit ? 'ukonceno' : 'ticho', delka_s: Math.round((Date.now() - zacatek) / 1000), kol, ts: ts() });
    this.posliStav();
    this.log('Rozhovor skončil.');
    if (DOKOLA && !this.ukoncit) {
      await spi(20000);
      if (this.navsteva === navsteva && !this.ukoncit) void this.rozhovor();
    }
  }
}

/* ----------------------------------------------------------------- běh */
console.log(`Simulátor HUGO. Počet medvídků ${POCET}, rychlost ${RYCHLOST}×, server ${SERVER}`);
console.log('Rozhovor spustíte v Centru tlačítkem „Vydat a začít“ nebo volbou --hned při spuštění simulátoru. Simulaci ukončíte pomocí Ctrl+C.');
process.on('SIGINT', () => { console.log('\nKonec simulace.'); process.exit(0); });
console.log('Tlačítko K2 (další krok vyšetření): napište „k2“ a Enter (první medvídek s dítětem), nebo „k2 hugo-02“.');
readline.createInterface({ input: process.stdin }).on('line', (radek) => {
  const [prikaz, kdo] = radek.trim().split(/\s+/);
  if (prikaz?.toLowerCase() !== 'k2') return;
  const m = kdo ? medvidci.find((x) => x.jmenoId === kdo) : medvidci.find((x) => x.maDite);
  if (!m) { console.log('Žádný medvídek nemá přiřazené dítě. Nejdřív v Centru vydejte medvídka.'); return; }
  m.dalsiKrok();
});
for (let i = 0; i < POCET; i++) {
  void new FalesnyMedvidek(`02:48:55:47:4F:0${i + 1}`, i).spustit();
}
