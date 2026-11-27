import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** Složka app/ (kořen balíčku). */
export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA_DIR = path.join(APP_DIR, 'data');
export const ZARIZENI_YAML = path.join(DATA_DIR, 'zarizeni.yaml');
export const NASTAVENI_YAML = path.join(DATA_DIR, 'nastaveni.yaml');
export const HISTORIE_LOG = path.join(DATA_DIR, 'historie.log');
export const ENV_FILE = path.join(APP_DIR, '.env');
