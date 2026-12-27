---
kind: architecture
status: active
paths: [app/src/server/uceni, app/src/shared/uceni.ts, app/src/shared/rady.ts, app/src/client/lib/apiUceni.ts, app/src/client/screens/Nastaveni/UceniScreen.tsx, app/src/client/screens/Nastaveni/PotvrditRady.tsx, app/e2e/uceni.e2e.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T14:56:59.471Z
---

# Shared guidance accepts only current reviewed Czech phrases

A visit can be evaluated twice through the summary and return hooks. Deduplicate on its random UUID digest. Use exact category matches from RADY and the procedure restrictions in shared/rady.ts. Never copy free text, an IRIS patient reference, a personal plan, an old edit, or a previous model completion into shared recommendations. The server counts distinct observations and composes the preview through the shared dictionary. Only distribute that exact preview after explicit approval of its current revision. Old top-level hodnoceni.jsonl and lekce.json can contain identifying text and are intentionally excluded without deleting them. Use statistiky/uceni for new records and statistiky/uceni-demo for demos. On restart, require every approved line to match supported lessons again.

An empty selection does not revoke a previous approval automatically. After explicit withdrawal with the current revision, store a version marked odvolano and request clearing guidance via config.lekce set to the empty string. Resend that request on reconnect after withdrawal or when prior guidance was excluded without a replacement. A clean first installation sends nothing. Devices do not acknowledge this request.

Every switch now sends PUT /api/uceni/lekce/:id with exactly {zapnuto, revize}. The UUID belongs to the displayed StavUceni. The server checks it immediately before saving and returns a fresh revision. A stale change is a conflict even when someone switched off and back on. Approval and withdrawal still require {text, revize}. The lazy client/lib/apiUceni.ts binds the original response object to a single signed-in staff view, verifies the dictionary and history, and consumes the review before sending one write. Never clone the object before confirmation. If the reply is incomplete, refresh and check the recorded version. Missing approval data is not evidence that withdrawal succeeded.
