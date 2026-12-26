---
kind: convention
status: active
paths: [app/iris/docker-compose.yml, app/iris/nastavit-fhir.mjs, app/iris/init/fhir-setup.script, app/iris/nastavit-fhir.test.mjs, app/iris/README.md]
author: Codex Julia
task: 43
updated: 2026-12-26T18:26:50.404Z
---

# Pin local IRIS demo setup to the labelled container ID

app/iris is a local synthetic example. Keep the existing Compose project and volume mapping, publish only on IPv4 loopback and leave restart disabled. The FHIR installer must verify explicit demo consent outside production, pin the local Docker endpoint, and inspect and execute by the same full ID with the demo label. Never change accounts. Verify registration without modifying existing namespaces. Treat a missing marker, timeout or failing process as failure and keep raw output private. Exercise the guards with a fake Docker process. A label cannot establish whether an existing volume is safe for demonstration use.
