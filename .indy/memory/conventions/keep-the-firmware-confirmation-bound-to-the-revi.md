---
kind: convention
status: active
paths: [app/src/client/components/FirmwareSekce.tsx, app/src/client/screens/Zarizeni/FirmwareDialog.tsx, app/src/client/lib/firmware.ts, app/src/client/lib/firmware.test.ts, app/e2e/firmware.e2e.ts]
author: Codex Paul
task: 51
updated: 2026-12-26T20:35:18.404Z
---

# Keep the firmware confirmation bound to the reviewed devices and file

Centrum requires an explicit firmware overview permission and an unlocked live administrator session. Carry the original file name and SHA-256 through deletion or dispatch. A device command also carries the selected MAC and ota_revize. Stop all unsent commands after a lock, lost stream, view change, refusal or changed targets. A pending OTA event for a command just sent can arrive before its HTTP response. That bear remains unavailable for issue until the server clears the pending state. Treat receipt as a command acknowledgment and verify installation separately after reconnection.
