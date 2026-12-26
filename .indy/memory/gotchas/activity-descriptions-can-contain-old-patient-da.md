---
kind: gotcha
status: active
paths: [app/src/server/audit.ts, app/src/server/ucty/routes.ts, app/src/client/screens/Nastaveni/ZaznamScreen.tsx]
author: Codex Emily
task: 15
updated: 2026-12-26T15:01:33.991Z
---

# Activity descriptions can contain old patient data and shared action codes

Serve administrator activity records through nacistCinnosti and cinnostiCsv in app/src/server/audit.ts. Old vydat and vratit descriptions include names, ages and procedures. Delimiters can occur inside the name. The same codes can represent planning or closing a visit without a bear. Keep the action IDs, staff identity, device ID, time and reaction metadata, and derive sensitive descriptions from safe flags. Review the writer and both response formats for each new action. Access to raw audit.jsonl and backups needs separate controls because read-time masking preserves the original bytes.
