/** Přístup do IRIS se načte při spuštění. Rozpracovaná fronta nesmí za běhu změnit cíl. */
import { ChybaProvozu, demoPovoleno, mistniHost, type Prostredi } from '../podminky.js';
import { readSecrets } from '../secrets.js';

export interface IrisConfig {
  zapnuto: boolean;
  fhirUrl: string;
  user: string;
  pass: string;
  sqlHost: string;
  sqlPort: number;
  namespace: string;
  oddeleni?: string;
  demo?: boolean;
}

export function nactiIrisConfig(env: Prostredi = readSecrets()): IrisConfig {
  const zapnout = env.IRIS_ENABLED?.trim().toLowerCase() ?? '';
  const zapnuto = ['1', 'true', 'ano'].includes(zapnout);
  if (!zapnuto && !['', '0', 'false', 'ne'].includes(zapnout)) {
    throw new ChybaProvozu('Pro IRIS_ENABLED použijte 1 nebo 0.');
  }
  const fhirUrl = env.IRIS_FHIR_URL?.trim().replace(/\/+$/, '') || 'http://localhost:52773/fhir/r4';
  const sqlHost = env.IRIS_SQL_HOST?.trim() || 'localhost';
  let url: URL | undefined;
  try { url = new URL(fhirUrl); } catch { /* neplatné nastavení ohlásíme bez adresy */ }
  const demo = demoPovoleno(env) && !!url && mistniHost(url.hostname) && mistniHost(sqlHost);
  const cfg: IrisConfig = {
    zapnuto, fhirUrl, sqlHost, demo, oddeleni: env.IRIS_ODDELENI?.trim(),
    user: env.IRIS_USER?.trim() || (demo ? '_SYSTEM' : ''),
    pass: env.IRIS_PASS || (demo ? 'SYS' : ''),
    sqlPort: Number(env.IRIS_SQL_PORT || 1972),
    namespace: env.IRIS_NAMESPACE?.trim() || 'USER',
  };
  if (!zapnuto) return cfg;
  if (!url || url.username || url.password || url.search || url.hash || /[?#\\\s]/.test(fhirUrl)
    || !/^https?:\/\/[^/]/i.test(fhirUrl)
    || (url.protocol !== 'https:' && !(url.protocol === 'http:' && mistniHost(url.hostname)))) {
    throw new ChybaProvozu('IRIS_FHIR_URL musí být adresa HTTPS bez hesla nebo parametrů. HTTP je možné jen na tomto počítači.');
  }
  if (demo && (!Number.isInteger(cfg.sqlPort) || cfg.sqlPort < 1 || cfg.sqlPort > 65535)) throw new ChybaProvozu('Zkontrolujte IRIS_SQL_PORT.');
  if (!cfg.user || /[:\r\n]/.test(cfg.user) || !cfg.pass.trim() || (!demo && (cfg.user.toUpperCase() === '_SYSTEM' || cfg.pass === 'SYS'))) {
    throw new ChybaProvozu('Nastavte samostatný účet IRIS_USER s heslem IRIS_PASS a přístupem jen k potřebným datům.');
  }
  if (!demo && !env.IRIS_FHIR_URL?.trim()) {
    throw new ChybaProvozu('Vyplňte IRIS_FHIR_URL podle údajů správce nemocničního systému.');
  }
  if (!demo && !cfg.oddeleni) throw new ChybaProvozu('Pro IRIS vyberte jedno IRIS_ODDELENI.');
  return cfg;
}

/** Seznam se načítá i při kontrole před spuštěním. Chybový text nesmí obsahovat název pracoviště. */
export function overitOddeleniIris(cfg: IrisConfig, oddeleni: readonly string[]) {
  if (cfg.zapnuto && cfg.oddeleni && !oddeleni.includes(cfg.oddeleni)) {
    throw new ChybaProvozu('Ověřte přesný název IRIS_ODDELENI v seznamu oddělení.');
  }
}

/** adresa FHIR serveru bez případných přihlašovacích údajů v URL (pro zobrazení) */
export function bezpecnaUrl(url: string): string {
  try {
    const u = new URL(url);
    u.username = '';
    u.password = '';
    u.search = '';
    u.hash = '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}
