---
kind: architecture
status: active
paths: [app/src/server/storage/index.ts, app/src/server/storage/index.test.ts, app/src/server/routes/nastaveni.test.ts]
author: Codex Paul
task: 25
updated: 2026-12-26T16:03:06.418Z
---

# Live ward validation belongs in YamlStorage

Centrum keys ward access and settings by exact name. Renaming a ward removes the previous name. Keep the validation shared between YamlStorage.patchSettings and runtime reload, and attach the live account and open visit getters through hlidatOddeleni on startup. A damaged staff store reports an empty list through seznam(), so pass undefined when uloziste.poskozeno is set. Only check live sources when names disappear. Visits remain open while konec is null even when the procedure says hotovo. Do not copy closed visits or migrate history. Restore a custom voice to the general setting in a separate save before removal. On a cold start the old ward list is unavailable and offline changes require an independent consistency check.
