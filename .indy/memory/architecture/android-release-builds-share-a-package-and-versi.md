---
kind: architecture
status: active
paths: [app/mobile/scripts, app/mobile-v2/scripts, app/mobile-v2/tests/release.mjs, app/mobile/README.md]
author: Codex Paul
task: 31
updated: 2026-12-26T17:06:01.659Z
---

# Android release builds share a package and version sequence

Both staff Android editions use cz.hugo.centrum. The checked-in debuggable APKs use codes 3 and 5. Keep increasing versionCode across both in app/mobile/scripts/build.mjs and check against the hospital’s highest issued code via HUGO_ANDROID_LAST_VERSION_CODE. Keep the whole repository available when building mobile-v2 because both entry points share the generator. npm run apk is debug only. npm run apk:release requires a prepared Android project and pinned HTTPS and produces one unsigned file in a fresh directory, checked against Gradle metadata and aapt2. Hospital signing, certificate continuity and a real upgrade are separate. Use node --test mobile-v2/tests/release.mjs from app to exercise packaging without Gradle, keys or SDK downloads.
