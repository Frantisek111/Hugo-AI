---
kind: architecture
status: active
paths: [app/src/server/uceni, app/src/shared/uceni.ts, app/src/client/screens/Nastaveni/UceniScreen.tsx]
author: Codex Paul
task: 28
updated: 2026-12-26T16:44:40.552Z
---

# Shared guidance accepts only current reviewed Czech phrases

A visit can be evaluated twice through the summary and return hooks. Deduplicate on its random UUID digest. Use exact category matches from RADY and the procedure restrictions in lekce.ts. Never copy free text, an IRIS patient reference, a personal plan, an old edit, or a previous model completion into shared recommendations. Only distribute the exact server preview after approval of its current revision. Old top-level hodnoceni.jsonl and lekce.json can contain identifying text and are intentionally excluded without deleting them. Use statistiky/uceni for new records and statistiky/uceni-demo for demos. On restart, require every approved line to match supported lessons again.
