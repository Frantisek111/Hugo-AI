---
kind: convention
status: active
paths: [app/nebojim-se/src/content/procedures.ts, app/nebojim-se/tests/lekce.test.ts, app/nebojim-se/docs/LEKCE.md, app/nebojim-se/src/screens/Plan.tsx, app/nebojim-se/tests/plan.test.ts, app/nebojim-se/src/screens/Lekce.tsx, app/nebojim-se/src/games/PoKrocich.tsx, app/nebojim-se/src/games/kroky.ts, app/nebojim-se/src/games/Socha.tsx, app/nebojim-se/src/i18n/cs.ts, app/nebojim-se/tests/hry.test.ts]
author: Codex Julia
task: 53
updated: 2026-12-26T20:50:50.057Z
---

# Keep Czech lesson examples compatible with saved steps and speech

In app/nebojim-se, odber, ekg and uzv show examples for a venous draw, resting ECG and external ultrasound. The uzv code gives no body site. Keep the belly and hidden heart in Hugo’s game, and let staff explain the actual scan, preparation and attendance. Ask factual quiz questions that children with different sensations can answer equally. Preserve procedure IDs, ordered step IDs and game mappings for saved progress, stickers and speech. Checklist entries are saved by index. Run npm test in app/nebojim-se after copy edits. The tests validate generated Czech strings. Verify the spoken result separately, and consult docs/LEKCE.md for local clinical review.

A plan always has three questions and a separate summary. Preserve the plan.ruka speech key. Hand-holding is one choice stored by ID, including bez to decline and jiny for another trusted person without a name. Never infer who will attend from this answer. Changing the option list also affects how src/store/obnova.ts validates drafts and completed plans. The child sees first-person Czech, while the parent and staff see the same wish in third person through textPlanu. Keep the 200-character transport limit, the single confirmed plan and the distinction between an edit and a save. Test these in tests/plan.test.ts and tests/spojeni.test.ts.

The ten games in src/games/kroky.ts keep a second, untimed three-tap path. Keep the existing companion choice. Resolve reduced motion and screen reader preferences before mounting the original exercise, as it may start a countdown or subscribe to motion. A switch increments the attempt number, which prevents a stale callback from completing even a second instance of the same game. Give the new step voice its own key, keep its button and skip outside the scroll area and avoid storing the choice or progress. Playing and skipping both lead to the question. Only the existing lesson flow may award completion and send authorized updates. Check tests/hry.test.ts and verify on a small Android screen with TalkBack and enlarged text.
