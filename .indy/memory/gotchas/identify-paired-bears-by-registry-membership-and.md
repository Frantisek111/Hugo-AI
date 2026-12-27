---
kind: gotcha
status: active
paths: [app/src/client/lib/parovani.ts, app/src/client/components/ParovaniDialog.tsx, app/src/client/components/ParovaniSekce.tsx, app/src/server/link/spravce.ts, app/src/client/components/PanelZarizeni.tsx, app/src/client/components/OdparovaniDialog.tsx, app/e2e/parovani.e2e.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T12:56:52.441Z
---

# Identify paired bears by registry membership and waiting requests by MAC and hello time

Use membership in snapshot.spojeni for the paired state. The registry includes offline pairings. A saved device.mac alone can survive a manual YAML edit without a pairing. A new WebSocket hello for the same waiting MAC replaces the previous request, so validate both mac and od before approving or rejecting. An unconfirmed vratit may be recovered only for the same registry id and MAC with no visit or remaining child data. A successful offline unpair revokes access and cannot verify erasure.

For an existing record, preserve the original ward, room and bear name in puvodni separately from the intended changes. Compare these with the latest storage inside the update alongside puvodni_mac and ceka_od. Unpair only the MAC and original location the administrator reviewed. If a replacement arrives while the confirmation is open, preserve that warning and the original address. Recheck the trigger ref on close because the triggering button can be a new DOM node.

The outer PanelZarizeni owns this public confirmation. Keep its private content keyed by klicPredani, including MAC, so replacement discards old drafts, patient information and transcripts. Keying the whole panel by MAC also disposed of the warning on replacement. The browser test exercises both Nastavení and Diagnostika across that change.
