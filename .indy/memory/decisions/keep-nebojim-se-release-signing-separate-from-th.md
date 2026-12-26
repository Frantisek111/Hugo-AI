---
kind: decision
status: active
paths: [app/nebojim-se/scripts/apk.mjs, app/nebojim-se/tests/apk.test.mjs, app/nebojim-se/README.md, app/nebojim-se/package.json, app/nebojim-se/app.json, app/nebojim-se/plugins/withSecureWindow.cjs]
author: Codex Julia
task: 55
updated: 2026-12-26T21:00:00.064Z
---

# Keep Nebojím se release signing separate from the Expo build

The family application cz.hugoai.hugo.nebojimse has its own existing signing identity. Keep the archived 1.1 APK read-only and preserve the original hospital key. app/nebojim-se/scripts/apk.mjs checks the archive and keystore certificate against an independent hospital fingerprint. Only --vydat creates a temporary Expo project with unsigned release Gradle settings, then invokes apksigner and writes a new verified file outside the repository. Never generate a replacement, import properties into Gradle, or publish a debug build. Use npm run test:apk for isolated tests. For an Expo upgrade, check the installed template and the package and version transforms before changing the signing guard. A hospital operator must confirm the highest deployed code and test a physical upgrade.

The local withSecureWindow.cjs plugin is part of the temporary project. It requests FLAG_SECURE in non-debug Android builds at the start of MainActivity.onCreate. Keep the pre-Gradle check independent of the plugin. After an Expo upgrade, inspect the generated Kotlin, the sole app activity and ReactModalHostView.kt before updating the guards. npm run test:apk runs a real offline prebuild and simulates the signing tools. Check recent-app previews, screenshots and casting on an installed non-debug version with synthetic data. Expo Go and debug builds cannot verify the release window.
