# Protokol medvídek ↔ HUGO Centrum

Zdrojem pravdy je dokument firmwaru `firmware-arduino/PROTOCOL.md` (firmware je hotový a mění ho jen jeho autor).
V aplikaci ho přesně popisuje `src/shared/protokol.ts` (typy a validace všech zpráv).

Pro vývoj bez hardwaru: `npm run sim` (falešní medvídci mluví stejným protokolem: UDP 47800, WebSocket `/ws/zarizeni`,
párování, stav, rozhovory, upozornění, příkazy, OTA).

## 9. Rodič

Rodič se připojí ke konkrétní návštěvě jednorázovým kódem od sestry. Kód platí nejvýše sedm dní. Brána jej vymění za náhodný bearer token, jehož hash se uloží na serveru. Token opravňuje jen k jedné návštěvě. Při zavření návštěvy, zneplatnění pozvánky nebo vypršení přístupu se tokeny i rodičovské události smažou.

Rodičovské HTTP API a WebSocket běží na bráně medvídků, standardně na portu 3001. Rodič nikdy nepřistupuje k internímu lokálnímu API na portu 8787. Pro přístup mimo místní síť použijte HTTPS reverse proxy nebo relay.

Povolené HTTP cesty jsou `POST /api/rodic/pripojit` s tělem `{ "kod": "ABC234" }`, `GET /api/rodic/navsteva` a `POST /api/rodic/priprava`. Poslední dvě vyžadují `Authorization: Bearer <token>`. Příprava může obsahovat statečný plán do 200 znaků a kroky, které dítě doma prošlo.

`GET /api/rodic/navsteva` poskytuje snapshot jediné návštěvy. `POST /api/rodic/priprava` uloží rodičovský plán a přípravu. Je-li medvídek online, aktualizace dostane v konfiguraci. Když přijde později, předá se při vydání.

WebSocket `GET /ws/rodic?token=<token>` nejprve odešle snapshot a potom jen události kroku, strachu, průvodce, plánu, stavu Huga, prosby a dokončení. Server posílá `ping` každých 20 sekund. Rodič přes WebSocket nic neposílá. Přepis rozhovoru, souhrn a běžná upozornění jsou mimo rodičovské rozhraní.

Demo bez hardwaru spustíte v `app/` příkazem `npm run demo-rodic`. Nastavte `HUGO_DEMO_OSOBNI_CISLO` a `HUGO_DEMO_HESLO` správce, případně jeho relaci jako `HUGO_DEMO_COOKIE`. Volitelně lze změnit `HUGO_API_URL`, `HUGO_BRANA_URL` a `HUGO_DEMO_ODDELENI`. Skript používá jeden medvídek „Demo medvídek“, vytvoří návštěvu, vypíše kód rodiče a pošle ukázkové události. Po dokončení nebo přerušení návštěvu uzavře a medvídka vrátí. Podrobný popis API a příklady cURL a wscat jsou v [RODIC-API.md](RODIC-API.md).
