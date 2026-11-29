import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UKAZKA_CS, VOICE_ID_VZOR, type HlasEleven, type SeznamHlasu } from '../../shared/hlas.js';

const URL_HLASY = 'https://api.elevenlabs.io/v1/voices';
const URL_TTS = 'https://api.elevenlabs.io/v1/text-to-speech';
const CACHE_HLASU_MS = 10 * 60_000;
const CACHE_CHYBNEHO_SEZNAMU_MS = 45_000;
const LIMIT_TTS_MS = 60_000;
const LIMIT_TTS_POCET = 5;
const LIMIT_STAV_MS = 60_000;
const LIMIT_STAV_POCET = 60;
const LIMIT_ZKOUSKA_MS = 5_000;
const MAX_CACHE_HLASU = 200;
const MAX_MP3_BYTES = 5 * 1024 * 1024;

export class HlasChyba extends Error {
  constructor(readonly statusCode: number, message: string, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

interface HlasSluzbaVolby {
  dataDir: string;
  apiKey: () => string;
  fetch?: typeof fetch;
  now?: () => number;
  limitTtsZaMinutu?: number;
}

interface Limit { zacatek: number; pocet: number }

function textHodnota(value: unknown, max = 120): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

function previewUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/eleven-public-prod/')
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

async function prectiAudio(response: Response): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const casti: Buffer[] = [];
  let delka = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      delka += value.byteLength;
      if (delka > MAX_MP3_BYTES) {
        try { await reader.cancel(); } catch { /* stream může být už zavřený */ }
        throw new HlasChyba(502, 'Ukázka je příliš velká.');
      }
      casti.push(Buffer.from(value));
    }
    return Buffer.concat(casti, delka);
  } catch (error) {
    if (error instanceof HlasChyba) throw error;
    throw new HlasChyba(503, 'Českou ukázku se nepodařilo přečíst.');
  } finally {
    reader.releaseLock();
  }
}

function mapujHlas(value: unknown): HlasEleven | null {
  if (!value || typeof value !== 'object') return null;
  const hlas = value as Record<string, unknown>;
  const voice_id = typeof hlas.voice_id === 'string' ? hlas.voice_id.trim() : null;
  const jmeno = textHodnota(hlas.name, 120);
  if (!voice_id || !VOICE_ID_VZOR.test(voice_id) || !jmeno) return null;
  const labels = hlas.labels && typeof hlas.labels === 'object' ? hlas.labels as Record<string, unknown> : {};
  return {
    voice_id,
    jmeno,
    pohlavi: textHodnota(labels.gender, 80),
    vek: textHodnota(labels.age, 80),
    prizvuk: textHodnota(labels.accent, 100),
    popis: textHodnota(labels.description, 180),
    preview_url: previewUrl(hlas.preview_url),
  };
}

/** Serverový adaptér ElevenLabs. Klíč nikdy neopouští tento modul a chyby upstreamu se ven nepropagují. */
export class HlasovaSluzba {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly cacheDir: string;
  private seznamCache?: { do: number; hodnota: SeznamHlasu };
  private seznamChybaCache?: { do: number; chyba: HlasChyba };
  private nacitaniSeznamu?: Promise<SeznamHlasu>;
  private readonly nacitaniUkazek = new Map<string, Promise<Buffer>>();
  private readonly limity = new Map<string, Limit>();
  private readonly limityStavu = new Map<string, Limit>();
  private readonly limityZkousek = new Map<string, number>();

  constructor(private readonly volby: HlasSluzbaVolby) {
    this.fetchImpl = volby.fetch ?? globalThis.fetch;
    this.now = volby.now ?? Date.now;
    this.cacheDir = path.join(volby.dataDir, 'hlasy');
  }

