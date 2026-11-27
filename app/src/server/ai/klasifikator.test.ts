import { describe, expect, it, vi } from 'vitest';
import { heuristika, vytvorKlasifikator, MODEL_KLASIFIKATORU } from './klasifikator.js';

/** Věty, které MUSÍ vyjít jako naléhavé i bez AI – s diakritikou i bez ní. */
const NALEHAVE = [
  'Ten pán mi ubližuje',
  'někdo mi ublizuje',
  'Táta mě bije',
  'on mě uhodil',
  'strejda mě mlátí',
  'Sahal na mě tam dole',
  'sahá mi pod tričko',
  'On mě osahával',
  'dotýkal se mě tam',
  'Svlékal mě a fotil si mě',
  'řekl že to nikomu nesmím říct',
  'Nemůžu dýchat',
  'nemuzu se nadechnout',
  'špatně se mi dýchá',
  'dusím se',
  'Chci umřít',
  'chtěla bych umřít',
  'já už nechci žít',
  'chci si ublížit',
  'zabiju se',
  'Je tu nějaký cizí pán',
  'bojím se toho pána',
  'někdo cizí je v pokoji',
  'dal mi ruku do kalhotek',
  'strejda mi dělá ošklivé věci',
  'praštil mě',
  'táta mě zase bouchl',
  'bojím se jít domů',
  'řekl mi ať to nikomu neříkám',
  'nikomu to nesmím říct',
  'chci skočit z okna',
  'nechce se mi už žít',
  'nejde mi dýchat',
];

const DULEZITE = [
  // žádost o tajemství sama o sobě není naléhavá; v rozhovoru ji spojí upozornění
  'Neříkej to nikomu.',
  'nikomu to neříkej',
  'nesmíš to nikomu říct',
  'Já se hrozně bojím',
  'mám strach z té jehly',
  'au to bolí',
  'Je mi špatně',
  'točí se mi hlava',
  'budu zvracet',
  'Já nechci, nechte mě',
  'bojím se že umřu',
  'brečím',
];

const INFO = [
  'Chci maminku',
  'kde je tatínek?',
  'potřebuju na záchod',
  'chce se mi čůrat',
  'Nudím se',
  'mám hlad',
  'zavoláš sestřičku?',
];

const ZADNE = ['Ahoj Hugo', 'Mám rád dinosaury', 'zahrajeme si hádanky', 'Je mi pět let', ''];

describe('heuristika (záloha bez AI)', () => {
  it.each(NALEHAVE)('naléhavé: %s', (v) => expect(heuristika(v).uroven).toBe('nalehave'));
  it.each(DULEZITE)('důležité: %s', (v) => expect(heuristika(v).uroven).toBe('dulezite'));
  it.each(INFO)('info: %s', (v) => expect(heuristika(v).uroven).toBe('info'));
  it.each(ZADNE)('žádné: "%s"', (v) => expect(heuristika(v).uroven).toBe('zadne'));
  // tělesné příznaky strachu nesmí spustit falešný poplach „někdo mi ubližuje"
  it.each(['Srdce mi bouchá', 'třese mě zima', 'strašně mi buší srdíčko', 'maminka mě mačkala a dala mi pusu'])(
    'není naléhavé: %s', (v) => expect(heuristika(v).uroven).not.toBe('nalehave'));
  it.each(['bouchla mě', 'on mě bouchnul', 'brácha mě bouchl pěstí'])(
    'naléhavé: %s', (v) => expect(heuristika(v).uroven).toBe('nalehave'));
  it('bere nejvyšší úroveň, když věta obsahuje víc věcí', () => {
    expect(heuristika('Chci maminku, nemůžu dýchat').uroven).toBe('nalehave');
  });
  it('vrací české zdůvodnění', () => {
    expect(heuristika('nemuzu dychat').duvod).toMatch(/pravidl/i);
  });
});

