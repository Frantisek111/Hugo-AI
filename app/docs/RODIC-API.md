# API pro rodičovskou aplikaci

Rodičovské rozhraní běží na bráně medvídků, obvykle `http://127.0.0.1:3001`. Veřejný provoz veďte přes HTTPS relay nebo reverzní proxy k bráně. Interní API na portu 8787 rodičům nevystavujte. Server povoluje rodičovské cesty přes CORS a odpovědi označuje `Cache-Control: no-store`.

## Připojení k návštěvě

Sestra nejprve v lokálním API založí návštěvu a pozvánku. Kód má šest znaků, platí nejvýše sedm dní a při vydání nového kódu se předchozí kód i přístupy zneplatní.

```sh
curl -sS -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"osobni_cislo":"1234","heslo":"TAJNE_HESLO"}' \
  http://127.0.0.1:8787/api/ucet/prihlasit

curl -sS -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"jmeno":"Ema","vek":"6","vysetreni":"odber","oddeleni":"Dětské oddělení"}' \
  http://127.0.0.1:8787/api/navstevy

curl -sS -b cookies.txt -H 'Content-Type: application/json' -X POST -d '{}' \
  http://127.0.0.1:8787/api/navstevy/ID_NAVSTEVY/rodic
```

Endpoint pozvánky vrací `kod`, `vyprsi` a `qr`. QR obsahuje pouze objekt `{ "url": "…", "kod": "…" }`. Rodič pošle kód na bránu. Odpověď vrací jednorázově zobrazený bearer token a základní údaje návštěvy.

```sh
curl -sS -H 'Content-Type: application/json' \
  -d '{"kod":"ABC-234"}' \
  http://127.0.0.1:3001/api/rodic/pripojit
```

Kód přijímá malá písmena i pomlčku. Pět pokusů z jedné IP za minutu je limitováno. Po dvaceti chybných pokusech se IP na patnáct minut uzamkne. Klient musí token bezpečně uchovat a posílat jej pouze přes HTTPS.

## Snapshot, příprava a živé události

```sh
curl -sS -H "Authorization: Bearer $RODIC_TOKEN" \
  http://127.0.0.1:3001/api/rodic/navsteva

curl -sS -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $RODIC_TOKEN" \
  -d '{"plan":"Tatínek drží za ruku.","pripraveno":["priprava","gumicka"]}' \
  http://127.0.0.1:3001/api/rodic/priprava

wscat -c "ws://127.0.0.1:3001/ws/rodic?token=$RODIC_TOKEN"
```

`GET /api/rodic/navsteva` vrací stav jediné návštěvy, dítě, typ vyšetření, jeho kroky, strach před a po, statečný plán, přípravu a posledních nejvýše 50 událostí. `POST /api/rodic/priprava` přijímá volitelné `plan` (nejvýše 200 znaků) a `pripraveno`, pole kroků z aktuálního typu vyšetření. Server nepřijme neznámé kroky.

WebSocket po připojení pošle zprávu `{ "typ": "snapshot", ... }`, potom pouze povolené události `krok`, `strach`, `pruvodce`, `plan`, `max`, `prosba` a `hotovo`. Zprávy `ping` přicházejí každých 20 sekund. Rodič klientovi nic neposílá. Při zavření návštěvy, zneplatnění přístupu nebo vypršení tokenu server spojení zavře.

Server rodiči nikdy neposkytuje přepis rozhovoru, souhrn, běžná upozornění ani identifikační údaje zdravotníků. Token je náhodný, svázaný s jednou návštěvou a na disku je uložen jen jeho hash. Návštěvu může sestra zavřít nebo pozvánku zneplatnit. Uzavřením se zruší kód, tokeny i rodičovské události.

Lokální ukázku bez skutečného medvídka spustíte příkazem `npm run demo-rodic`. Používá jedno zařízení „Demo medvídek“, které vytvoří jen při prvním spuštění. Po dokončení nebo přerušení uzavře návštěvu a vrátí zařízení. Viz [[PROTOKOL.md#9-rodič]].
