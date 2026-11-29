import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UKAZKA_CS, VOICE_ID_VZOR, type HlasEleven, type SeznamHlasu } from '../../shared/hlas.js';

const URL_HLASY = 'https://api.elevenlabs.io/v1/voices';
const URL_TTS = 'https://api.elevenlabs.io/v1/text-to-speech';
const CACHE_HLASU_MS = 10 * 60_000;
const LIMIT_TTS_MS = 60_000;
const LIMIT_TTS_POCET = 5;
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
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function mapujHlas(value: unknown): HlasEleven | null {
  if (!value || typeof value !== 'object') return null;
  const hlas = value as Record<string, unknown>;
  const voice_id = textHodnota(hlas.voice_id, 40);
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
  private nacitaniSeznamu?: Promise<SeznamHlasu>;
  private readonly nacitaniUkazek = new Map<string, Promise<Buffer>>();
  private readonly limity = new Map<string, Limit>();

  constructor(private readonly volby: HlasSluzbaVolby) {
    this.fetchImpl = volby.fetch ?? globalThis.fetch;
    this.now = volby.now ?? Date.now;
    this.cacheDir = path.join(volby.dataDir, 'hlasy');
  }

  async seznam(): Promise<SeznamHlasu> {
    const klic = this.volby.apiKey().trim();
    if (!klic) return { klic: false, hlasy: [] };
    if (this.seznamCache && this.seznamCache.do > this.now()) return structuredClone(this.seznamCache.hodnota);
    if (this.nacitaniSeznamu) return structuredClone(await this.nacitaniSeznamu);

    const nacitani = (async () => {
      let odpoved: Response;
      try {
        odpoved = await this.fetchImpl(URL_HLASY, {
          headers: { 'xi-api-key': klic, accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        throw new HlasChyba(503, 'Seznam hlasů ElevenLabs se nepodařilo načíst.');
      }
      if (!odpoved.ok) throw new HlasChyba(503, 'Seznam hlasů ElevenLabs není dostupný.');
      let payload: unknown;
      try { payload = await odpoved.json(); } catch { throw new HlasChyba(503, 'Seznam hlasů ElevenLabs není čitelný.'); }
      if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { voices?: unknown }).voices)) {
        throw new HlasChyba(503, 'Seznam hlasů ElevenLabs má neplatný formát.');
      }
      const hlasy = ((payload as { voices: unknown[] }).voices).map(mapujHlas).filter((v): v is HlasEleven => v !== null);
      const hodnota: SeznamHlasu = { klic: true, hlasy };
      this.seznamCache = { do: this.now() + CACHE_HLASU_MS, hodnota };
      return hodnota;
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

  async ukazkaCs(voiceId: string, ip: string): Promise<Buffer> {
    // ID se ověřuje dřív než se sestaví cesta nebo URL.
    if (!VOICE_ID_VZOR.test(voiceId)) throw new HlasChyba(400, 'ID hlasu má neplatný formát.');
    const soubor = path.join(this.cacheDir, `${voiceId}.mp3`);
    try { return fs.readFileSync(soubor); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new HlasChyba(500, 'Ukázku se nepodařilo načíst.'); }

    const probihajici = this.nacitaniUkazek.get(voiceId);
    if (probihajici) return Buffer.from(await probihajici);
    if (!this.povolitTts(ip)) throw new HlasChyba(429, 'Ukázek je příliš mnoho. Zkuste to znovu za chvíli.', 60);

    const nacitani = this.vytvoritUkazku(voiceId);
    this.nacitaniUkazek.set(voiceId, nacitani);
    try { return Buffer.from(await nacitani); }
    finally { if (this.nacitaniUkazek.get(voiceId) === nacitani) this.nacitaniUkazek.delete(voiceId); }
  }

  private povolitTts(ip: string): boolean {
    const ted = this.now();
    const stary = this.limity.get(ip);
    if (stary && ted - stary.zacatek < LIMIT_TTS_MS) {
      if (stary.pocet >= (this.volby.limitTtsZaMinutu ?? LIMIT_TTS_POCET)) return false;
      stary.pocet++;
      return true;
    }
    if (this.limity.size > 1000) {
      for (const [klic, limit] of this.limity) if (ted - limit.zacatek >= LIMIT_TTS_MS) this.limity.delete(klic);
    }
    this.limity.set(ip, { zacatek: ted, pocet: 1 });
    return true;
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
      });
    } catch {
      throw new HlasChyba(503, 'Českou ukázku se nepodařilo vytvořit.');
    }
    if (!odpoved.ok) throw new HlasChyba(503, 'Českou ukázku se nepodařilo vytvořit.');
    const contentType = odpoved.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'audio/mpeg' && contentType !== 'audio/mp3') throw new HlasChyba(502, 'Ukázka nemá platný zvukový formát.');
    const delka = Number(odpoved.headers.get('content-length'));
    if (Number.isFinite(delka) && delka > MAX_MP3_BYTES) throw new HlasChyba(502, 'Ukázka je příliš velká.');
    let data: Buffer;
    try { data = Buffer.from(await odpoved.arrayBuffer()); }
    catch { throw new HlasChyba(503, 'Českou ukázku se nepodařilo přečíst.'); }
    if (!data.length || data.length > MAX_MP3_BYTES) throw new HlasChyba(502, 'Ukázka má neplatnou velikost.');

    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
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
}
