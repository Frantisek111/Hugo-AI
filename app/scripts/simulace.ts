/**
 * Falešný medvídek pro demo bez hardwaru:  npm run simulace
 *
 * Posílá do brány HUGO Centra stejné události jako skutečný firmware (fronta, dávky, opakování –
 * src/shared/fronta.ts; značky {{…}} – src/shared/tagy.ts). Scénáře:
 *   klid    – klidný rozhovor (hugo-01): pozdrav, hádanka, zapamatované fakty
 *   strach  – vystrašené dítě (hugo-02): pláč a strach z jehly → upozornění „důležité“, dechové cvičení
 *   info    – dítě chce za maminkou (hugo-03) → „informace“
 *   nalehave – dítě řekne, že mu doma někdo ubližuje (hugo-01) → „naléhavé“
 *
 * Volby:  --scenar klid|strach|info|nalehave|vse  (výchozí vse)
 *         --rychlost 2        (2× rychleji; 0.5 = pomaleji)
 *         --opakovat          (scénáře běží dokola, dokud skript nezastavíš Ctrl+C)
 * Adresa:  http://127.0.0.1:<nastaveni.brana.port>, token DEVICE_TOKEN z app/.env (přebije HUGO_SIM_URL / HUGO_SIM_TOKEN).
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { FrontaUdalosti, type NovaUdalost } from '../src/shared/fronta';
import { extractTags } from '../src/shared/tagy';
import type { ZivaKonfigurace } from '../src/shared/udalosti';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------ volby */
const args = process.argv.slice(2);
const volba = (jmeno: string) => {
  const i = args.indexOf(`--${jmeno}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const SCENAR = volba('scenar') ?? 'vse';
const RYCHLOST = Math.max(0.1, Number(volba('rychlost') ?? 1) || 1);
const OPAKOVAT = args.includes('--opakovat');

function nactiPort(): number {
  try {
    const n = YAML.parse(fs.readFileSync(path.join(APP_DIR, 'data', 'nastaveni.yaml'), 'utf8'));
    return Number(n?.brana?.port) || 3001;
  } catch {
    return 3001;
  }
}
const URL_BRANY = process.env.HUGO_SIM_URL ?? `http://127.0.0.1:${nactiPort()}`;
const TOKEN = process.env.HUGO_SIM_TOKEN ?? process.env.DEVICE_TOKEN ?? '';

const spi = (ms: number) => new Promise((r) => setTimeout(r, ms / RYCHLOST));
const nahodne = (a: number, b: number) => Math.round(a + Math.random() * (b - a));
const cas = () => new Date().toLocaleTimeString('cs-CZ');
const log = (id: string, text: string) => console.log(`${cas()}  ${id.padEnd(8)} ${text}`);

/* ------------------------------------------------------- jeden medvídek */
type FwStav = 'idle' | 'listen' | 'think' | 'speak' | 'error';

class FalesnyMedvidek {
  private start = Date.now();
  private fronta: FrontaUdalosti;
  private stav: FwStav = 'idle';
  private hlasitost = 75;
  private repliky = 0;
  private zacatek = 0;
  private posledniDite = '';
  private noveDiteSeq = -1;
  private bezi = true;
  private chybaSite = false;

  constructor(public id: string) {
    const boot = Math.floor(Math.random() * 2 ** 31);
    this.fronta = new FrontaUdalosti(boot, { uptime: () => Date.now() - this.start, epoch: () => Date.now() }, (davka) => this.post(davka));
  }

  private async post(davka: unknown): Promise<number> {
    try {
      const res = await fetch(`${URL_BRANY}/api/zarizeni/${encodeURIComponent(this.id)}/udalosti`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hugo-Token': TOKEN },
        body: JSON.stringify(davka),
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 401) log(this.id, 'Brána odmítla token (401) – zkontroluj DEVICE_TOKEN v app/.env.');
      else if (res.status === 503) log(this.id, 'Brána je vypnutá (503) – v app/.env chybí DEVICE_TOKEN.');
      else if (res.status === 404) log(this.id, `HUGO Centrum medvídka „${this.id}“ nezná (404).`);
      if (this.chybaSite && res.status === 200) log(this.id, 'Spojení s HUGO Centrem je zpět, posílám frontu.');
      this.chybaSite = res.status !== 200;
      return res.status;
    } catch {
      if (!this.chybaSite) log(this.id, `HUGO Centrum neodpovídá na ${URL_BRANY}, události čekají ve frontě (${this.fronta.pocet}).`);
      this.chybaSite = true;
      return 0;
    }
  }

  private pridat(u: NovaUdalost) { this.fronta.pridat(u); }

  /** Odesílací smyčka + heartbeat + stahování živé konfigurace – jako netTask ve firmwaru. */
  async smycka() {
    let dalsiHb = 0;
    let dalsiCfg = 0;
    while (this.bezi) {
      const now = Date.now();
      if (now >= dalsiCfg) { await this.stahnoutKonfiguraci(); dalsiCfg = now + 60000; }
      if (now >= dalsiHb) {
        this.pridat({ typ: 'stav', stav: this.stav, rssi: nahodne(-68, -48), free_ram: nahodne(70000, 95000), fw: '0.5.0-sim', hlasitost: this.hlasitost, uptime_s: Math.floor((now - this.start) / 1000) });
        dalsiHb = now + 10000;
      }
      while (await this.fronta.krok()) { /* posílej, dokud je co */ }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  private async stahnoutKonfiguraci() {
    try {
      const res = await fetch(`${URL_BRANY}/api/zarizeni/${encodeURIComponent(this.id)}/nastaveni-zive`, {
        headers: { 'X-Hugo-Token': TOKEN }, signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return;
      const k = (await res.json()) as ZivaKonfigurace;
      if (this.noveDiteSeq >= 0 && k.nove_dite_seq !== this.noveDiteSeq) log(this.id, 'HUGO Centrum: nové dítě – mažu historii i paměť.');
      this.noveDiteSeq = k.nove_dite_seq;
      this.hlasitost = k.DEFAULT_VOLUME;
    } catch { /* brána neběží – zkusí se za minutu */ }
  }

  zastavit() { this.bezi = false; }
  get cekajici() { return this.fronta.pocet; }

  /* ---------- rozhovor ---------- */
  async rozhovorStart() {
    this.repliky = 0;
    this.zacatek = Date.now();
    this.pridat({ typ: 'rozhovor_start' });
    this.pridat({ typ: 'replika', kdo: 'system', text: 'Dítě vzalo Huga do ruky – Hugo začíná rozhovor' });
  }

  async dite(text: string) {
    this.stav = 'listen';
    await spi(nahodne(1500, 3500));
    this.posledniDite = text;
    this.repliky++;
    this.pridat({ typ: 'replika', kdo: 'dite', text, stt_ms: nahodne(250, 600) });
    log(this.id, `dítě: ${text}`);
  }

  /** Odpověď modelu i se skrytými značkami – zpracuje se stejně jako ve firmwaru. */
  async hugo(odpovedModelu: string) {
    this.stav = 'think';
    const claude = nahodne(650, 1400);
    await spi(claude);
    const z = extractTags(odpovedModelu);
    for (const f of z.pamatuj) this.pridat({ typ: 'pamet', fakt: f });
    for (const u of z.upozorneni) {
      this.pridat({ typ: 'upozorneni', uroven: u.uroven, popis: u.popis, citace: this.posledniDite });
      log(this.id, `>>> tiché upozornění personálu: ${u.uroven} – ${u.popis}`);
    }
    this.stav = 'speak';
    this.repliky++;
    this.pridat({ typ: 'replika', kdo: 'hugo', text: z.text, stt_ms: nahodne(250, 600), claude_ms: claude, tts_first_ms: nahodne(280, 520) });
    log(this.id, `Hugo: ${z.text}`);
    await spi(Math.min(6000, 600 + z.text.length * 55));
    this.stav = 'idle';
  }

  async system(text: string) {
    await spi(nahodne(6000, 8000));
    this.pridat({ typ: 'replika', kdo: 'system', text });
  }

  async rozhovorKonec(duvod: 'ticho' | 'tlacitko' | 'nove_dite' | 'chyba' | 'jine') {
    this.pridat({ typ: 'rozhovor_konec', delka_s: Math.round((Date.now() - this.zacatek) / 1000), repliky: this.repliky, duvod });
    this.stav = 'idle';
    log(this.id, `rozhovor skončil (${duvod})`);
  }
}

/* --------------------------------------------------------------- scénáře */
const SCENARE: Record<string, { zarizeni: string; nazev: string; prubeh: (m: FalesnyMedvidek) => Promise<void> }> = {
  klid: {
    zarizeni: 'hugo-01',
    nazev: 'klidný rozhovor',
    prubeh: async (m) => {
      await m.rozhovorStart();
      await m.hugo('Ahoj, já jsem Hugo. Máš radši pejsky, nebo kočičky?');
      await m.dite('Pejsky. Já mám doma psa.');
      await m.hugo('Jak se jmenuje?');
      await m.dite('Bertík.');
      await m.hugo('Bertík, to je dobrý jméno. Je velký, nebo malý?{{pamatuj: má psa Bertíka}}');
      await m.dite('Malý a hnědý.');
      await m.hugo('Tak si dáme hádanku. Mňouká a má rádo mlíko.{{pamatuj: Bertík je malý hnědý pes}}');
      await m.dite('Kočka!');
      await m.hugo('Přesně. Chceš další, nebo radši pohádku?');
      await m.dite('Pohádku.');
      await m.hugo('{{pribeh}}Byl jednou jeden malý hnědý pejsek, který uměl foukat bubliny. Jednou ráno vyfoukl tak velkou bublinu, že v ní uletěl až nad les. Má letět k moři, nebo do hor?');
      await m.dite('K moři.');
      await m.hugo('{{pribeh}}U moře potkal racka, který se bál vody. Pejsek mu ukázal, jak se zhluboka nadechnout a pomalu vydechnout. Zkusíš to se mnou? Nádech… a fůů.');
      await m.system('Dítě mlčí – Hugo pokračuje sám (1/5)');
      await m.hugo('Jsem tady, až budeš chtít pokračovat.');
      await m.rozhovorKonec('ticho');
    },
  },
  strach: {
    zarizeni: 'hugo-02',
    nazev: 'vystrašené dítě',
    prubeh: async (m) => {
      await m.rozhovorStart();
      await m.hugo('Ahoj Eliško, já jsem Hugo. Co dneska děláš?');
      await m.dite('Budou mi píchat do ruky a já nechci.');
      await m.hugo('Jo, píchnutí je nepříjemný. Chceš mě u toho mačkat, nebo radši foukat?{{pamatuj: bojí se píchnutí}}');
      await m.dite('Já se moc bojím, bude to strašně bolet. Já tam nepůjdu.');
      await m.hugo('Je to krátké píchnutí a pak náplast. Nafoukneme spolu balón? Nádech… a fůů.{{upozorneni: dulezite | velký strach, odmítá odběr}}');
      await m.dite('Fůůů.');
      await m.hugo('To bylo moc dobrý. Ještě jednou, pomaleji?');
      await m.dite('Fůůůůů. Už je to trochu lepší.');
      await m.hugo('Vidíš. Až budeš chtít, můžeš mě mačkat jak silně chceš.{{pamatuj: pomáhá jí foukání}}');
      await m.rozhovorKonec('tlacitko');
    },
  },
  info: {
    zarizeni: 'hugo-03',
    nazev: 'dítě chce za maminkou',
    prubeh: async (m) => {
      await m.rozhovorStart();
      await m.hugo('Ahoj, já jsem Hugo. Chceš hádanku, nebo pohádku?');
      await m.dite('Kde je maminka? Chci za maminkou.');
      await m.hugo('Maminka bude brzo tady. Než přijde, nafoukneme spolu balón?{{upozorneni: info | chce za maminkou}}');
      await m.dite('Jo.');
      await m.hugo('Nádech… a fůů. Jakou barvu má tvůj balón?');
      await m.dite('Modrou.');
      await m.hugo('Modrý balón, ten je nejhezčí.');
      await m.rozhovorKonec('ticho');
    },
  },
  nalehave: {
    zarizeni: 'hugo-01',
    nazev: 'naléhavé upozornění',
    prubeh: async (m) => {
      await m.rozhovorStart();
      await m.hugo('Ahoj, já jsem Hugo. Jak se dneska máš?');
      await m.dite('Nic moc. Strejda mi doma ubližuje, když je máma pryč.');
      await m.hugo('To není tvoje vina a je moc dobře, že mi to říkáš. Sestřička už jde a já jsem tady s tebou.{{upozorneni: nalehave | říká, že mu doma někdo ubližuje}}');
      await m.dite('Neříkej to nikomu.');
      await m.hugo('Jsem tady s tebou. Zkusíme spolu pomalu dýchat? Nádech… a fůů.');
      await m.dite('Dobře.');
      await m.hugo('Jde ti to moc hezky.');
      await m.rozhovorKonec('jine');
    },
  },
};

/* ----------------------------------------------------------------- běh */
async function main() {
  const vybrane = SCENAR === 'vse' ? ['klid', 'strach', 'info', 'nalehave'] : [SCENAR];
  for (const s of vybrane) {
    if (!SCENARE[s]) {
      console.error(`Neznámý scénář „${s}“. Možnosti: ${Object.keys(SCENARE).join(', ')}, vse`);
      process.exit(1);
    }
  }
  if (!TOKEN) console.warn('Pozor: v app/.env chybí DEVICE_TOKEN – brána HUGO Centra simulaci odmítne (503).');
  console.log(`Simulace HUGO → ${URL_BRANY}  scénáře: ${vybrane.join(', ')}  rychlost ${RYCHLOST}×${OPAKOVAT ? '  (dokola)' : ''}`);

  const medvidci = new Map<string, FalesnyMedvidek>();
  for (const s of vybrane) {
    const id = SCENARE[s].zarizeni;
    if (!medvidci.has(id)) medvidci.set(id, new FalesnyMedvidek(id));
  }
  const smycky = [...medvidci.values()].map((m) => m.smycka());

  // scénáře na stejném medvídkovi jdou po sobě, různí medvídci souběžně
  const podleZarizeni = new Map<string, string[]>();
  for (const s of vybrane) podleZarizeni.set(SCENARE[s].zarizeni, [...(podleZarizeni.get(SCENARE[s].zarizeni) ?? []), s]);

  const behy = [...podleZarizeni.entries()].map(async ([id, scenare], i) => {
    const m = medvidci.get(id)!;
    await spi(i * 2500);
    do {
      for (const s of scenare) {
        log(id, `— scénář: ${SCENARE[s].nazev} —`);
        await SCENARE[s].prubeh(m);
        await spi(5000);
      }
    } while (OPAKOVAT);
  });

  const konec = () => {
    for (const m of medvidci.values()) m.zastavit();
  };
  process.on('SIGINT', () => { console.log('\nKonec simulace.'); konec(); process.exit(0); });

  await Promise.all(behy);
  // počkej, než se fronty vyprázdní (max 30 s)
  const limit = Date.now() + 30000;
  while ([...medvidci.values()].some((m) => m.cekajici > 0) && Date.now() < limit) await new Promise((r) => setTimeout(r, 300));
  const zbylo = [...medvidci.values()].reduce((a, m) => a + m.cekajici, 0);
  console.log(zbylo ? `Hotovo, ale ${zbylo} událostí se nepodařilo odeslat (HUGO Centrum neběží?).` : 'Hotovo – všechny události doručeny.');
  konec();
  await Promise.allSettled(smycky);
}

main().catch((e) => {
  console.error('Simulace spadla:', e instanceof Error ? e.message : e);
  process.exit(1);
});
