---
kind: architecture
status: active
paths: [app/src/server/ai/souhrn.ts, app/src/server/events/ingest.ts, app/src/server/routes/dnes.ts]
author: Codex Julia
task: 29
updated: 2026-12-26T16:49:36.242Z
---

# Bind daily results to the current transcript and handoff

A device, calendar day and boot/sequence pair are insufficient to identify a child. Daily summary files must match the ordered reply fingerprint and older unverified files cannot be displayed. After handoff Dnes requires a current transcript source for each alert. Supply odPrevzeti and rezervovano to dnesRoutes and call Prijem.zrusit at deletion to invalidate in-flight results and allow device ID reuse. The new-child counter handles normal handoffs. Late urgent classifier results keep the call but omit the old quote, reasoning and reply ID. Keep the separate staff alert list available for retained reports.
