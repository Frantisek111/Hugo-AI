import { z } from 'zod';
import { ABECEDA_KODU, KOD_DELKA } from '@shared/rodic';

const Kod = z.string().length(KOD_DELKA).refine((s) => [...s].every((znak) => ABECEDA_KODU.includes(znak)));

/** Produkční Centrum vydává pouze základní HTTPS adresu. Místní ukázka má vlastní vývojovou bránu. */
export function adresaProRodice(vstup: string, vyvoj = import.meta.env.DEV) {
  try {
    const url = new URL(vstup);
    if (url.origin !== vstup || url.port === '0') return false;
    const host = url.hostname;
    const domena = host.replace(/\.$/, '');
    if (domena.length > 253 || (!host.startsWith('[')
      && domena.split('.').some((cast) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(cast)))) return false;
    const ipv4 = /^\d+(\.\d+){3}$/.test(host);
    const localhost = host === 'localhost' || host === '[::1]' || (ipv4 && host.startsWith('127.'));
    if (url.protocol === 'https:') return vyvoj || !localhost;
    return vyvoj && url.protocol === 'http:' && (localhost || host.endsWith('.local')
      || (ipv4 && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)));
  } catch { return false; }
}

export const UdajeKodu = z.object({
  revize: z.string().uuid(),
  kod: Kod,
  vyprsi: z.string().datetime().refine((s) => Date.parse(s) > Date.now()),
  qr: z.object({ url: z.string().max(512).refine((s) => adresaProRodice(s)), kod: Kod }).strict(),
}).strict();
