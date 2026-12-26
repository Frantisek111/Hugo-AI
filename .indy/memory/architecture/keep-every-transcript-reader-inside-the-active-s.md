---
kind: architecture
status: active
paths: [app/src/server/events/prepisy.ts, app/src/server/events/faze2.ts, app/src/server/routes/rozhovory.ts, app/src/client/hooks/usePrepisNavstevy.ts]
author: Codex Paul
task: 37
updated: 2026-12-26T18:09:52.396Z
---

# Keep every transcript reader inside the active staff visit

Read staff transcripts through usePrepisNavstevy. It sends navsteva=<active UUID> or an explicit navsteva= for no active visit. Never omit this parameter in a new caller. Only older clients may omit it. The route checks the ward and visit before the mandatory audit, whose minute window is scoped to the login, device, visit and handoff counter. A delayed request can still resolve after abort, so validate the displayed result against the current snapshot and account as well.

Use Prepisy.nacti for server consumers. Every new event and annotation has a server-only predani field equal to the persisted zive.seq value. Filter before joining by message ID and strip this field before returning events. Files may survive failed cleanup and message IDs can recur. For older untagged files after a handoff, the event and receipt times must both be later than the handoff second. Keep the durable handoff record and transcript files consistent when restoring data.
