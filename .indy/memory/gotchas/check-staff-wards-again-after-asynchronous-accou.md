---
kind: gotcha
status: active
paths: [app/src/server/ucty/sluzba.ts, app/src/server/ucty/index.ts, app/src/server/ucty/sluzba.test.ts]
author: Codex Julia
task: 26
updated: 2026-12-26T16:04:54.302Z
---

# Check staff wards again after asynchronous account preparation

A pending staff creation has no entry in the directory yet, so the settings editor cannot detect it. In SluzbaUctu, check the selected wards once more after the last asynchronous step and before saving. The production registration in ucty/index.ts reloads the YAML settings before providing that list. Check inherited assignments on edits and reactivation too. Keep historical sign-in and administrator setup independent. The regression test in ucty/sluzba.test.ts changes the list during creation using temporary files.
