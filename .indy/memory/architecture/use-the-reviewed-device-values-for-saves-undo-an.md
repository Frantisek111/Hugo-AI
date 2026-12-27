---
kind: architecture
status: active
paths: [app/src/server/routes/zarizeni.ts, app/src/server/ucty/pamet.ts, app/src/client/lib/upravaZarizeni.ts, app/src/client/hooks/useDeviceDraft.ts, app/src/client/screens/Detail/DevicePanels.tsx, app/e2e/upravy.e2e.ts, app/e2e/pamet.e2e.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T12:57:05.030Z
---

# Use the reviewed device values for saves, undo and memory removal

Two staff stations can act on the same bear during a single visit. A visit UUID alone cannot protect an undo or an indexed deletion. For a device PUT use upravaZarizeni with the device as it was when editing began. pred_zmenou holds the registry MAC, ward and the original values of exactly the fields being submitted. Only the checked saved response can be the basis for undo. Reloading a conflict must preserve unrelated edits.

Memory removal sends the current visit and the opaque revize_pameti from the snapshot with the reviewed list. The server binds that version to the device, pairing, ward, visit and exact ordered facts. It changes across restarts. Never fetch a fresh version and retry an old index, or send old patient text back as an identifier. A change requires another review. The delete affects Centrum only. Wait for the separate device reset at return.

For both operations authorize and compare inside the YamlStorage.patch callback after its file reload. A 409 means review again. A lost reply can follow an actual write and must not trigger an automatic retry.

The active visit record must also track deliberate name and room changes. Update it from the saved device after the checked write. A pending issue, a fresh connection and an automatic update wait for agreement between visit and device before releasing a child profile. A volume adjustment is independent of that comparison.
