# Protokol medvídek ↔ HUGO Centrum

Zdrojem pravdy je dokument firmwaru `firmware-arduino/PROTOCOL.md` (firmware je hotový a mění ho jen jeho autor).
V aplikaci ho přesně popisuje `src/shared/protokol.ts` (typy a validace všech zpráv).

Pro vývoj bez hardwaru: `npm run sim` (falešní medvídci mluví stejným protokolem: UDP 47800, WebSocket `/ws/zarizeni`,
párování, stav, rozhovory, upozornění, příkazy, OTA).
