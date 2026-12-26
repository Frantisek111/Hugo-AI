---
kind: gotcha
status: active
paths: [app/src/shared/protokol.ts, app/src/shared/rodic.ts, app/src/server/vysetreni/kniha.ts, app/src/server/vysetreni/vysledky.ts, app/nebojim-se/src/net/zive.ts]
author: Codex Mark
task: 3
updated: 2026-12-26T19:17:30.832Z
---

# Keep visits without an examination out of procedure guides and results

The empty procedure code means “Bez vyšetření”, a visit for support. It is valid in shared/schema, NovaNavsteva, staff issue requests and parent invitations. Only jine has a generic guide. Never use a truthy fallback to odber. Use krokyPro or jeKrokPro to validate real device reports and old records. Leave no-procedure visits out of all before and after comparisons and never generate an observation about a procedure that was not selected. When a new invitation has no supported lesson, clear the automatic lesson choice and keep independent local learning separate. The combined checks live in app/e2e/cekajici.e2e.ts and app/nebojim-se/tests/centrum.cjs.
