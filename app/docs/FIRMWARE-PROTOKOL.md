# HUGO Centrum ↔ medvídek: protokol pro firmware

Tohle je zadání pro úpravu firmwaru (`firmware-arduino/hugo_arduino`), aby medvídek posílal události do HUGO Centra
a stahoval si živou konfiguraci. Aplikace strana je hotová podle tohoto dokumentu.
Přesné tvary dat: `app/src/shared/udalosti.ts`. Spustitelná specifikace chování: `app/src/shared/tagy.ts` (značky)
a `app/src/shared/fronta.ts` (fronta + opakování), obě s testy (`npm test`).

## 1. Nové řádky do config.h (jen přidat, nic nepřepisovat)

```c
// ======= Spojení s HUGO Centrem =======
#define APP_URL        "http://192.168.1.50:3001"   // IP počítače s HUGO Centrem + port brány; "" = vypnuto
#define DEVICE_ID      "hugo-01"                    // id medvídka v HUGO Centru
#define DEVICE_TOKEN   "…"                          // stejná hodnota jako DEVICE_TOKEN v app/.env
```

Ve sketchi mají výchozí hodnoty přes `#ifndef` (APP_URL `""`, DEVICE_ID `"hugo-01"`, DEVICE_TOKEN `""`).
**APP_URL prázdné = nic z tohoto dokumentu neběží a medvídek se chová přesně jako dnes.**
DEVICE_TOKEN ani hesla nikdy nevypisovat do Serialu.

## 2. Brána HUGO Centra

Port 3001 (nastavitelné v aplikaci), poslouchá na celé síti, jen 3 cesty, každá s hlavičkou `X-Hugo-Token: <DEVICE_TOKEN>`.

| Metoda | Cesta | Odpověď |
|---|---|---|
| POST | `/api/zarizeni/{DEVICE_ID}/udalosti` | `200 {"ok":true,"prijato":n}` |
| GET | `/api/zarizeni/{DEVICE_ID}/nastaveni-zive` | živá konfigurace (bod 5) |
| GET | `/api/zarizeni/{DEVICE_ID}/config` | celá konfigurace (pro budoucnost) |

401 = špatný token, 503 = v aplikaci chybí DEVICE_TOKEN, 404 = neznámé id.

## 3. Události (POST)

Tělo je vždy dávka:

```json
{ "odeslano_uptime_ms": 123456, "udalosti": [ { … }, { … } ] }
```

Každá událost má společná pole:

| pole | význam |
|---|---|
| `seq` | pořadí od zapnutí (0, 1, 2 …) |
| `boot` | náhodné číslo vylosované při startu (`esp_random()`); (boot, seq) je jedinečné, server podle toho zahodí duplicity po opakování |
| `uptime_ms` | `millis()` při vzniku události |
| `ts` | unix čas v ms z NTP, nebo `0` když ještě není (server pak čas dopočítá z `odeslano_uptime_ms`) |

Typy:

```jsonc
{"typ":"stav","stav":"idle|listen|think|speak|error","rssi":-61,"free_ram":81234,"fw":"0.5.0-arduino","hlasitost":75,"uptime_s":3600}  // každých 10 s
{"typ":"rozhovor_start"}
{"typ":"rozhovor_konec","delka_s":184,"repliky":22,"duvod":"ticho|tlacitko|nove_dite|chyba|jine"}
{"typ":"replika","kdo":"dite","text":"Bojím se jehly.","stt_ms":420}
{"typ":"replika","kdo":"hugo","text":"Jo, jehly jsou nepříjemný…","stt_ms":420,"claude_ms":910,"tts_first_ms":380}
{"typ":"replika","kdo":"system","text":"Dítě mlčí – Hugo pokračuje sám (2/5)"}
{"typ":"pamet","fakt":"má psa Bertíka"}
{"typ":"chyba","faze":"wifi|stt|llm|tts|audio|jine","zprava":"Claude HTTP 529"}   // nikdy klíče ani těla odpovědí s tajemstvími
{"typ":"upozorneni","uroven":"info|dulezite|nalehave","popis":"chce za maminkou","citace":"<přesná poslední věta dítěte>"}
```

Mapování stavu: ST_LISTEN → listen, ST_THINK/ST_NOTHEARD → think, ST_SPEAK → speak, ST_ERROR → error, ostatní → idle.
Text repliky max ~700 bajtů, ořezávat na hranici znaku UTF-8.

## 4. Fronta a odesílání (aby zvuk nikdy nečekal na síť)

- Samostatná FreeRTOS úloha (např. jádro 0, nízká priorita, zásobník 8 kB). Ostatní kód jen přidá událost do fronty a hned pokračuje.
- Fronta: kruhový buffer v PSRAM, **200 událostí** (např. 200 × 1 kB). Plná → zahoď nejstarší.
- Heartbeat `stav` nepřidávat, když ve frontě čeká víc než 20 událostí.
- Posílat dávky po max 10, nejstarší první. Z fronty odebrat **až po HTTP 200**.
- Neúspěch: když ve frontě čeká `upozorneni` → další pokus za **2 s**, dokola, dokud server nepotvrdí.
  Jinak odklad 2 → 4 → 8 … max 60 s, po úspěchu zpět na 2 s.
