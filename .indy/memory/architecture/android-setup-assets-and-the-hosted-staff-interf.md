---
kind: architecture
status: active
paths: [app/mobile/www, app/mobile-v2/www, app/mobile-v2/web, app/mobile-v2/tests/android.mjs]
author: Codex Paul
task: 2
updated: 2026-12-26T14:17:17.482Z
---

# Android setup assets and the hosted staff interface

Capacitor packages each Android app’s www directory independently. Keep their origin validation and retry behavior aligned, preserve explicit HTTPS and ports, and test using node --test mobile-v2/tests/android.mjs from app. A bare local IPv4 shortcut uses HTTP for testing. Never strip the scheme before retrying a complete origin. Only mobile-v2/web is served from Centrum. Run android:sync in each Android package to check asset copies without overwriting tracked APKs.
