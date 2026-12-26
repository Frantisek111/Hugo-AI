---
kind: decision
status: active
paths: [app/src/server/iris/profil.ts, app/src/server/iris/bezpecny-profil.test.ts]
author: Codex Julia
task: 27
updated: 2026-12-26T16:40:13.236Z
---

# Keep production IRIS profiles local and bound to the selected patient

Production hospital profiles use only locally formatted structured fields. Skip document and vector searches and model calls, even when general AI services are enabled. Verify each FHIR resource type and exact Patient reference and join ratings to that patient’s completed Encounter. Keep staff history separate. Never include a copied note or vector match in a source label. A staff procedure selection including the empty value takes precedence over an active order. Without a selection require one unambiguous supported order. Use synthetic mixed bundles for regressions.
