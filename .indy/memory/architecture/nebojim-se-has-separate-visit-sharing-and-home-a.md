---
kind: architecture
status: active
paths: [app/nebojim-se/src/net, app/nebojim-se/src/store, app/nebojim-se/tests, app/nebojim-se/src/screens/rodic, app/src/client/screens/Navstevy/PozvankaDialog.tsx, app/src/client/screens/Rodice/SpravaUctu.tsx, app/src/server/domov, app/src/shared/domov.ts, app/src/shared/rodic.ts, app/src/server/rodic/sluzba.ts]
author: Codex Mark
task: 3
updated: 2026-12-27T14:04:35.750Z
---

# Nebojím se has separate visit sharing and home account access

A hospital invitation allows viewing. Only explicit confirmation for that pairing lets the app queue completed steps and a saved plan. A new pairing, stopped sharing, expiry or reset clears the queue. The preparation POST returns an updated RodicSnapshot. A concurrent retry GET can hide it, so check the connection and request order. HTTP 409 on a late write stops sharing and fetches the read-only result. A 401 or socket close 4001 revokes access. Keep the two SecureStore tokens bound to their own server and pairing or account. Activation never includes an old bearer token. Home PIN login uses the paired account token. Backgrounding or returning to the child clears the home inbox, urgent card and listeners. Only hospital visits use generic system notifications.

Home controls require a valid initial stav message from Centrum. A WebSocket handshake through the relay can precede token verification. A 409 on a bear endpoint clears only the matching loan and settings. The parent keeps their inbox, and expiry alone does not confirm physical return. Send the loan start zapujcka.od shown on screen as top-level od on locator POST and settings PUT. Check it before sending as well as after receiving a reply. After awaiting the bear, the server rechecks the phone token, account revision and exact active loan. Never replay a command against a later loan.

Confirm reading one row with {id}. For a bulk receipt pass {zpravy} containing the 1–100 distinct unread IDs from the rendered screen. The server validates the entire selection inside that household’s write and echoes it in the same order. An empty object used to mark incoming urgent messages as read, so never fall back to it. Reading does not dismiss an urgent card. Close only the exact card displayed at the time of the tap. The parent type definitions remain local to Expo. app/src/shared/domov.test.ts checks parity and the direct and relay tests cover the actual transport.

Run npm test in app/nebojim-se. With app and app/nebojim-se dependencies installed, npm run test:centrum exercises Fastify handlers and the real outbound relay tunnel on a random loopback port using temporary data. Keep transport mapping inside tests so the release still enforces HTTPS and WSS.

When sharing is enabled, saving a plan replaces the queued preference for this visit. A draft can have a different answer while dataPripravy still serializes the last confirmed choice. A queued string already on disk is a past snapshot. Do not silently regenerate it from a newer draft or another visit. Tests in tests/plan.test.ts cover the switch from holding hands with a relative to declining hand-holding.

The short code has no destination of its own. Both staff dialogs show the exact parent address beside it. In Nebojím se, start without a default origin. keKontrole validates and shows the normalized origin and the code before any network request, including after a QR scan. Changing the code or backgrounding the form clears the reviewed address. A pairing ending in the background cannot activate the phone. On restart a missing or invalid destination invalidates the association before reading or migrating stored access. Never fall back to a public example host.

Both family code types accept up to 20 input units before removing spaces and hyphens. Check ASCII letters and digits before uppercasing. The React Native field allows one extra unit so that even a clipped paste remains invalid. Keep upravitKod in the Expo package aligned with kodRodice in shared/rodic.ts. A completed code must be exactly six characters. Validate it before replacing an established visit or home session. The QR scan includes an address and can be much longer, so apply this limit only to the raw code itself.
