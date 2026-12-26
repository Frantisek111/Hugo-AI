---
kind: convention
status: active
paths: [app/nebojim-se/src/content/procedures.ts, app/nebojim-se/tests/lekce.test.ts, app/nebojim-se/docs/LEKCE.md]
author: Codex Julia
task: 46
updated: 2026-12-26T19:26:19.335Z
---

# Keep Czech lesson examples compatible with saved steps and speech

In app/nebojim-se, odber, ekg and uzv show examples for a venous draw, resting ECG and external ultrasound. The uzv code gives no body site. Keep the belly and hidden heart in Hugo’s game, and let staff explain the actual scan, preparation and attendance. Ask factual quiz questions that children with different sensations can answer equally. Preserve procedure IDs, ordered step IDs and game mappings for saved progress, stickers and speech. Checklist entries are saved by index. Run npm test in app/nebojim-se after copy edits. The tests validate generated Czech strings. Verify the spoken result separately, and consult docs/LEKCE.md for local clinical review.
