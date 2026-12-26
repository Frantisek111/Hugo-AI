---
kind: architecture
status: active
paths: [app/src/server/ai/souhrn.ts, app/src/server/events/ingest.ts, app/src/server/routes/dnes.ts, app/src/client/screens/Dnes/useDnes.ts, app/src/client/screens/Dnes/DnesScreen.tsx, app/src/shared/udalosti.ts, app/e2e/dnes.e2e.ts]
author: Codex Paul
task: 33
updated: 2026-12-26T17:23:47.825Z
---

# Bind daily results to the current transcript and handoff

A device, calendar day and boot/sequence pair are insufficient to identify a child. Daily summary files must match the ordered reply fingerprint and older unverified files cannot be displayed. After handoff Dnes requires a current transcript source for each alert. Supply odPrevzeti and rezervovano to dnesRoutes and call Prijem.zrusit at deletion to invalidate in-flight results and allow device ID reuse. The new-child counter handles normal handoffs. Late urgent classifier results keep the call but omit the old quote, reasoning and reply ID. Keep the separate staff alert list available for retained reports.

Bind Dnes cards and refresh requests to the visit from the same live snapshot as the child. In production the body must carry navsteva, explicitly null for a bear with no visit. Verify the visit before and after generation. Discard old client operations on assignment, access or connection changes. A POST response has no visit ID, so display only the follow-up GET after comparing it with the live assignments. Use generovani_dostupne to distinguish disabled generation from a retryable error.
