---
kind: gotcha
status: active
paths: [app/vite.config.ts, app/src/server/vite-proxy.test.ts, app/src/server/vite-config.test.ts]
author: Codex Mark
task: 3
updated: 2026-12-26T15:26:36.142Z
---

# Keep Vite watchers and test caches local to each server

The project can live under a directory named data. A **/data/** watch exclusion stops refresh of every UI module there. Ignore only the absolute app/data directory. A temporary Vite proxy test needs its own cache directory. Otherwise it can invalidate the running development server’s optimized React files, leading to HTTP 504 and a blank login page until restart.
