---
kind: convention
status: active
paths: [app/src/shared/ucty.ts, app/src/server/ucty/routes.ts, app/src/server/ucty/uloziste.ts, app/src/server/ucty/ucty.test.ts, app/src/client/ucty/UcetBrana.tsx, app/src/client/ucty/ZamekObrazovky.tsx, app/mobile-v2/web/screens/Brana.tsx]
author: Codex Julia
task: ""
updated: 2026-12-27T05:10:46.571Z
---

# Keep existing staff sign-in separate from new account validation

Use PrihlasovaciCislo from app/src/shared/ucty.ts for existing staff sign-in, switching users and checking a restored administrator. It accepts 1–60 characters after trimming. OsobniCislo keeps its narrower 2–30 format for creating new accounts and first setup. HTML maxLength on sign-in can truncate a pasted number into another valid number before validation. Check the full input at submission and use a fixed Czech field error without echoing the value. The desktop lock has its own switch form. The mobile app reuses its sign-in form.
