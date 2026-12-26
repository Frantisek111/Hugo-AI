/** Podmínky provozu Centra. Zprávy z kontroly smějí obsahovat názvy voleb, nikdy jejich hodnoty. */
export type Prostredi = Readonly<Record<string, string | undefined>>;
export class ChybaProvozu extends Error {}
export const produkce = () => process.env.NODE_ENV === 'production';
export const mistniHost = (host: string) => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host.toLowerCase());

export function jenMistniBrana(env: Prostredi): boolean {
  return env.HUGO_LOCAL_ONLY === '1' || (produkce() && env.HUGO_BEAR_LAN !== '1');
}

/** Aktualizace po síti musí správce zvlášť zapnout při spuštění, včetně ukázky. */
export function povolenaOta(env: Prostredi): boolean {
  if (env.HUGO_OTA && !['0', '1'].includes(env.HUGO_OTA)) throw new ChybaProvozu('Pro HUGO_OTA zadejte 1 nebo 0.');
  return env.HUGO_OTA === '1';
}

export function demoPovoleno(env: Prostredi): boolean {
  return !produkce() && env.HUGO_DEMO === '1';
}

/** V produkci se klíče vyplněné třeba při dřívější ukázce nikdy nepoužijí bez výslovného souhlasu správce. */
export function proSluzby(env: Prostredi): Prostredi {
  if (!produkce()) return env;
  return {
    ...env,
    ...(env.HUGO_AI_ALLOWED === '1' ? {} : { ANTHROPIC_API_KEY: '', ELEVENLABS_API_KEY: '', SONIOX_API_KEY: '' }),
    ...(env.HUGO_NTFY === '1' ? {} : { NTFY_TOPIC: '' }),
  };
}

function koncovyBod(hodnota: string, protokol: 'wss:' | 'https:'): URL | undefined {
  try {
    const url = new URL(hodnota);
    if (url.protocol !== protokol || url.username || url.password || url.search || url.hash
      || /[?#\\\s]/.test(hodnota) || mistniHost(url.hostname)) return;
    if (url.pathname !== '/' && !(protokol === 'wss:' && url.pathname === '/tunel')) return;
    return url;
  } catch { return; }
}

/** Produkční brána pro medvídky neposkytuje rodičovské API. Rodiče používají jen šifrovaný tunel. */
export function adresaRodicu(env: Prostredi): string {
  const adresa = env.RODIC_URL?.trim() ?? '';
  if (!produkce()) return adresa;
  if (!adresa && !env.RELAY_URL && !env.RELAY_TOKEN) return '';
  const verejna = koncovyBod(adresa, 'https:');
  if (!verejna || !koncovyBod(env.RELAY_URL ?? '', 'wss:') || !/^[\x21-\x7e]{32,}$/.test(env.RELAY_TOKEN ?? '')) {
    throw new ChybaProvozu('Pro rodiče nastavte RODIC_URL s HTTPS, RELAY_URL s WSS a náhodný RELAY_TOKEN o délce alespoň 32 znaků. Bez tunelu ponechte všechny tři hodnoty prázdné.');
  }
  return verejna.origin;
}
