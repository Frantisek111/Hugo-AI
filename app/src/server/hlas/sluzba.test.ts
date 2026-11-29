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
        { voice_id: id1, name: 'Sára', labels: { gender: 'female', age: 'young', accent: 'czech', description: 'Klidný hlas' }, preview_url: 'https://cdn.example/preview.mp3', secrets: 'ignore' },
        { voice_id: 'krátké', name: 'Neplatný hlas', preview_url: 'javascript:alert(1)' },
      ],
    }), { headers: { 'content-type': 'application/json' } }));
    const sluzba = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => 'tajny-test-klic', fetch, now: () => ted });

    const prvni = await sluzba.seznam();
    expect(prvni).toEqual({ klic: true, hlasy: [{
      voice_id: id1, jmeno: 'Sára', pohlavi: 'female', vek: 'young', prizvuk: 'czech', popis: 'Klidný hlas', preview_url: 'https://cdn.example/preview.mp3',
    }] });
    const init = fetch.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('tajny-test-klic');
    expect(JSON.stringify(prvni)).not.toContain('tajny-test-klic');
    await sluzba.seznam();
    expect(fetch).toHaveBeenCalledTimes(1);

    ted += 10 * 60_000 + 1;
    await sluzba.seznam();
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

  it('nepropouští chybu upstreamu ani neplatný MP3 formát', async () => {
    const key = 'tajny-test-key';
    const failing = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => key, fetch: vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error(`request leaked ${key}`)) });
    await expect(failing.seznam()).rejects.toMatchObject({ message: expect.not.stringContaining(key) });

    const badAudio = new HlasovaSluzba({ dataDir: novyAdresar(), apiKey: () => key, fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('not audio', { headers: { 'content-type': 'text/plain' } })) });
    await expect(badAudio.ukazkaCs(id1, '127.0.0.1')).rejects.toMatchObject({ statusCode: 502 });
  });
});
