import { afterEach, describe, expect, it, vi } from 'vitest';
import { jeMobilniHost } from './mobil.js';
import { requireLocalRequest } from './routes/stav.js';

// hermeticky: app/.env (třeba HUGO_MOBIL=1 na počítači oddělení) test neovlivní, platí jen process.env z testu
vi.mock('./secrets.js', async (puvodniModul) => ({
  ...(await puvodniModul<typeof import('./secrets.js')>()),
  getSecret: (klic: string) => process.env[klic] ?? '',
}));

const ADRESY = new Set(['192.168.1.50']);
const puvodni = process.env.HUGO_MOBIL;
afterEach(() => { if (puvodni === undefined) delete process.env.HUGO_MOBIL; else process.env.HUGO_MOBIL = puvodni; });

describe('mobilní přístup (aplikace pro Android)', () => {
  it('výchozí vypnuto: adresa v síti neprojde', () => {
    delete process.env.HUGO_MOBIL;
    expect(jeMobilniHost('192.168.1.50:5173', ADRESY)).toBe(false);
  });

  it('zapnuto: jen IPv4 tohoto počítače, ne cizí adresa ani doménové jméno', () => {
    process.env.HUGO_MOBIL = '1';
    expect(jeMobilniHost('192.168.1.50:5173', ADRESY)).toBe(true);
    expect(jeMobilniHost('192.168.1.51:5173', ADRESY)).toBe(false);
    expect(jeMobilniHost('evil.example:5173', ADRESY)).toBe(false);
    expect(jeMobilniHost('192.168.1.50.evil.example', ADRESY)).toBe(false);
  });

  it('ochrana místního API: localhost vždy, cizí jméno nikdy, cizí Origin nikdy', () => {
    process.env.HUGO_MOBIL = '1';
    const pozadavek = (host: string, origin?: string) => ({ headers: { host, ...(origin ? { origin } : {}) } }) as never;
    expect(() => requireLocalRequest(pozadavek('127.0.0.1:5173'))).not.toThrow();
    expect(() => requireLocalRequest(pozadavek('evil.example:5173'))).toThrow();
    expect(() => requireLocalRequest(pozadavek('127.0.0.1:5173', 'http://evil.example'))).toThrow();
  });
});
