---
kind: convention
status: active
paths: [app/src/client/lib/zarizeni.ts, app/src/client/screens/Zarizeni/useVydani.ts, app/mobile-v2/web/lib/medvidci.ts]
author: Codex Paul
task: 22
updated: 2026-12-26T15:34:41.159Z
---

# Device readiness requires an explicit idle report and a live Centrum snapshot

Use lzeVydat(p) from client/lib/zarizeni for staff issue controls and filters. A connected device starts with stav null. A ready fixture must send pripojeno true, stav 'klid' and v_rozhovoru false with no assignment or residual child data. A conversation may pause while stav is 'klid'. The separate browser connection must also be live and unlocked. Do not recover issue controls on an SSE open or ping before the fresh snapshot. Keep return and inspection paths independent of eligibility.
