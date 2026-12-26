import { defineConfig, devices } from '@playwright/test';

/**
 * E2E (npm run e2e): celý průchod sestry Vydat → kroky vyšetření → Vrátit na obrazovce Medvídci.
 * Běží v izolovaném prostředí (e2e/prostredi.mjs): dočasná data, bez klíčů, porty 8797 / 5193 / 3021, simulovaný medvídek.
 * Skutečná data oddělení a běžící HUGO Centrum (8787 / 5173 / 3001) se nedotkne.
 */
export default defineConfig({
  testDir: 'e2e',
  // *.e2e.ts, ne *.spec.ts: vitest (npm test) by jinak E2E spouštěl taky
  testMatch: '**/*.e2e.ts',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'e2e/vysledky',
  use: {
    baseURL: 'http://127.0.0.1:5193',
    locale: 'cs-CZ',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, hasTouch: true } }],
  webServer: {
    command: 'node e2e/prostredi.mjs',
    url: 'http://127.0.0.1:5193',
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
