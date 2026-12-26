---
kind: gotcha
status: active
paths: [app/src/client/screens/Vysledky, app/src/server/csv.ts, app/e2e/vysledky.e2e.ts]
author: Codex Emily
task: 17
updated: 2026-12-26T15:27:48.405Z
---

# Keep identifiable results exports tied to the current authenticated selection

The ward-limited GET /api/vysledky?format=csv starts an audited export and can include names, ages and handover text. Keep this request behind explicit confirmation with Cancel focused. Discard pending downloads and old rows when the current query, visibility or lock state changes, including a return to the same selection. In the shared CSV writer, guard text even after invisible characters and leading whitespace. Keep true numbers numeric, including negative differences. Narrow screens need a positioned table scroller so absolutely positioned screen-reader text in offscreen columns does not widen the page. The 320 px Playwright case guards that behavior.
