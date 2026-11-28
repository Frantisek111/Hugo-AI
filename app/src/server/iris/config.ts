/** FÁZE 7: nastavení IRIS z .env (nikdy do prohlížeče ani do logu). Čte se pokaždé znovu: změna .env platí hned. */
import { getSecret } from '../secrets.js';

export interface IrisConfig {
  zapnuto: boolean;
  fhirUrl: string;
  user: string;
  pass: string;
  sqlHost: string;
  sqlPort: number;
  namespace: string;
}

export function nactiIrisConfig(): IrisConfig {
  const zap = getSecret('IRIS_ENABLED').trim().toLowerCase();
  return {
    zapnuto: zap === '1' || zap === 'true' || zap === 'ano',
    fhirUrl: getSecret('IRIS_FHIR_URL').trim().replace(/\/+$/, '') || 'http://localhost:52773/fhir/r4',
    user: getSecret('IRIS_USER').trim() || '_SYSTEM',
    pass: getSecret('IRIS_PASS') || 'SYS',
    sqlHost: getSecret('IRIS_SQL_HOST').trim() || 'localhost',
    sqlPort: Number(getSecret('IRIS_SQL_PORT')) || 1972,
    namespace: getSecret('IRIS_NAMESPACE').trim() || 'USER',
  };
}

/** adresa FHIR serveru bez případných přihlašovacích údajů v URL (pro zobrazení) */
export function bezpecnaUrl(url: string): string {
  try {
    const u = new URL(url);
    u.username = '';
    u.password = '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}
