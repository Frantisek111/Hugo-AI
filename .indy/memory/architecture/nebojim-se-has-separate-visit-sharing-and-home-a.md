---
kind: architecture
status: active
paths: [app/nebojim-se/src/net, app/nebojim-se/src/store, app/nebojim-se/tests]
author: Codex Julia
task: 1
updated: 2026-12-26T14:48:32.003Z
---

# Nebojím se has separate visit sharing and home account access

A parent's hospital invitation allows viewing. Only explicit confirmation for that pairing lets the app queue completed steps and a saved plan. A new pairing, stopped sharing, expiry or reset clears the queue. Centrum returns a full RodicSnapshot from the preparation POST, so a concurrent retry GET can hide its result. Check the current connection and request order before applying any response. Keep both tokens in separate SecureStore keys bound to the server and pairing or account. Activation never includes an old bearer token. Home PIN login uses the existing token only for the paired account. Returning to the child clears the home inbox, urgent card and listeners. Regressions are covered by npm test in app/nebojim-se.
