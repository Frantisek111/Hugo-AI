---
kind: gotcha
status: active
paths: [app/src/client/components/DefaultsEditor.tsx, app/src/client/components/settings.tsx, app/src/client/screens/Nastaveni/NastaveniScreen.tsx, app/e2e/vychozi.e2e.ts, app/src/client/screens/Nastaveni/HlasScreen.tsx]
author: Codex Emily
task: 24
updated: 2026-12-26T15:56:10.822Z
---

# Keep child identity outside reusable firmware settings and guard ward names

The settings endpoint replaces entire groups. A defaults save must keep every legitimate firmware field including PROCEDURE and explicitly set CHILD_NAME and CHILD_AGE to empty strings, even if a legacy record supplied values. Personal details remain part of the individual visit. Renaming a ward removes its old key. Protect known references in the live snapshot and retain the draft on server 409 because other assignments may be invisible or newer. To restore the general voice, reread the active ward voice map and check that the target is unchanged. Omit only that ward in a separate save before attempting removal. No voice provider access is needed for removal. A full-map update still has no server version precondition.
