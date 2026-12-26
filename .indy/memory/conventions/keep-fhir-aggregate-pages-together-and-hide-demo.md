---
kind: convention
status: active
paths: [app/src/server/iris/fhir.ts, app/src/server/iris/fhir.test.ts]
author: Codex Julia
task: 38
updated: 2026-12-26T18:00:10.769Z
---

# Keep FHIR aggregate pages together and hide demo records on reads

FhirKlient.hledat reads one page. Use hledatVse for aggregate reports that cannot tolerate partial results. The continuation must point to the exact original configured search origin and path. Counts include only matching resources before demo filtering. Identical includes can recur on later pages, conflicting copies fail the query. A missing total is valid under R4. Only cfg.demo === true permits Hugo demo tags on reads. Keep id and meta in projected search fields. Bound time for the complete operation, including streamed bodies. Do not copy upstream diagnostics or query addresses into public errors.

Use hledatSoukrome for private fields. Send one form POST to [type]/_search. Never fall back to a GET or follow, return or log the continuation URL. The dalsi flag uses next or a total above the number of matches before demo filtering. Keep request bodies out of logs.