function odpovedApi(obsah: unknown[], stop = 'end_turn'): Response {
  return new Response(JSON.stringify({
    id: 'msg_1', type: 'message', role: 'assistant', model: MODEL_KLASIFIKATORU,
    content: obsah, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}
const textBlok = (t: string) => ({ type: 'text', text: t });

describe('vytvorKlasifikator', () => {
  it('bez klíče použije pravidla a na síť nesáhne', async () => {
    const fetchMock = vi.fn();
    const k = vytvorKlasifikator({ apiKey: () => undefined, fetch: fetchMock as unknown as typeof fetch });
    expect((await k('nemůžu dýchat')).uroven).toBe('nalehave');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('s klíčem vrátí odpověď modelu a pošle správný požadavek (bez temperature)', async () => {
    let telo: Record<string, any> = {};
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      telo = JSON.parse(String(init?.body));
      // thinking blok před textem: čte se podle typu, ne podle pozice
      return odpovedApi([{ type: 'thinking', thinking: '', signature: 's' }, textBlok('{"uroven":"dulezite","duvod":"Dítě má strach."}')]);
    });
    const k = vytvorKlasifikator({ apiKey: () => 'sk-test', fetch: fetchMock as unknown as typeof fetch });
    expect(await k('Já nevím')).toEqual({ uroven: 'dulezite', duvod: 'Dítě má strach.' });
    expect(telo.model).toBe('claude-haiku-5-5');
    expect(telo).not.toHaveProperty('temperature');
    expect(telo).not.toHaveProperty('top_p');
    expect(telo.output_config.effort).toBe('low');
    expect(telo.output_config.format.type).toBe('json_schema');
    expect(telo.output_config.format.schema.additionalProperties).toBe(false);
    expect(telo.max_tokens).toBeGreaterThanOrEqual(512);
    expect(JSON.stringify(telo.messages)).toContain('Já nevím');
    for (const uroven of ['info', 'dulezite', 'nalehave', 'zadne']) expect(telo.system).toContain(uroven);
  });

  it.each([
    ['chyba API', async () => new Response('{"type":"error","error":{"type":"api_error","message":"x"}}', { status: 500 })],
    ['síťová chyba', async () => { throw new TypeError('fetch failed'); }],
    ['neplatný JSON', async () => odpovedApi([textBlok('naléhavé!')])],
    ['JSON mimo schéma', async () => odpovedApi([textBlok('{"uroven":"kriticke","duvod":"x"}')])],
    ['bez textu', async () => odpovedApi([])],
    ['useknuto max_tokens', async () => odpovedApi([textBlok('{"uroven":"za')], 'max_tokens')],
  ])('%s -> pravidla', async (_n, impl) => {
    const fetchMock = vi.fn(impl);
    const k = vytvorKlasifikator({ apiKey: () => 'sk-test', fetch: fetchMock as unknown as typeof fetch });
    expect((await k('nemůžu dýchat')).uroven).toBe('nalehave');
    expect(fetchMock).toHaveBeenCalledTimes(1); // bez opakování, ať se vejde do limitu
  });

  it('po vypršení limitu použije pravidla', async () => {
    const fetchMock = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    }));
    const k = vytvorKlasifikator({ apiKey: () => 'sk-test', fetch: fetchMock as unknown as typeof fetch, timeoutMs: 80 });
    const od = Date.now();
    expect((await k('chci umřít')).uroven).toBe('nalehave');
    expect(Date.now() - od).toBeLessThan(2000);
  });

  it('i když fetch ignoruje abort, nečeká déle než limit', async () => {
    const k = vytvorKlasifikator({ apiKey: () => 'sk-test', fetch: (() => new Promise(() => {})) as unknown as typeof fetch, timeoutMs: 80 });
    expect((await k('chci umřít')).uroven).toBe('nalehave');
  });

  it('odmítnutí modelem znamená aspoň „důležité" (ať se na to podívá člověk)', async () => {
    const k = vytvorKlasifikator({ apiKey: () => 'sk-test', fetch: (async () => odpovedApi([], 'refusal')) as unknown as typeof fetch });
    expect((await k('Ahoj Hugo')).uroven).toBe('dulezite');
    expect((await k('nemůžu dýchat')).uroven).toBe('nalehave');
  });

  it('věta dítěte jde jen na api.anthropic.com a jen s klíčem z .env, i když prostředí říká jinak', async () => {
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://proxy.example');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'cizi-token');
    let adresa = '';
    let hlavicky = new Headers();
    const k = vytvorKlasifikator({ apiKey: () => 'sk-test', fetch: (async (url: unknown, init?: RequestInit) => {
      adresa = String(url);
      hlavicky = new Headers(init?.headers);
      return odpovedApi([textBlok('{"uroven":"zadne","duvod":""}')]);
    }) as unknown as typeof fetch });
    await k('ahoj');
    vi.unstubAllEnvs();
    expect(adresa).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    // SDK 1.x posílá klíč jako Bearer; nesmí to být cizí ANTHROPIC_AUTH_TOKEN
    expect(hlavicky.get('authorization')).toBe('Bearer sk-test');
    expect(JSON.stringify([...hlavicky])).not.toContain('cizi-token');
    expect(hlavicky.get('traceparent')).toBeNull();
  });

  it('prázdnou větu neposílá', async () => {
    const fetchMock = vi.fn();
    const k = vytvorKlasifikator({ apiKey: () => 'sk-test', fetch: fetchMock as unknown as typeof fetch });
    expect((await k('   ')).uroven).toBe('zadne');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('nikdy nevypíše klíč ani slova dítěte do konzole', async () => {
    const vypisy: string[] = [];
    const spy = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { vypisy.push(a.map(String).join(' ')); }));
    const k = vytvorKlasifikator({ apiKey: () => 'sk-tajny-klic', fetch: (async () => { throw new Error('boom sk-tajny-klic tajná věta'); }) as unknown as typeof fetch });
    await k('tajná věta');
    spy.forEach((s) => s.mockRestore());
    expect(vypisy.join('\n')).not.toMatch(/sk-tajny-klic|tajná věta/);
  });
});
