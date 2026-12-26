---
kind: architecture
status: active
paths: [app/src/server/alerts/engine.ts, app/src/shared/udalosti.ts, app/src/server/events/ingest.ts, app/src/client/alerts/privolani.ts, app/mobile-v2/web/screens/Volani.tsx, app/src/server/vysetreni/kniha.ts, app/src/server/link/spravce.ts]
author: Codex Mark
task: 3
updated: 2026-12-26T17:48:31.760Z
---

# Home alerts stay separate when a bear is reused

On a staff alert, domov identifies a home loan and predchozi identifies a detached or unassigned report. Neither may be enriched from the current child, room or transcript. Distinct visits can have identical wording at the same timestamp. Home deduplication belongs to the loan service. Ward alerts use the handoff counter in zive.json on replay and retain their original location when known. Preserve unresolved urgent calls and their escalation deadlines on return. The jdu endpoint records responsibility. A call outside the current visit says Přebírám. Exclude both flags from visit summaries, exports, the ward card and parent views. The browser only shows fixed Czech text outside Centrum.

The WebSocket acknowledgement must survive erased transcripts. Preserve every received alert key on the server log row through merges, replay and compaction. A late alert may use its original ward only if exactly one completed, identifiable visit covers the whole second. A missing time, invalid time or the second of a handoff cannot safely identify a child. Neurcene accompanies predchozi for these cases. Display only the device ID and fixed Czech instructions until the source can be checked. Legacy calls without volat take their default after replay, preserving any explicit false.
