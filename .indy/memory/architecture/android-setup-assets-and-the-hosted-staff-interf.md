---
kind: architecture
status: active
paths: [app/mobile, app/mobile-v2, app/src/server/mobil.ts]
author: Codex Paul
task: 10
updated: 2026-12-26T14:39:15.522Z
---

# Android setup assets and the hosted staff interface

Capacitor packages each staff app’s www directory independently. Only mobile-v2/web is hosted by Centrum. Set the same single HTTPS HUGO_MOBIL_ORIGIN for the server and each Android build before npm run android:sync. Keep both deployment.mjs validators aligned with adresaOddeleni in src/server/mobil.ts. Preserve the scheme and nonstandard ports on retry. Both ServerAddress classes check the provisioned origin and a saved verification marker before reusing a session. Only explicit --local-test debug packages with a .test suffix enable private HTTP. Test both wrappers from app with JDK 21 and Chromium using node --test --test-concurrency=1 mobile-v2/tests/trust.mjs mobile-v2/tests/android.mjs. Sync checks staging without writing tracked release APKs. Hardware checks are in app/mobile/README.md.