  async seznam(): Promise<SeznamHlasu> {
    const klic = this.volby.apiKey().trim();
    if (!klic) return { klic: false, hlasy: [] };
    const ted = this.now();
    if (this.seznamCache && this.seznamCache.do > ted) return structuredClone(this.seznamCache.hodnota);
    if (this.seznamChybaCache && this.seznamChybaCache.do > ted) {
      const { statusCode, message } = this.seznamChybaCache.chyba;
      throw new HlasChyba(statusCode, message);
    }
    if (this.nacitaniSeznamu) return structuredClone(await this.nacitaniSeznamu);

    const nacitani = (async () => {
      try {
        const odpoved = await this.fetchImpl(URL_HLASY, {
          headers: { 'xi-api-key': klic, accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
          redirect: 'error',
        });
        if (!odpoved.ok) throw new HlasChyba(503, 'Seznam hlasů ElevenLabs není dostupný.');
        let payload: unknown;
        try { payload = await odpoved.json(); } catch { throw new HlasChyba(503, 'Seznam hlasů ElevenLabs není čitelný.'); }
        if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { voices?: unknown }).voices)) {
          throw new HlasChyba(503, 'Seznam hlasů ElevenLabs má neplatný formát.');
        }
        const hlasy = ((payload as { voices: unknown[] }).voices).map(mapujHlas).filter((v): v is HlasEleven => v !== null);
        const hodnota: SeznamHlasu = { klic: true, hlasy };
        this.seznamCache = { do: this.now() + CACHE_HLASU_MS, hodnota };
        this.seznamChybaCache = undefined;
        return hodnota;
      } catch (error) {
        const chyba = error instanceof HlasChyba ? error : new HlasChyba(503, 'Seznam hlasů ElevenLabs se nepodařilo načíst.');
        this.seznamChybaCache = { do: this.now() + CACHE_CHYBNEHO_SEZNAMU_MS, chyba };
        throw chyba;
      }
    })();
    this.nacitaniSeznamu = nacitani;
    try { return structuredClone(await nacitani); }
    finally { if (this.nacitaniSeznamu === nacitani) this.nacitaniSeznamu = undefined; }
  }

  /** Jen veřejná jména aktivních hlasů a informace o dostupnosti; seznam účtu zůstává správci. */
  async hlasInfo(voiceId: string): Promise<{ existuje: boolean | null; jmeno: string | null }> {
    if (!VOICE_ID_VZOR.test(voiceId)) return { existuje: false, jmeno: null };
    try {
      const seznam = await this.seznam();
      if (!seznam.klic) return { existuje: null, jmeno: null };
      const hlas = seznam.hlasy.find((hlas) => hlas.voice_id === voiceId);
      return { existuje: Boolean(hlas), jmeno: hlas?.jmeno ?? null };
    } catch {
      return { existuje: null, jmeno: null };
    }
  }

  /** true / false, nebo null když chybí klíč či seznam účtu není dostupný. */
  async hlasVUctu(voiceId: string): Promise<boolean | null> {
    return (await this.hlasInfo(voiceId)).existuje;
  }

  kontrolovatStav(ip: string): void {
    this.kontrolovatLimit(this.limityStavu, ip, LIMIT_STAV_MS, LIMIT_STAV_POCET, 'Kontrola hlasu je příliš častá.');
  }

  kontrolovatZkousku(deviceId: string): void {
    const ted = this.now();
    const dalsi = this.limityZkousek.get(deviceId) ?? 0;
    if (ted < dalsi) throw new HlasChyba(429, 'Zkoušku hlasu lze zopakovat za chvíli.', Math.max(1, Math.ceil((dalsi - ted) / 1000)));
    if (this.limityZkousek.size > 1000) {
      for (const [id, limit] of this.limityZkousek) if (limit <= ted) this.limityZkousek.delete(id);
    }
    this.limityZkousek.set(deviceId, ted + LIMIT_ZKOUSKA_MS);
  }

  async ukazkaCs(voiceId: string, ip: string): Promise<Buffer> {
    // ID se ověřuje dřív než se sestaví cesta nebo URL.
    if (!VOICE_ID_VZOR.test(voiceId)) throw new HlasChyba(400, 'ID hlasu má neplatný formát.');
    const soubor = path.join(this.cacheDir, `${voiceId}.mp3`);
    try {
      const info = fs.lstatSync(soubor);
      if (info.isFile() && info.size > 0 && info.size <= MAX_MP3_BYTES) {
        const data = fs.readFileSync(soubor);
        const ted = new Date();
        try { fs.utimesSync(soubor, ted, ted); } catch { /* obnova mtime je jen kvůli úklidu LRU cache */ }
        return data;
      }
      fs.rmSync(soubor, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new HlasChyba(500, 'Ukázku se nepodařilo načíst.');
    }

    const probihajici = this.nacitaniUkazek.get(voiceId);
    if (probihajici) return Buffer.from(await probihajici);
    if (!this.povolitTts(ip)) throw new HlasChyba(429, 'Ukázek je příliš mnoho. Zkuste to znovu za chvíli.', 60);

    const nacitani = this.vytvoritUkazku(voiceId);
    this.nacitaniUkazek.set(voiceId, nacitani);
    try { return Buffer.from(await nacitani); }
    finally { if (this.nacitaniUkazek.get(voiceId) === nacitani) this.nacitaniUkazek.delete(voiceId); }
  }

  private povolitTts(ip: string): boolean {
    try {
      this.kontrolovatLimit(this.limity, ip, LIMIT_TTS_MS, this.volby.limitTtsZaMinutu ?? LIMIT_TTS_POCET, 'Ukázek je příliš mnoho. Zkuste to znovu za chvíli.');
      return true;
    } catch {
      return false;
    }
  }

  private kontrolovatLimit(limity: Map<string, Limit>, klic: string, interval: number, pocetMax: number, zprava: string): void {
    const ted = this.now();
    const stary = limity.get(klic);
    if (stary && ted - stary.zacatek < interval) {
      if (stary.pocet >= pocetMax) throw new HlasChyba(429, zprava, Math.max(1, Math.ceil((stary.zacatek + interval - ted) / 1000)));
      stary.pocet++;
      return;
    }
    if (limity.size > 1000) {
      for (const [id, limit] of limity) if (ted - limit.zacatek >= interval) limity.delete(id);
    }
    limity.set(klic, { zacatek: ted, pocet: 1 });
  }

  private async vytvoritUkazku(voiceId: string): Promise<Buffer> {
    const klic = this.volby.apiKey().trim();
    if (!klic) throw new HlasChyba(503, 'Chybí nastavený klíč ElevenLabs.');
    let odpoved: Response;
    try {
      odpoved = await this.fetchImpl(`${URL_TTS}/${voiceId}`, {
        method: 'POST',
        headers: { 'xi-api-key': klic, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({ text: UKAZKA_CS, model_id: 'eleven_flash_v2_5', language_code: 'cs' }),
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      });
    } catch {
      throw new HlasChyba(503, 'Českou ukázku se nepodařilo vytvořit.');
    }
    if (!odpoved.ok) throw new HlasChyba(503, 'Českou ukázku se nepodařilo vytvořit.');
    const contentType = odpoved.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'audio/mpeg' && contentType !== 'audio/mp3') throw new HlasChyba(502, 'Ukázka nemá platný zvukový formát.');
    const delka = Number(odpoved.headers.get('content-length'));
    if (Number.isFinite(delka) && delka > MAX_MP3_BYTES) throw new HlasChyba(502, 'Ukázka je příliš velká.');
    const data = await prectiAudio(odpoved);
    if (!data.length || data.length > MAX_MP3_BYTES) throw new HlasChyba(502, 'Ukázka má neplatnou velikost.');

    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      this.uvolnitMistoVCache(voiceId);
      const docasny = path.join(this.cacheDir, `.${voiceId}.${randomUUID()}.tmp`);
      try {
        fs.writeFileSync(docasny, data, { flag: 'wx', mode: 0o600 });
        fs.renameSync(docasny, path.join(this.cacheDir, `${voiceId}.mp3`));
      } catch (error) {
        try { fs.rmSync(docasny, { force: true }); } catch { /* uklid best-effort */ }
        if (!fs.existsSync(path.join(this.cacheDir, `${voiceId}.mp3`))) throw error;
      }
    } catch {
      throw new HlasChyba(500, 'Ukázku se nepodařilo uložit.');
    }
    return data;
  }

  private uvolnitMistoVCache(voiceId: string): void {
    const soubory = fs.readdirSync(this.cacheDir, { withFileTypes: true })
      .filter((soubor) => soubor.isFile() && soubor.name.endsWith('.mp3') && VOICE_ID_VZOR.test(soubor.name.slice(0, -4)))
      .map((soubor) => ({ cesta: path.join(this.cacheDir, soubor.name), info: fs.statSync(path.join(this.cacheDir, soubor.name)) }))
      .sort((a, b) => a.info.mtimeMs - b.info.mtimeMs);
    let pocet = soubory.length;
    if (fs.existsSync(path.join(this.cacheDir, `${voiceId}.mp3`))) return;
    for (const soubor of soubory) {
      if (pocet < MAX_CACHE_HLASU) break;
      try { fs.rmSync(soubor.cesta); pocet--; } catch { /* další soubor může jít odstranit */ }
    }
    if (pocet >= MAX_CACHE_HLASU) throw new Error('Hlasovou cache se nepodařilo omezit.');
  }
}
