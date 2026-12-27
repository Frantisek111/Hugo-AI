---
kind: architecture
status: active
paths: [app/src/server/ucty/relace.ts, app/src/server/ucty/pristup.ts, app/src/server/routes/stav.ts, app/src/client/ucty/pohled.ts, app/src/client/ucty/ucet.ts, app/src/client/hooks/useLive.ts, app/src/client/api.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T05:53:04.115Z
---

# Bind staff actions and streams to the current account view

A shared sign-in cookie can change under an older tab. A signed-in UcetStav and every staff Snapshot carry revize_pohledu, a public UUID unrelated to the cookie and the private relace.id. Change the UUID on sign-in or changed rights. Keep it through lock and unlock. Protected staff requests send X-Hugo-Pohled. Only HTTP 409 with X-Hugo-Obnovit-Ucet set to 1 signals a session change. Other conflicts belong to the action. Match callbacks and snapshots to the view, discard stale forms and claims before reloading the account, and never retry a write automatically. Recheck access after body parsing and before delayed commits, including the private identifier because that changes on unlock. Older clients without a header still have to pass authentication and authorization.
