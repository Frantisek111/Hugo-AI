---
kind: architecture
status: active
paths: [app/nebojim-se/src/net, app/nebojim-se/src/store, app/nebojim-se/tests]
author: Codex Julia
task: 1
updated: 2026-12-26T15:00:54.693Z
---

# Nebojím se has separate visit sharing and home account access

A hospital invitation allows viewing. Only explicit confirmation for that pairing lets the app queue completed steps and a saved plan. A new pairing, stopped sharing, expiry or reset clears the queue. The preparation POST returns an updated RodicSnapshot. A concurrent retry GET can hide it, so check the connection and request order. HTTP 409 on a late write stops sharing and fetches the read-only result. A 401 or socket close 4001 revokes access. Keep the two SecureStore tokens bound to their own server and pairing or account. Activation never includes an old bearer token. Home PIN login uses the paired account token. Backgrounding or returning to the child clears the home inbox, urgent card and listeners. Only hospital visits use generic system notifications. Run npm test in app/nebojim-se. When both packages are installed, npm run test:centrum exercises the real local HTTP and WebSocket handlers using temporary data.
