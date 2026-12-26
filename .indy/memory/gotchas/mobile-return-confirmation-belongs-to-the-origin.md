---
kind: gotcha
status: active
paths: [app/mobile-v2/web/screens/Medvidek.tsx, app/mobile-v2/web/screens/Vydat.tsx, app/mobile-v2/web/screens/Brana.tsx, app/mobile-v2/web/ui/prvky.tsx, app/mobile-v2/tests/android.mjs, app/src/server/vysetreni/prikazy.ts, app/src/server/routes/nastaveni.test.ts]
author: Codex Paul
task: 37
updated: 2026-12-26T18:10:05.033Z
---

# Mobile return confirmation belongs to the original visit

When opening a return sheet, capture the visit ID and pass it to api.vratit. Pass explicit null when the device had no visit. Production rejects an omitted argument with 409. The compatibility path for older callers applies only outside production. In production-mode tests, capture the visit UUID from the issue that created it and send it as { navsteva } on return. A linked waiting visit fixes the ward, procedure, patient, name and age. Loss, change or a 409 requires explicit reselection. Reset pending detail actions on assignment change and the toast queue on lock or permission change. Hiding those elements can leave sensitive text in the DOM. Run node --test mobile-v2/tests/android.mjs from app to exercise delayed responses and urgent PIN acknowledgement.
