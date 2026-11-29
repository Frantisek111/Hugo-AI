import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** Složka app/ (kořen balíčku). */
export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** HUGO_DATA_DIR = jiná složka dat (Playwright E2E a testy na zkoušku, aby se nedotkly skutečných dat oddělení) */
export const DATA_DIR = process.env.HUGO_DATA_DIR ? path.resolve(process.env.HUGO_DATA_DIR) : path.join(APP_DIR, 'data');
export const ZARIZENI_YAML = path.join(DATA_DIR, 'zarizeni.yaml');
export const NASTAVENI_YAML = path.join(DATA_DIR, 'nastaveni.yaml');
/** vzory pro první spuštění; skutečná data (bez .example) git nesleduje */
export const ZARIZENI_VZOR = path.join(APP_DIR, 'data', 'zarizeni.example.yaml');
export const NASTAVENI_VZOR = path.join(APP_DIR, 'data', 'nastaveni.example.yaml');
/** nahrané .bin pro aktualizaci medvídků přes Wi-Fi */
export const FIRMWARE_SKLAD = path.join(DATA_DIR, 'firmware');
export const HISTORIE_LOG = path.join(DATA_DIR, 'historie.log');
/** HUGO_ENV_FILE = jiný .env (E2E běží bez klíčů a bez HUGO_MOBIL) */
export const ENV_FILE = process.env.HUGO_ENV_FILE ? path.resolve(process.env.HUGO_ENV_FILE) : path.join(APP_DIR, '.env');
