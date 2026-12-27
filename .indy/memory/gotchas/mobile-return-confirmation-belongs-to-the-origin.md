---
kind: gotcha
status: active
paths: [app/mobile-v2/web/screens/Medvidek.tsx, app/mobile-v2/tests/android.mjs, app/src/client/screens/Zarizeni/VratitDialog.tsx, app/src/client/hooks/usePredani.ts, app/src/client/api.ts, app/src/server/routes/zarizeni.ts, app/src/server/ucty/vraceni.ts, app/src/server/ucty/pohled.ts, app/e2e/firmware.mjs]
author: Codex Mark
task: 3
updated: 2026-12-27T12:09:54.487Z
---

# Mobile return confirmation belongs to the original visit

Capture the original visit UUID (explicit null for a legacy assignment) and PohledZarizeni.revizeVraceni on opening a return. Both are required in production. Send { navsteva, revize_vraceni } to /vratit and /nove-dite. Do not refresh the revision behind an open confirmation. A changed room, pairing, child or assignment or a 409 requires fresh review. Production tests need a new authenticated /api/stav snapshot after issue to obtain revize_vraceni[id]. The revision is an opaque process-local HMAC. Keep child details off the return request. The server verifies the reloaded device inside storage.patch before any reset. Distinguish a saved return from acknowledgement by the bear. Disable the old selection after a lost response. Discard pending private UI on staff, access or pairing changes, including after unlocking. Run mobile-v2/tests/android.mjs, e2e/predani.e2e.ts and the isolated production e2e/firmware.mjs to exercise stale location, delayed responses, focus and a real simulated return.
