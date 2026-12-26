---
kind: convention
status: active
paths: [app/nebojim-se/src/content/procedures.ts, app/nebojim-se/tests/lekce.test.ts, app/nebojim-se/docs/LEKCE.md, app/nebojim-se/src/screens/Plan.tsx, app/nebojim-se/tests/plan.test.ts]
author: Codex Julia
task: 48
updated: 2026-12-26T19:45:05.144Z
---

# Keep Czech lesson examples compatible with saved steps and speech

In app/nebojim-se, odber, ekg and uzv show examples for a venous draw, resting ECG and external ultrasound. The uzv code gives no body site. Keep the belly and hidden heart in Hugo’s game, and let staff explain the actual scan, preparation and attendance. Ask factual quiz questions that children with different sensations can answer equally. Preserve procedure IDs, ordered step IDs and game mappings for saved progress, stickers and speech. Checklist entries are saved by index. Run npm test in app/nebojim-se after copy edits. The tests validate generated Czech strings. Verify the spoken result separately, and consult docs/LEKCE.md for local clinical review.

A plan always has three questions and a separate summary. Preserve the plan.ruka speech key. Hand-holding is one choice stored by ID, including bez to decline and jiny for another trusted person without a name. Never infer who will attend from this answer. Changing the option list also affects how src/store/obnova.ts validates drafts and completed plans. The child sees first-person Czech, while the parent and staff see the same wish in third person through textPlanu. Keep the 200-character transport limit, the single confirmed plan and the distinction between an edit and a save. Test these in tests/plan.test.ts and tests/spojeni.test.ts.
