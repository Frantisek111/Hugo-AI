---
kind: gotcha
status: active
paths: [app/src/client/screens/Vysledky, app/src/client/components/StazeniCsv.tsx, app/src/client/api.ts, app/src/server/ucty/pristup.ts, app/src/server/vysetreni/routes.ts, app/src/server/csv.ts, app/e2e/vysledky.e2e.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T06:24:35.852Z
---

# Keep identifiable results exports tied to the current authenticated selection

Ward-scoped results can include names, ages and handovers. Keep exports behind explicit confirmation with Cancel focused. Use StazeniCsv and api.stahnoutCsv for results and activity, never a bare cookie-based anchor. Each CSV GET needs its own role and ward checks plus overitPohledExportu, the active X-Hugo-Pohled, and mandatory audit. HEAD must not generate a file or event. Once the bytes arrive, make a fresh account check before starting the browser download. Another tab can replace the cookie mid-transfer. Discard old results and pending downloads on hide, lock, timeout, account or selection change, including A → B → A. Guard text after invisible characters and leading whitespace in the CSV writer, keeping real numbers numeric even when negative. Keep the table scroller positioned so offscreen screen-reader text cannot widen a 320 px viewport. The credential-bearing config.h is a separate native attachment and must never go through the CSV blob helper.
