---
kind: convention
status: active
paths: [app/src/shared/wifi.ts, app/src/shared/schema.ts, app/src/server/routes/nastaveni.ts, app/src/client/components/TajneSeznam.tsx, app/e2e/export.e2e.ts, app/e2e/tajne.e2e.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T11:44:21.820Z
---

# Bind Wi-Fi export and administrator changes to the exact network

wifiProExport treats only an empty selection as offline. Leave both network fields blank in that case. A named profile needs exactly one matching name, a nonblank SSID and an unambiguous derived identifier. Keep original spaces. “Odběr” and “Odber” share an identifier, so neither is eligible while both exist. Reusing the name of a removed network must never attach its stored value to a new SSID. Review the saved selection again before accepting the firmware preview.

The administrator sees a fixed length mask and a per-item revision tied to the exact saved value and public network identity. Check this revision again before replacing the file. A lost acknowledgement needs a separate status read. Keep drafts out of the audit log and clear them on hide. Tests for expiry must keep the event stream live because an interruption independently ends the confirmation.
