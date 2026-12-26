---
kind: decision
status: active
paths: [app/src/server/iris/profil.ts, app/src/server/iris/profil.test.ts, app/src/server/iris/bezpecny-profil.test.ts]
author: Codex Julia
task: 36
updated: 2026-12-26T17:51:52.454Z
---

# Keep production IRIS profiles local and bound to the selected patient

Production hospital profiles use only locally formatted structured fields. Skip document and vector searches and model calls, even when general AI services are enabled. Verify the exact Patient and visit references. Keep staff history separate. Never include copied notes or matches in source labels. An explicit procedure selection including the empty value takes precedence over active orders. Otherwise require one supported order. Use lzeNabidnoutPacienta(p, dnes) before offering a patient, then pass the same Date to pacientZFhir(p, extra, dnes). An active or unspecified active status, no death indicators, an exact ID, a complete calendar birth date and one unambiguous current first given name are required. Age uses Europe/Prague and must be 0–18. Recheck before reading related records. Keep fallback values for legacy inputs only. Use synthetic mixed bundles for regressions.