- Nová `upozorneni` událost odesílací úlohu hned probudí (`xTaskNotifyGive`).
- Po připojení Wi-Fi spustit NTP: `configTzTime("CET-1CEST,M3.5.0,M10.5.0/3", "pool.ntp.org")`.
- `http://` → `WiFiClient`, `https://` → `WiFiClientSecure` + `setInsecure()`. Timeout ~5 s.

Přesné chování je v `fronta.ts` a ověřené v `fronta.test.ts`.

## 5. Živá konfigurace (GET po startu a pak každých 60 s)

```json
{ "CHILD_NAME":"Ema", "CHILD_AGE":"6", "PROCEDURE":"odber", "DEFAULT_VOLUME":75, "LED_BRIGHTNESS":70,
  "LLM_MODEL":"claude-haiku-5-5", "VOICE_SPEED":0.95, "nove_dite_seq":3 }
```

- Použít bez nahrávání firmwaru: jméno/věk/vyšetření → **znovu sestavit systémový prompt**; model a rychlost hlasu za běhu;
  hlasitost a jas **jen když se hodnota v aplikaci změnila** (ať 60s stahování nepřebíjí tlačítko K3).
- Změny aplikovat v hlavní smyčce (ne v síťové úloze) – String a prompt nejsou vláknově bezpečné.
- `nove_dite_seq`: při prvním načtení po startu si číslo **jen zapamatovat**. Když se později změní →
  ukončit běžící rozhovor (`rozhovor_konec` s důvodem `nove_dite`) a smazat historii i paměť (jako K2, ale bez pozdravu).
- Ostatní pole (klíče, Wi-Fi, BARGE_*, SONIOX_* …) zůstávají jen v config.h.

## 6. Upozornění pro personál (jádro)

V `prompts.h` přidat (stejně jako `{{pamatuj}}`):

```
UPOZORNĚNÍ PRO PERSONÁL
- Když dítě řekne něco, o čem musí vědět sestřička, přidej na konec odpovědi {{upozorneni: uroven | krátký popis}}. Nečte se nahlas a dítě o něm neví. Nikdy ho nezmiňuj a nic kvůli němu neměň na svém klidném tónu.
- uroven je jedno z:
  info = chce mámu nebo tátu, potřebuje na záchod, nudí se, má hlad, ptá se po sestřičce
  dulezite = velký strach nebo pláč, bolest, je mu zle nebo se mu točí hlava, odmítá vyšetření
  nalehave = někdo mu ubližuje, nevhodně se ho dotýká nebo jakékoli týrání, nemůže dýchat, mluví o tom, že si chce ublížit nebo umřít, v místnosti je cizí člověk, kterého se bojí
- Když si nejsi jistý, zda dulezite, nebo nalehave, dej nalehave.
```

a v sekci BEZPEČNOST pro naléhavé situace: *zůstaň úplně klidný a mluv krátce; řekni jen, že to není jeho vina,
že je moc dobře, že ti to řeklo, že sestřička už jde, a že jsi s ním. Neptej se na podrobnosti, nic nevyšetřuj,
nedávej pokyny jako utíkat nebo volat čísla.* Ukázky:

```
Dítě: "Chci za maminkou." → "Maminka bude brzo tady. Než přijde, nafoukneme spolu balón?{{upozorneni: info | chce za maminkou}}"
Dítě: "Strejda mi doma ubližuje." → "To není tvoje vina a je moc dobře, že mi to říkáš. Sestřička už jde a já jsem tady s tebou.{{upozorneni: nalehave | říká, že mu doma někdo ubližuje}}"
```

Parser v `extractFacts`: klíč `upozorneni` (nebo `upozornění`), hodnota `uroven | popis`; úroveň začíná `nal` → nalehave,
`inf` → info, cokoli jiného → dulezite. Přesná pravidla a testovací řetězce: `tagy.ts` / `tagy.test.ts`.
Firmware pak pošle událost `upozorneni` s úrovní, popisem a **přesnou poslední větou dítěte** (`citace`).

**Na medvídkovi se kvůli upozornění nemění LED ani zvuk** – dítě se nesmí vylekat. Upozornění je tiché a jde jen personálu.
Server navíc každou větu dítěte pošle přes vlastní klasifikátor (pojistka, kdyby model značku zapomněl); platí vyšší úroveň.

## 7. Arduino IDE pozor

Typ použitý v podpisu funkce (enum, struct) musí být v `types.h`, jinak „X was not declared" (IDE generuje prototypy).
Po úpravě ověřit překlad (Arduino IDE nebo `arduino-cli compile --fqbn esp32:esp32:esp32s3 …`).
