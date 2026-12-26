---
kind: convention
status: active
paths: [app/iris/docker-compose.yml, app/iris/nastavit-fhir.mjs, app/iris/init/fhir-setup.script, app/iris/nastavit-fhir.test.mjs, app/iris/README.md, app/iris/spustit-demo.mjs, app/iris/spustit-demo.test.mjs, app/iris/docker.mjs]
author: Codex Julia
task: 44
updated: 2026-12-26T18:35:55.081Z
---

# Pin local IRIS demo setup to the labelled container ID

app/iris is a local synthetic example. Keep the existing Compose project and volume mapping, publish only on IPv4 loopback and leave restart disabled. Both startup and FHIR setup require explicit shell permission outside production and pin a local Docker endpoint. Start with spustit-demo.mjs so Compose skips automatic environment files. Re-export previous project and image overrides in the shell and verify the resolved project and volume before reuse. The FHIR installer must inspect and execute by the same full ID with the demo label. Never change accounts. Verify registration without modifying existing namespaces. Treat a missing marker, timeout or failing process as failure and keep raw output private. Exercise the guards with a fake Docker process. A label cannot establish whether an existing volume is safe for demonstration use.
