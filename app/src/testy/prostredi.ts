import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

// paths.ts počítá cesty už při importu. I první getSnapshot() může založit oba YAML soubory.
const slozka = mkdtempSync(join(tmpdir(), 'hugo-vitest-'));
afterAll(() => rmSync(slozka, { recursive: true, force: true, maxRetries: 3 }));

// Ovlivňuje jen testovací proces. Test si může jednotlivé hodnoty doplnit přes vi.stubEnv.
for (const klic of Object.keys(process.env)) {
  if (/^(HUGO_|IRIS_|RELAY_|RODIC_|WIFI_PASS_|NTFY_|DOTENV_CONFIG_|ANTHROPIC_|SONIOX_|ELEVENLABS_|FIRMWARE_DIR$)/i.test(klic)) {
    delete process.env[klic];
  }
}
process.env.HUGO_DATA_DIR = slozka;
process.env.HUGO_ENV_FILE = join(slozka, '.env');
process.env.DOTENV_CONFIG_PATH = process.env.HUGO_ENV_FILE;
writeFileSync(process.env.HUGO_ENV_FILE, '# Izolované testy Centra\n', { flag: 'wx' });
