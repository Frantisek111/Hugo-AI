/**
 * Hledání serveru: medvídek broadcastuje "HUGO_DISCOVER <MAC> <FW>" na UDP 47800, odpovíme unicastem
 * na adresu a port odesílatele s adresou WebSocketu, na kterou ze své sítě dosáhne (nikdy 127.0.0.1).
 */
import dgram from 'node:dgram';
import os from 'node:os';
import { parseDiscover, UDP_PORT, WS_PATH, type DiscoverReply } from '../../shared/protokol.js';

type Adresa = Pick<os.NetworkInterfaceInfo, 'address' | 'netmask' | 'family' | 'internal'>;
export type Rozhrani = Record<string, Adresa[] | undefined>;

const VIRTUALNI = /vethernet|virtual|vmware|wsl|hyper-v|vpn|tailscale|zerotier|docker|loopback/i;
const jakoCislo = (ip: string) => ip.split('.').reduce((n, cast) => ((n << 8) | Number(cast)) >>> 0, 0);

/** adresy použitelné pro medvídka; virtuální adaptéry až na konci */
function kandidati(rozhrani: Rozhrani): Adresa[] {
  return Object.entries(rozhrani)
    .sort(([a], [b]) => Number(VIRTUALNI.test(a)) - Number(VIRTUALNI.test(b)))
    .flatMap(([, adresy]) => adresy ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal && !/^(127|169\.254|0)\./.test(a.address));
}

/** Kterou adresou by systém k protějšku odesílal (jako local_ip_for v hugo_test_server.py). */
function adresaTrasy(protejsek: string): Promise<string | undefined> {
  return new Promise((ok) => {
    const s = dgram.createSocket('udp4');
    const konec = (ip?: string) => { try { s.close(); } catch { /* už zavřený */ } ok(ip); };
    s.once('error', () => konec());
    try {
      s.connect(9, protejsek, () => konec(s.address().address));
    } catch {
      konec();
    }
  });
}

export async function lokalniIpPro(protejsek: string, rozhrani: () => Rozhrani = os.networkInterfaces): Promise<string | undefined> {
  const mozne = kandidati(rozhrani());
  const stejnaSit = mozne.find((a) => {
    const maska = jakoCislo(a.netmask);
    return ((jakoCislo(a.address) & maska) >>> 0) === ((jakoCislo(protejsek) & maska) >>> 0);
  });
  if (stejnaSit) return stejnaSit.address;
  const trasa = await adresaTrasy(protejsek);
  return (mozne.find((a) => a.address === trasa) ?? mozne[0])?.address;
}

export async function spustitHledani(volby: { portBrany: number; port?: number; rozhrani?: () => Rozhrani }): Promise<{ port: number; zavrit: () => void }> {
  // bez reuseAddr: druhá spuštěná aplikace by jinak potichu brala hledání té první; takhle ohlásí chybu
  const sock = dgram.createSocket('udp4');
  const ohlaseno = new Map<string, number>();
  let zavreny = false;

  sock.on('message', (data, od) => {
    if (data.length > 300) return;
    const dotaz = parseDiscover(data.toString('utf8'));
    if (!dotaz) return;
    void lokalniIpPro(od.address, volby.rozhrani).then((ip) => {
      if (!ip || zavreny) return;
      const odpoved: DiscoverReply = { typ: 'hugo_server', url: `ws://${ip}:${volby.portBrany}${WS_PATH}` };
      sock.send(JSON.stringify(odpoved), od.port, od.address, () => {});
      if (Date.now() - (ohlaseno.get(dotaz.mac) ?? 0) > 60_000) {
        if (ohlaseno.size > 200) ohlaseno.clear();
        ohlaseno.set(dotaz.mac, Date.now());
        console.log(`Medvídek ${dotaz.mac} hledá aplikaci, posílám ${odpoved.url}`);
      }
    });
  });

  await new Promise<void>((ok, chyba) => {
    sock.once('error', chyba);
    sock.bind(volby.port ?? UDP_PORT, () => { sock.off('error', chyba); ok(); });
  });
  sock.on('error', (e) => console.warn(`Hledání medvídků (UDP): ${(e as NodeJS.ErrnoException).code ?? 'chyba'}.`));
  return {
    port: sock.address().port,
    zavrit: () => { if (!zavreny) { zavreny = true; sock.close(); } },
  };
}
