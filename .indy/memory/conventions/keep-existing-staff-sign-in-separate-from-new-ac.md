---
kind: convention
status: active
paths: [app/src/shared/ucty.ts, app/src/server/ucty/routes.ts, app/src/server/ucty/uloziste.ts, app/src/server/ucty/ucty.test.ts, app/src/client/ucty/UcetBrana.tsx, app/src/client/ucty/ZamekObrazovky.tsx, app/mobile-v2/web/screens/Brana.tsx, app/src/server/ucty/hesla.ts, app/src/client/ucty/prvky.tsx, app/src/client/ucty/ZmenaHesla.tsx, app/src/client/ucty/UzivatelskeMenu.tsx, app/src/client/alerts/PrivolaniOverlay.tsx, app/mobile-v2/web/screens/Ja.tsx, app/mobile-v2/web/screens/Volani.tsx, app/e2e/prihlaseni.e2e.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T14:05:25.428Z
---

# Keep existing staff sign-in separate from new account validation

Use PrihlasovaciCislo from app/src/shared/ucty.ts for existing staff sign-in, switching users and checking a restored administrator. It accepts 1–60 characters after trimming. OsobniCislo keeps its narrower 2–30 format for creating new accounts and first setup. HTML maxLength on sign-in can truncate a pasted number into another valid number before validation. Check the full input at submission and use a fixed Czech field error without echoing the value. The desktop lock has its own switch form. The mobile app reuses its sign-in form.

The account service accepts at most 72 UTF-8 bytes. Use prilisDlouheHeslo and DLOUHE_HESLO for both staff interfaces. PrihlasovaciHeslo permits a nonempty existing entry while Heslo applies the minimum eight to a new one. Preserve spaces exactly and keep the independent service length check. Validate a PIN as four ASCII digits, including leading zeroes, before any unlock or update. Filtering or clipping can turn an invalid paste into a different valid code.

After a local rejection mask every revealed value in the form while preserving its full contents for correction. Repeated errors can have identical text. A sibling field can also be the only invalid one. The desktop useChybnePole counter and mobile useChybaPole object identify each rejection. Keep the error associated with the first invalid field. Hiding the screen clears the values entirely. e2e/prihlaseni.e2e.ts exercises both interfaces, including account switching and spaces around Czech letters at exactly 72 bytes.
