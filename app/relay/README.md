# Spojení rodičů s HUGO Centrem

Telefon se připojuje přes HTTPS a WSS k veřejné adrese Centra. Caddy předává požadavky místní službě relay na VPS. HUGO Centrum v nemocnici udržuje jeden odchozí tunel WebSocket na portu 443. Přihlášení rodiče, omezení pokusů a oprávnění k návštěvě nebo zápůjčce ověřuje Centrum.

## Co smí projít tunelem

Obě strany čtou stejný soubor `app/relay/cesty.json`. Každý řádek tabulky uvádí povolenou metodu a konec adresy za `/api/rodic/`.

| Služba | Metoda | Cesty |
| --- | --- | --- |
| Návštěva | POST | `pripojit`, `priprava` |
| Návštěva | GET | `navsteva` |
| Hugo domů | POST | `aktivovat`, `prihlasit`, `medvidek/najit`, `upozorneni/precteno` |
| Hugo domů | GET | `ja`, `medvidek`, `medvidek/nastaveni`, `upozorneni` |
| Hugo domů | PUT | `medvidek/nastaveni` |

Předběžný požadavek CORS (`OPTIONS`) vyřídí relay místně. Povolí metody dané cesty a hlavičky `Authorization` a `Content-Type`. Přihlášení používá token rodiče v hlavičce `Authorization`. Relay nepředává cookies personálu. Zápis přijímá objekt JSON v UTF-8 do 16 KiB. Příkaz „Najít medvídka“ může přijít bez těla.

Na `/ws/rodic` obdrží rodič návštěvy nejprve snímek `snapshot`. Rodič s medvídkem doma dostane stav `stav` a následně změny a oznámení. Každé spojení má vlastní identifikátor. Centrum po odebrání přístupu ukončí příslušné spojení kódem `4001`. Při chybě obsluhy přijde `1011`, při odpojení nebo výměně tunelu `1012`.

## Nasazení na VPS

Vzor používá ukázkovou adresu `rodice.nemocnice.example`. V [konfiguraci Caddy](Caddyfile) i v Centru ji nahraďte skutečným jménem schváleným a spravovaným pracovištěm. Před předáním kódu rodině zkontrolujte adresu v Centru i v aplikaci Nebojím se.

1. Nasměrujte schválené jméno v DNS na VPS s Caddy a Node.js 22 nebo novějším. Pro Caddy zpřístupněte porty 80 a 443. Službu relay ponechte na `127.0.0.1:3010`. Změnu `RELAY_PORT` promítněte i do `Caddyfile`.
2. Přeneste celou složku `app/relay/` včetně `cesty.json`, `package.json` a `package-lock.json`. Vynechte místní `node_modules/`. Ve složce spusťte `npm ci --omit=dev` a `npm test`. Na obou stranách nasazujte stejnou verzi seznamu cest.
3. Vygenerujte pro tuto dvojici služeb náhodný klíč, například příkazem `openssl rand -hex 32`. Uložte ho do prostředí služby jako `RELAY_TOKEN` a stejnou hodnotu nastavte v Centru. Spouštějte `npm start` pod samostatným účtem s automatickým restartem služby. Nové ověřené spojení na `/tunel` nahradí předchozí Centrum.
4. Před načtením přiloženého souboru ověřte konfiguraci pomocí `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`. Caddy má přepsat `X-Forwarded-For` jedinou IP adresou přímého klienta. Při další proxy ověřte zdroj adres podle skutečného zapojení, aby se rodičům neslučovaly limity pokusů.
5. Ponechte zapnutý filtr záznamů v Caddy. Služba relay přenáší citlivé údaje v paměti. Adresa WebSocketu obsahuje token rodiče. Na všech proxy, v dohledu i při hlášení chyb vynechte adresy s parametry, hlavičky a těla požadavků i odpovědí. Klíče nepatří do repozitáře ani do historie příkazů.

### HUGO Centrum v nemocnici

V `app/.env` nastavte veřejnou adresu pro pozvánky, adresu tunelu a klíč služby. Příklad používá zástupnou hodnotu klíče.

```dotenv
RODIC_URL=https://rodice.nemocnice.example
RELAY_URL=wss://rodice.nemocnice.example/tunel
RELAY_TOKEN=<stejný náhodný klíč jako na VPS>
```

Restartujte Centrum. Na místním serveru musí zůstat dostupný také soubor `app/relay/cesty.json`. Při výměně klíče aktualizujte obě služby. Během výměny se rodičovská spojení přeruší.

### Centrum bez tunelu

Pokud pracoviště nepovolilo přístup rodičů, nechte všechny tři hodnoty prázdné. Při spuštění přes `npm start` je rodičovské rozhraní na bráně medvídků vypnuté. Přímé spojení s bránou se používá jen v izolovaných vývojových zkouškách. Nezpřístupňujte ji ani interní API Centra internetu. Přiložený `Caddyfile` směruje pouze na službu relay.

Před spuštěním ve složce `app` ověřte nastavení příkazem [`npm run kontrola`](../docs/KONTROLA.md). Příkaz neověřuje spojení s tunelem. Vyzkoušejte ho zvlášť podle následujícího postupu.

## Ověření před provozem

- V `app/relay/` spusťte `npm test`. V `app/` spusťte `npm test -- src/server/rodic/relay-klient.test.ts`. Testy používají dočasné porty na `127.0.0.1` a zkušební údaje.
- Zkontrolujte platnost certifikátu, připojení tunelu a chování při výpadku. Neznámá cesta vrací `404`, nepovolená metoda `405`, chybné tělo `400` a příliš velké tělo `413`. Bez tunelu nebo při přetížení vrací relay `503`. Po 15 sekundách bez odpovědi Centra vrací `504`. Před opakováním změny po vypršení času nejprve zkontrolujte aktuální stav.
- Na zkušebním telefonu ověřte návštěvu, aktivaci zápůjčky, změnu jasu, vyhledání medvídka a zprávy ve schránce. S druhým účtem zkontrolujte oddělení obou rodin. Odeberte přístup a ověřte, že původní telefon nedostává další zprávy.
- Vyzkoušejte přechod mezi Wi-Fi a mobilní sítí, uspání telefonu a návrat do aplikace. Ověřte oznámení na cílovém zařízení i doručení změny skutečnému medvídkovi. Samotné spojení WebSocket nezaručuje upozornění při uspání aplikace.
