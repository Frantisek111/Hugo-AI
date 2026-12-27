---
kind: architecture
status: active
paths: [app/src/server/ucty/relace.ts, app/src/server/ucty/pristup.ts, app/src/server/routes/stav.ts, app/src/client/ucty/pohled.ts, app/src/client/ucty/ucet.ts, app/src/client/hooks/useLive.ts, app/src/client/api.ts, app/src/client/ucty/heslo.ts, app/mobile-v2/web/ui/prvky.tsx, app/src/server/ucty/sluzba.ts, app/src/shared/ucty.ts, app/src/client/screens/Nastaveni/UzivateleScreen.tsx, app/src/client/screens/Nastaveni/DocasneHesloDialog.tsx]
author: Codex Mark
task: 3
updated: 2026-12-27T07:48:00.589Z
---

# Bind staff actions and streams to the current account view

A shared sign-in cookie can change under an older tab. A signed-in UcetStav and every staff Snapshot carry revize_pohledu, a public UUID unrelated to the cookie and the private relace.id. Change the UUID on sign-in or changed rights. Keep it through lock and unlock. Protected staff requests send X-Hugo-Pohled. Only HTTP 409 with X-Hugo-Obnovit-Ucet set to 1 signals a session change. Other conflicts belong to the action. Match callbacks and snapshots to the view, discard stale forms and claims before reloading the account, and never retry a write automatically. Recheck access after body parsing and before delayed commits, including the private identifier because that changes on unlock. Older clients without a header still have to pass authentication and authorization.

A cookie can change before the browser finishes reading a sign-in reply. Keep the restrictive tab marker before posting credentials. On interrupted sign-in stay signed out, on a disputed unlock request the restricted view again for the same account. Only a confirmed matching unlock may continue a call response. Cancel verification on hide and remove drafts, including the keypad buffer. The tab marker is a local precaution and never authenticates a request.

The staff directory has a second, independent revision. A managed account change supplies X-Hugo-Ucet from that row’s revize_uctu. Keep the WeakMap keyed by the exact immutable stored record. An edit, login, reset, change of access or server restart invalidates the previous value. Check the original recipient and the acting administrator again after hashing. A 409 on a stale or inactive target leaves the administrator signed in. The handoff displays the employee first, then checks the exact recipient against a fresh protected list before any temporary credential appears. The two-minute display limit is independent of credential validity. Once dismissed, hidden or locked, no late response may bring it back. A write may finish after the first refresh, so keep an explicit reload available.
