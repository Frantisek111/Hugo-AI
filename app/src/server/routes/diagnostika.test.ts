import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UlozenaUdalost } from '../../shared/udalosti.js';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { falesnyLink } from './testovaci-server.js';
import { diagnostikaRoutes } from './diagnostika.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((a) => a.close())); });

async function server() {
  const t = testovaciFaze2();
  const link = falesnyLink();
  const app = Fastify();
  await app.register(diagnostikaRoutes, {
    store: { requireDevice: (id: string) => t.zarizeni.get(id)! }, link,
    nactiPrepis: (id: string) => t.f2.prepisy.nacti(id), naposledy: () => '', now: () => t.hodiny.ted,
  });
  apps.push(app);
  const ucty = testovaciUcty();
  const headers = ucty.hlavicky('sestra', ['Odběry']);
  const diag = async (id = 'hugo-01') => (await app.inject({ method: 'GET', url: `/api/zarizeni/${id}/diagnostika`, headers })).json();
  return { ...t, app, ucty, link, diag };
}

describe('diagnostika', () => {
  it('cizí oddělení 403, bez přihlášení 401', async () => {
    const s = await server();
    const zkus = async (headers?: { cookie: string }) => (await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/diagnostika', headers })).statusCode;
    expect([await zkus(), await zkus(s.ucty.hlavicky('sestra', ['EKG']))]).toEqual([401, 403]);
  });

  it('bez medvídka a bez dat nic nevymýšlí', async () => {
    const s = await server();
    expect(await s.diag()).toEqual({
      firmware_verze: null, pripojeno: false, posledni_kontakt: null, posledni_restart: null, wifi_signal_dbm: null,
      ram_kb: null, prumerna_odezva_ms: null, rozhovoru_dnes: 0, posledni_chyby: [],
    });
  });

  it('skládá se ze živého spojení a z uložených rozhovorů', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    s.link.zive.set('hugo-01', { posledni_kontakt: new Date(START).toISOString(), uptime_s: 600, rssi: -58, ram_kb: 140, fw: '28.11.' });
    s.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'rozhovor_start' }, START - 3600_000),
      udalost({ typ: 'rozhovor_start' }, START - 2 * 86_400_000),
      udalost({ typ: 'replika', kdo: 'hugo', text: 'a', stt_ms: 400, claude_ms: 900, tts_first_ms: 300 }, START),
      udalost({ typ: 'replika', kdo: 'hugo', text: 'b', claude_ms: 800 }, START),
      udalost({ typ: 'replika', kdo: 'hugo', text: 'bez měření' }, START),
      udalost({ typ: 'replika', kdo: 'dite', text: 'c', stt_ms: 5000 }, START),
      udalost({ typ: 'chyba', faze: 'llm', zprava: 'HTTP 529' }, START - 60_000),
      udalost({ typ: 'chyba', faze: 'tts', zprava: 'timeout' }, START),
    ));
    await s.f2.dokoncit();
    expect(await s.diag()).toEqual({
      firmware_verze: '28.11.', pripojeno: true, posledni_kontakt: new Date(START).toISOString(),
      posledni_restart: new Date(START - 600_000).toISOString(), wifi_signal_dbm: -58, ram_kb: 140,
      prumerna_odezva_ms: 1200, rozhovoru_dnes: 1,
      posledni_chyby: [
        { cas: new Date(START).toISOString(), zprava: 'Nepodařilo se převést text na řeč.' },
        { cas: new Date(START - 60_000).toISOString(), zprava: 'Nepodařilo se připravit odpověď.' },
      ],
    });
  });

  it('z neošetřeného přepisu ukáže jen deset posledních chyb podle fáze bez textu zařízení', async () => {
    const s = await server();
    const tajne = 'NEVEREJNY-DETAIL-42';
    const cas = (seq: number) => new Date(START + seq * 1000).toISOString();
    const chyby = Array.from({ length: 12 }, (_, seq) => ({
      typ: 'chyba', boot: 5, seq, ts: START + seq * 1000, uptime_ms: 1000,
      id: '5-' + seq, zarizeni: 'hugo-01', cas: cas(seq), prijato: cas(seq),
      faze: seq === 11 ? 'SONIOX' : seq === 10 ? 'constructor' : 'wifi', zprava: tajne, detail: tajne,
    }));
    // Starý přepis může obsahovat i původní názvy fází mimo dnešní schéma.
    const prepis = [...chyby, {
      typ: 'replika', kdo: 'hugo', text: tajne, claude_ms: 450, cas: cas(12),
    }] as unknown as UlozenaUdalost[];
    vi.spyOn(s.f2.prepisy, 'nacti').mockReturnValue(prepis);
    const vysledek = await s.diag();
    expect(vysledek.posledni_chyby).toEqual([
      { cas: cas(11), zprava: 'Nepodařilo se rozpoznat řeč.' },
      { cas: cas(10), zprava: 'Medvídek ohlásil chybu.' },
      ...Array.from({ length: 8 }, (_, i) => ({ cas: cas(9 - i), zprava: 'Medvídek ohlásil chybu Wi-Fi.' })),
    ]);
    expect(vysledek.prumerna_odezva_ms).toBe(450);
    expect(JSON.stringify(vysledek)).not.toContain(tajne);
  });

  it('odpojený medvídek: signál a restart jsou neznámé, poslední kontakt zůstane', async () => {
    const s = await server();
    s.link.zive.set('hugo-01', { posledni_kontakt: new Date(START).toISOString(), uptime_s: 600, rssi: -58, fw: '28.11.' });
    expect(await s.diag()).toMatchObject({ pripojeno: false, posledni_kontakt: new Date(START).toISOString(), wifi_signal_dbm: null, posledni_restart: null, ram_kb: null, firmware_verze: '28.11.' });
  });
});
