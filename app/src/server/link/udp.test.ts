import dgram from 'node:dgram';
import { afterEach, describe, expect, it } from 'vitest';
import { lokalniIpPro, spustitHledani, type Rozhrani } from './udp.js';

const zavrit: (() => unknown)[] = [];
afterEach(async () => { for (const z of zavrit.splice(0)) await z(); });

const sit = (address: string, netmask = '255.255.255.0', internal = false) => ({ address, netmask, internal, family: 'IPv4' as const });
const ROZHRANI: Rozhrani = {
  Loopback: [sit('127.0.0.1', '255.0.0.0', true)],
  'vEthernet (WSL)': [sit('172.20.64.1', '255.255.240.0')],
  'Wi-Fi': [sit('192.168.1.50')],
};

describe('výběr adresy serveru', () => {
  it('vybere rozhraní ve stejné síti jako medvídek, ne první v pořadí', async () => {
    expect(await lokalniIpPro('192.168.1.77', () => ROZHRANI)).toBe('192.168.1.50');
    expect(await lokalniIpPro('172.20.65.9', () => ROZHRANI)).toBe('172.20.64.1');
  });
  it('nikdy nevrátí smyčku, ani když se ptá localhost', async () => {
    const ip = await lokalniIpPro('127.0.0.1', () => ROZHRANI);
    expect(ip).toMatch(/^(?!127\.)\d+\.\d+\.\d+\.\d+$/);
  });
  it('bez sítě nevrátí nic', async () => {
    expect(await lokalniIpPro('127.0.0.1', () => ({ Loopback: ROZHRANI.Loopback }))).toBeUndefined();
  });
});

describe('UDP hledání', () => {
  async function dotaz(port: number, text: string, limit = 800): Promise<string | null> {
    const s = dgram.createSocket('udp4');
    zavrit.push(() => s.close());
    return new Promise((ok) => {
      s.on('message', (m) => ok(m.toString()));
      s.send(text, port, '127.0.0.1');
      setTimeout(() => ok(null), limit);
    });
  }
  async function server(rozhrani: Rozhrani = ROZHRANI) {
    const h = await spustitHledani({ port: 0, portBrany: 3999, rozhrani: () => rozhrani });
    zavrit.push(() => h.zavrit());
    return h;
  }

  it('na HUGO_DISCOVER odpoví unicastem odesílateli adresou WebSocketu v místní síti', async () => {
    const h = await server();
    const odpoved = await dotaz(h.port, 'HUGO_DISCOVER 24:58:7C:AB:12:34 28.11. 00:30 (test)');
    const j = JSON.parse(odpoved!);
    expect(Object.keys(j)).toEqual(['typ', 'url']);
    expect(j.typ).toBe('hugo_server');
    expect(j.url).toMatch(/^ws:\/\/(?!127\.)\d+\.\d+\.\d+\.\d+:3999\/ws\/zarizeni$/);
  });

  it.each(['HUGO_DISCOVER', 'ahoj', 'HUGO_DISCOVER xx:yy', `HUGO_DISCOVER 24:58:7C:AB:12:34 ${'x'.repeat(600)}`])(
    'nesmysl ignoruje: %s', async (text) => {
      const h = await server();
      expect(await dotaz(h.port, text, 250)).toBeNull();
    });
});
