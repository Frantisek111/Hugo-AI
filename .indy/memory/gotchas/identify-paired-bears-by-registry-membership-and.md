---
kind: gotcha
status: active
paths: [app/src/client/lib/parovani.ts, app/src/client/components/ParovaniDialog.tsx, app/src/client/components/ParovaniSekce.tsx, app/src/server/link/spravce.ts]
author: Codex Paul
task: 42
updated: 2026-12-26T18:30:53.634Z
---

# Identify paired bears by registry membership and waiting requests by MAC and hello time

Use membership in snapshot.spojeni for the paired state. The registry includes offline pairings. A saved device.mac alone can survive a manual YAML edit without a pairing. A new WebSocket hello for the same waiting MAC replaces the previous request, so validate both mac and od before approving or rejecting. An unconfirmed vratit may be recovered only for the same registry id and MAC with no visit or remaining child data. A successful offline unpair revokes access and cannot verify erasure.
