---
kind: architecture
status: active
paths: [app/src/server/provoz/vydani.ts, app/src/server/provoz/web.ts, app/src/server/provoz/predStartem.ts, app/src/server/produkce.ts, app/src/server/spustit.ts, app/vite.config.ts, app/e2e/nacitani.mjs, app/docs/KONTROLA.md]
author: Codex Mark
task: 3
updated: 2026-12-27T15:16:22.314Z
---

# Serve only the staff web release checked before startup

Vite's build-only plugin produces the private dist/vydani.json. Version 2 is the compatibility generation for both staff web interfaces and their API. Increase the generation for incompatible web requests and update the CLI, browser and release fixtures together. A valid older dist can contain intact JavaScript for the wrong API. Replace the whole build with the matching source during downtime, run the preflight, restart and reopen old tabs.

zkontrolovatVydani validates companion files and calls nacistVydani before startup imports storage. The inventory never chooses paths. Compare the exact two fixed entries, three SVGs and the known assets against the local inventory. Keep the 64 MiB total, file limits and protections for aliases and links. Retain the checked buffers in a private bounded map. spustitCentrum(web) requires this map in production and passes it to webCentra, which serves copies only after origin, route and access checks. A second disk read during a request could substitute a different build for an optional page. No web route exposes the inventory. It checks consistency, not publisher identity. Use e2e/nacitani.mjs to verify every HTTP file and later screen loading with isolated data.
