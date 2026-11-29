import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HlasChyba, HlasovaSluzba } from './sluzba.js';

const slozky: string[] = [];
const novyAdresar = () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-hlasy-'));
  slozky.push(dataDir);
  return dataDir;
};
const audio = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0x01]);
const id1 = 'hlasId1234567890';
const id2 = 'hlasId2234567890';

afterEach(() => {
  for (const slozka of slozky.splice(0)) fs.rmSync(slozka, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('HlasovaSluzba', () => {
  it('mapuje jen potřebné údaje a seznam drží deset minut', async () => {
    let ted = 1_000;
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response(JSON.stringify({
      voices: [
        { voice_id: id1, name: 'Sára', labels: { gender: 'female', age: 'young', accent: 'czech', description: 'Klidný hlas' }, preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/test/preview.mp3', secrets: 'ignore' },
        { voice_id: id2, name: 'Neznámý host', preview_url: 'https://cdn.example/preview.mp3' },
        { voice_id: 'A'.repeat(41), name: 'Příliš dlouhé ID' },
        { voice_id: 'krátké', name: 'Neplatný hlas', preview_url: 'javascript:alert(1)' },
      ],
    }), { headers: { 'content-type': 'application/json' } }));
    const sluzba = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => 'tajny-test-klic', fetch, now: () => ted });

    const prvni = await sluzba.seznam();
    expect(prvni).toEqual({ klic: true, hlasy: [{
      voice_id: id1, jmeno: 'Sára', pohlavi: 'female', vek: 'young', prizvuk: 'czech', popis: 'Klidný hlas', preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/test/preview.mp3',
    }, {
      voice_id: id2, jmeno: 'Neznámý host', pohlavi: null, vek: null, prizvuk: null, popis: null, preview_url: null,
    }] });
    const init = fetch.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('tajny-test-klic');
    expect(init.redirect).toBe('error');
    expect(JSON.stringify(prvni)).not.toContain('tajny-test-klic');
    await sluzba.seznam();
    expect(fetch).toHaveBeenCalledTimes(1);

    ted += 10 * 60_000 + 1;
    await sluzba.seznam();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('negativně cachuje chybu seznamu a po 45 sekundách zkusí upstream znovu', async () => {
    let ted = 10_000;
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new Error('upstream unavailable'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ voices: [] }), { headers: { 'content-type': 'application/json' } }));
    const sluzba = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => 'test-key', fetch, now: () => ted });

    await expect(sluzba.seznam()).rejects.toMatchObject({ statusCode: 503 });
    await expect(sluzba.seznam()).rejects.toMatchObject({ statusCode: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
    ted += 45_001;
    await expect(sluzba.seznam()).resolves.toEqual({ klic: true, hlasy: [] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('bez klíče nevytváří požadavky ElevenLabs', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const sluzba = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => '', fetch });
    await expect(sluzba.seznam()).resolves.toEqual({ klic: false, hlasy: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('validuje ID před URL i cestou a bezpečně cachuje české MP3', async () => {
    const dataDir = novyAdresar();
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(audio, { headers: { 'content-type': 'audio/mpeg' } }));
    const sluzba = new HlasovaSluzba({ dataDir, apiKey: () => 'test-key', fetch });

    await expect(sluzba.ukazkaCs('../outside', '127.0.0.1')).rejects.toMatchObject({ statusCode: 400 });
    expect(fetch).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(dataDir, 'hlasy'))).toBe(false);

    const prvni = await sluzba.ukazkaCs(id1, '127.0.0.1');
    expect([...prvni]).toEqual([...audio]);
    expect(fs.readFileSync(path.join(dataDir, 'hlasy', `${id1}.mp3`))).toEqual(Buffer.from(audio));
    const init = fetch.mock.calls[0]?.[1] as RequestInit;
    expect(init.redirect).toBe('error');
    expect(fetch.mock.calls[0]?.[0]).toBe(`https://api.elevenlabs.io/v1/text-to-speech/${id1}`);
    expect(JSON.parse(String(init.body))).toMatchObject({ model_id: 'eleven_flash_v2_5', language_code: 'cs' });

    await expect(sluzba.ukazkaCs(id1, '127.0.0.1')).resolves.toEqual(Buffer.from(audio));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('omezuje počet skutečných TTS požadavků na IP', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(audio, { headers: { 'content-type': 'audio/mpeg' } }));
    const sluzba = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => 'test-key', fetch, limitTtsZaMinutu: 1 });
    await sluzba.ukazkaCs(id1, '192.0.2.1');
    await expect(sluzba.ukazkaCs(id2, '192.0.2.1')).rejects.toBeInstanceOf(HlasChyba);
    await expect(sluzba.ukazkaCs(id2, '192.0.2.1')).rejects.toMatchObject({ statusCode: 429 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('omezuje hlas-stav na IP a zkoušku na medvídkovi na jeden příkaz za pět sekund', () => {
    let ted = 50_000;
    const sluzba = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => 'test-key', now: () => ted });
    for (let i = 0; i < 60; i++) sluzba.kontrolovatStav('192.0.2.1');
    expect(() => sluzba.kontrolovatStav('192.0.2.1')).toThrow(expect.objectContaining({ statusCode: 429 }));
    expect(() => sluzba.kontrolovatStav('192.0.2.2')).not.toThrow();

    sluzba.kontrolovatZkousku('hugo-01');
    expect(() => sluzba.kontrolovatZkousku('hugo-01')).toThrow(expect.objectContaining({ statusCode: 429, retryAfterSeconds: 5 }));
    expect(() => sluzba.kontrolovatZkousku('hugo-02')).not.toThrow();
    ted += 5_000;
    expect(() => sluzba.kontrolovatZkousku('hugo-01')).not.toThrow();
  });

  it('odmítne překročení limitu MP3 i když upstream neposlal content-length', async () => {
    const dataDir = novyAdresar();
    const cacheDir = path.join(dataDir, 'hlasy');
    fs.mkdirSync(cacheDir, { recursive: true });
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(Buffer.alloc(5 * 1024 * 1024 + 1), { headers: { 'content-type': 'audio/mpeg' } }));
    const sluzba = new HlasovaSluzba({ dataDir, apiKey: () => 'test-key', fetch });

    await expect(sluzba.ukazkaCs(id1, '127.0.0.1')).rejects.toMatchObject({ statusCode: 502 });
    expect(fs.existsSync(path.join(cacheDir, `${id1}.mp3`))).toBe(false);
    const options = fetch.mock.calls[0]?.[1] as RequestInit;
    expect(options.redirect).toBe('error');
  });

  it('udržuje MP3 cache nejvýše na 200 souborech a odstraňuje nejstarší položku', async () => {
    const dataDir = novyAdresar();
    const cacheDir = path.join(dataDir, 'hlasy');
    fs.mkdirSync(cacheDir, { recursive: true });
    const ids = Array.from({ length: 200 }, (_, i) => `cache${String(i).padStart(11, '0')}`);
    for (const id of ids) fs.writeFileSync(path.join(cacheDir, `${id}.mp3`), audio);
    fs.utimesSync(path.join(cacheDir, `${ids[0]}.mp3`), new Date(1), new Date(1));
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(audio, { headers: { 'content-type': 'audio/mpeg' } }));
    const sluzba = new HlasovaSluzba({ dataDir, apiKey: () => 'test-key', fetch });

    await sluzba.ukazkaCs(id1, '127.0.0.1');
    expect(fs.readdirSync(cacheDir).filter((name) => name.endsWith('.mp3'))).toHaveLength(200);
    expect(fs.existsSync(path.join(cacheDir, `${ids[0]}.mp3`))).toBe(false);
    expect(fs.existsSync(path.join(cacheDir, `${id1}.mp3`))).toBe(true);
  });

  it('nepropouští chybu upstreamu ani neplatný MP3 formát', async () => {
    const key = 'tajny-test-key';
    const failing = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => key, fetch: vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error(`request leaked ${key}`)) });
    await expect(failing.seznam()).rejects.toMatchObject({ message: expect.not.stringContaining(key) });

    const badAudio = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => key, fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('not audio', { headers: { 'content-type': 'text/plain' } })) });
    await expect(badAudio.ukazkaCs(id1, '127.0.0.1')).rejects.toMatchObject({ statusCode: 502 });
  });
});
