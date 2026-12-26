---
kind: gotcha
status: active
paths: [app/src/server/iris/index.ts, app/src/client/screens/Vysledky/UcinekHuga.tsx, app/src/client/screens/Vysledky/Graf.tsx]
author: Codex Emily
task: 8
updated: 2026-12-26T14:36:05.798Z
---

# IRIS fear counts represent paired encounters

The FHIR implementation of /api/iris/ucinek pairs before and after observations by Encounter. Its deti field counts complete pairs and can include several visits for one child. The grouped rows have no date. Show examination counts and averages in the staff chart and its accessible names, and avoid using the rendering date. Resolved requests come from Centrum alerts. The local results filters do not apply to the IRIS endpoint.
