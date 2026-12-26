---
kind: convention
status: active
paths: [app/scripts/sim.ts, app/scripts/simulator.ts, app/scripts/simulator.test.ts, app/docs/SIMULATOR.md]
author: Codex Paul
task: 45
updated: 2026-12-26T19:28:06.043Z
---

# Keep simulator credentials scoped to one explicit test endpoint and MAC

The test simulator skips UDP and defaults to ws://127.0.0.1:3001/ws/zarizeni. It accepts a private LAN address only via explicit --url. Pairing data in .sim-tokeny.json belongs to a full WebSocket address and synthetic MAC. Never migrate unscoped MAC-only credentials implicitly or follow redirects. An OTA download uses the same gateway host and port with matching HTTP transport and the /ota/ file route. Check the CLI in app with node --import tsx --test scripts/simulator.test.ts. Vitest only collects tests under src. Use HUGO_DATA_DIR for disposable pairings.
