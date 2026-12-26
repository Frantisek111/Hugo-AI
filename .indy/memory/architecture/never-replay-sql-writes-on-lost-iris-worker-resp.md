---
kind: architecture
status: active
paths: [app/src/server/iris/sidecar.ts, app/sidecar/iris_sql.py, app/src/server/iris/sidecar.test.ts, app/sidecar/test_iris_sql.py]
author: Codex Julia
task: 39
updated: 2026-12-26T18:14:44.897Z
---

# Never replay SQL writes on lost IRIS worker responses

IrisSql sends bounded LF-delimited UTF-8 JSON to a private Python worker through stdin and stdout. It has no listening port. Match each reply by process and ID. Include queue time in deadlines. A failed commit or dropped reply is an uncertain outcome. Never resubmit the statement automatically. Discard a failed connection, reject pending calls on process loss and allow a fresh explicit call. Keep raw SQL, errors and credentials out of diagnostics. Test with simulated workers and fake drivers only.
