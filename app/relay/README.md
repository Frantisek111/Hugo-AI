# Rodičovské spojení přes relay

HUGO Centrum v nemocnici otevírá jediný odchozí WebSocket do VPS. Telefon rodiče se připojuje přes HTTPS k `centrum.hugo-ai.cz`. Relay předává jen rodičovské cesty pod `/api/rodic/` (GET, POST, PUT: návštěvy i Hugo domů) a `/ws/rodic`. Cokoli jiného vrátí 404. Přihlášení rodiče, omezení pokusů a zpracování dat obstarává HUGO Centrum.

## VPS

1. Nasměrujte DNS `centrum.hugo-ai.cz` na VPS s Caddy a Node.js 22 nebo novějším. Pro Caddy zpřístupněte veřejné porty 80 a 443.
2. Zkopírujte na VPS `app/relay/`. V tomto adresáři spusťte `npm ci --omit=dev`. Nastavte `RELAY_TOKEN` v prostředí služby na náhodnou hodnotu, například z `openssl rand -hex 32`. Stejný token nastavte v nemocnici. S těmito proměnnými spouštějte `npm start` pod správcem služeb.
3. Použijte přiložený `Caddyfile` a před načtením ověřte konfiguraci příkazem `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`. Relay naslouchá na `127.0.0.1:3010`. Pokud změníte `RELAY_PORT`, upravte také port v Caddy. Caddy předává IP přímého klienta do relay a neukládá URL ani hlavičky požadavků do provozních logů. Při přidání další proxy nastavte důvěryhodný zdroj IP podle topologie.

### HUGO Centrum v nemocnici

Do `app/.env` přidejte následující hodnoty a restartujte HUGO Centrum.

```dotenv
RELAY_URL=wss://centrum.hugo-ai.cz/tunel
RELAY_TOKEN=<stejný náhodný token jako na VPS>
```

Tunel potřebuje jen odchozí spojení na port 443. Pokud je HUGO Centrum mimo provoz, relay vrátí HTTP `503` s textem „HUGO Centrum není připojené“. Pokud Centrum neodpoví na předaný požadavek do 15 sekund, relay vrátí `504`.

### HUGO Centrum přímo na VPS

Pokud HUGO Centrum běží na stejném VPS, vypněte relay, vynechte `RELAY_URL` a `RELAY_TOKEN` a v Caddy nastavte upstream na rodičovskou bránu `127.0.0.1:3001`. Ponechte přepis `X-Forwarded-For` a filtr logů. Veřejné požadavky nesměrujte na interní API na portu 8787.

## Ověření

Pro testovací návštěvu vygenerujte kód. Příklady počítají s proměnnou `KOD` a po připojení s proměnnou `RODIC_TOKEN` s hodnotou `token` z odpovědi. Výstup s tokenem nezveřejňujte.

```sh
curl -i -H 'Content-Type: application/json' \
  -d "{\"kod\":\"$KOD\"}" https://centrum.hugo-ai.cz/api/rodic/pripojit
curl -i -H "Authorization: Bearer $RODIC_TOKEN" \
  https://centrum.hugo-ai.cz/api/rodic/navsteva
wscat -c "wss://centrum.hugo-ai.cz/ws/rodic?token=$RODIC_TOKEN"
```

Po připojení přes WebSocket přijde nejprve zpráva `snapshot`. Relay samotný otestujete příkazem `npm test` v `app/relay/`.
