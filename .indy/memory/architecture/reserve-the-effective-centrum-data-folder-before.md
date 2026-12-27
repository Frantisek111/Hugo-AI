---
kind: architecture
status: active
paths: [app/src/server/index.ts, app/src/server/produkce.ts, app/src/server/spustit.ts, app/src/server/provoz/predStartem.ts, app/src/server/provoz/rezervaceDat.mjs, app/scripts/zaloha.mjs, app/e2e/provoz.mjs, app/e2e/ukazka.mjs]
author: Codex Mark
task: 3
updated: 2026-12-27T14:35:08.826Z
---

# Reserve the effective Centrum data folder before importing storage in either launcher

Server imports can create device settings before Fastify binds a port. A different port is no protection against two writers. Development rejects production mode both before and after dotenv. Both launchers resolve the actual local folder and await rezervovatProCentrum before importing the service that loads routes and storage. Preserve that order and the HUGO_DATA_DIR pin, including when moving imports. Keep preflight and backup verification read-only.

The reservation is a cooperative local IPC listener named by a digest of the canonical directory. The offline tool shares it for both the source data and intended data destination and awaits both releases in finally. Keep the operator's offline confirmation. Other machines, old versions, separate IPC namespaces and unrelated writers remain outside this check. On conflicts fail in Czech before creating a target, never remove a pre-existing socket or take over a live service. The production integration rehearsal uses a different port, a failed live backup, then shutdown, restore to a fresh folder and sign-in.
