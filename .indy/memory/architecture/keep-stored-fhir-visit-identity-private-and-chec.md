---
kind: architecture
status: active
paths: [app/src/server/iris/vyber.ts, app/src/server/vysetreni/kniha.ts]
author: Codex Julia
task: 52
updated: 2026-12-26T20:27:39.784Z
---

# Keep stored FHIR visit identity private and check it before and after the patient read

A hospital ID, given name and age can match on another FHIR server or after a birth date correction. VyberPacienta.overit returns a private per-offer comparison value. Pass it separately to KnihaNavstev.naplanovat or as the third argument to vydat for new FHIR visits. A waiting handoff always retains its original value, even when absent. After checking normal access and consent, use souhlasi(kniha.vazba(visitId), patientId) before contacting FHIR, then pass the fresh eligible PacientFhir as the third argument before loading related records. Reject a missing fresh record explicitly because the two-argument check verifies only source, mode, configured ward and ID. Missing bindings keep legacy visits local. Keep this sensitive data outside Navsteva, logs, network payloads and shared types. Retention must remove it from both the visit book and memory.
