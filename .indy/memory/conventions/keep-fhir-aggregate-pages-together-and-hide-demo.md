---
kind: convention
status: active
paths: [app/src/server/iris/fhir.ts, app/src/server/iris/fhir.test.ts]
author: Codex Julia
task: 35
updated: 2026-12-26T17:38:52.500Z
---

# Keep FHIR aggregate pages together and hide demo records on reads

FhirKlient.hledat reads one page. Use hledatVse for aggregate reports that cannot tolerate partial results. The continuation must point to the exact original configured search origin and path. Counts include only matching resources before demo filtering. Identical includes can recur on later pages, conflicting copies fail the query. A missing total is valid under R4. Only cfg.demo === true permits Hugo demo tags on reads. Keep id and meta in projected search fields. Bound time for the complete operation, including streamed bodies. Do not copy upstream diagnostics or query addresses into public errors.
