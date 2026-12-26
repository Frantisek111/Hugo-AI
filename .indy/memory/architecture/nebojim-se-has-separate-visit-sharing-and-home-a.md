---
kind: architecture
status: active
paths: [app/nebojim-se/src/net, app/nebojim-se/src/store, app/nebojim-se/tests]
author: Codex Julia
task: 18
updated: 2026-12-26T15:37:02.126Z
---

# Nebojím se has separate visit sharing and home account access

A hospital invitation allows viewing. Only explicit confirmation for that pairing lets the app queue completed steps and a saved plan. A new pairing, stopped sharing, expiry or reset clears the queue. The preparation POST returns an updated RodicSnapshot. A concurrent retry GET can hide it, so check the connection and request order. HTTP 409 on a late write stops sharing and fetches the read-only result. A 401 or socket close 4001 revokes access. Keep the two SecureStore tokens bound to their own server and pairing or account. Activation never includes an old bearer token. Home PIN login uses the paired account token. Backgrounding or returning to the child clears the home inbox, urgent card and listeners. Only hospital visits use generic system notifications.

Home controls require a valid initial stav message from Centrum. A WebSocket handshake through the relay can precede token verification. A 409 on a bear endpoint clears only the matching loan and settings. The parent keeps their inbox, and expiry alone does not confirm physical return. Send zapujcka.od as top-level od on both locator POST and settings PUT. Check loan identity before applying replies and never replay a rejected command against a later loan.

Run npm test in app/nebojim-se. With app and app/nebojim-se dependencies installed, npm run test:centrum exercises Fastify handlers and the real outbound relay tunnel on a random loopback port using temporary data. Keep transport mapping inside tests so the release still enforces HTTPS and WSS.
