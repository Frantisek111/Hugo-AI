---
kind: gotcha
status: active
paths: [app/src/client/components/DefaultsEditor.tsx, app/src/client/components/settings.tsx, app/src/client/screens/Nastaveni/NastaveniScreen.tsx, app/e2e/vychozi.e2e.ts, app/src/client/screens/Nastaveni/HlasScreen.tsx, app/src/server/storage/revizeNastaveni.ts, app/src/server/routes/nastaveni.ts, app/src/server/storage/index.ts, app/src/client/hooks/useDraft.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T11:43:58.164Z
---

# Keep child identity outside reusable firmware settings and guard ward names

A defaults save keeps all legitimate firmware fields, including PROCEDURE. Clear CHILD_NAME and CHILD_AGE even when a legacy file supplied values. Personal details belong to the visit. Production strips these defaults on read and rejects attempts to save nonempty values.

PUT /api/nastaveni replaces complete groups. Capture revize_nastaveni from the unlocked administrator snapshot used to start the draft. Production expects X-Hugo-Nastaveni as a JSON map covering exactly the edited top-level keys, including hlas_oddeleni for a whole voice map. The server checks current permissions and field revisions after reloading the file. A restart invalidates old revisions. Preserve the draft on 409. With a missing receipt, read status before making a new decision and never retry a write automatically.

Renaming a ward removes its old key. Check references from the live snapshot and leave final validation to storage because other assignments may be newer. To restore the general voice, review the defaults, omit only that ward from the current voice map and save this change separately before removing the ward. Removing an override needs no voice provider access.
