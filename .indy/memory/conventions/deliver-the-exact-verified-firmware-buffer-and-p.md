---
kind: convention
status: active
paths: [app/src/server/firmware/sklad.ts, app/src/server/firmware/sklad.test.ts]
author: Codex Paul
task: 49
updated: 2026-12-26T19:51:35.874Z
---

# Deliver the exact verified firmware buffer and preserve interrupted writes

The firmware store expects a private local disk with hard-link support, protected ancestor paths and no symlinks. Use an operator-selected name and SHA-256 version, and send the buffer returned by SkladFirmwaru.overit directly. Reopening its path would lose the version check. Store limits are 16 images of 3 MiB and 128 entries. A surviving .zapis may hold the only copy of a displaced image. Stop Centrum and inspect both locations before recovery. Never clean that directory blindly.
