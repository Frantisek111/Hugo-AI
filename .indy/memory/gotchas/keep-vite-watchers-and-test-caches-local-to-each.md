---
kind: gotcha
status: active
paths: [app/vite.config.ts, app/src/server/vite-proxy.test.ts, app/src/server/vite-config.test.ts, app/src/testy/prostredi.ts, app/src/server/izolace.test.ts, app/e2e/porty.mjs, app/playwright.config.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T05:19:54.221Z
---

# Keep Vite watchers and test caches local to each server

The project can live under a directory named data. A **/data/** watch exclusion stops refresh of every UI module there. Ignore only the absolute app/data directory. A temporary Vite proxy test needs its own cache directory. Otherwise it can invalidate the running development server’s optimized React files, leading to HTTP 504 and a blank login page until restart.

The first getSnapshot call can create default settings and device files. In Vitest, keep the setup file src/testy/prostredi.ts ahead of server imports. It clears installation-specific variables in the worker, creates a temporary data directory for each file and removes that directory after the suite. Keep Vite’s .env loading separate during tests. A throwaway checkout alone did not prevent writes to app/data.

When the standard Playwright ports are in use, set process-local HUGO_E2E_PORT to a free base from 10000 through 65533. The suite needs three consecutive IPv4 loopback ports for Vite, Fastify and the gateway. The mobile browser tests use the base separately. Run them in sequence. Preserve the sibling production evidence in app/e2e/vysledky when choosing a fresh Playwright output directory.
