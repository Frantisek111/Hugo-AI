# Protokol medvídka a HUGO Centra

Implementaci na straně Centra popisuje [src/shared/protokol.ts](../src/shared/protokol.ts). Repozitář obsahuje vzor konfigurace v `firmware-ref/config.h.reference`. Úplný zdrojový kód firmwaru a dokument výrobce `firmware-arduino/PROTOCOL.md` jsou mimo tuto aplikaci. Před nasazením porovnejte konkrétní firmware s tímto rozhraním a ověřte ho na zkušebním medvídkovi.

## Spojení

V provozu naslouchá brána ve výchozím stavu jen na počítači Centra. Povolení `HUGO_BEAR_LAN=1` zpřístupní bránu v síti medvídků, pokud ji nepřepíše `HUGO_LOCAL_ONLY=1`. Stanice personálu a rodiče mají jiné přístupové cesty. Port brány nikdy nezveřejňujte do internetu.

Protokol medvídka používá nešifrovaný WebSocket a pro aktualizace HTTP. Náhodný token slouží k přihlášení medvídka. Nešifruje přenos. Před zapojením zařízení musí nemocniční správce vyhodnotit tento způsob přenosu a oddělení sítě, povolit pouze nezbytná spojení a prověřit konkrétní verzi zařízení. Pokud nemocnice vyžaduje šifrované spojení až k medvídkovi, vyžaduje to součinnost s autorem firmwaru.

1. Při povoleném síťovém provozu vyhledává medvídek Centrum přes UDP 47800 a Centru lze přiřadit pevnou adresu. Brána také ohlašuje službu `_hugo._tcp` přes mDNS.
2. Medvídek otevře `ws://<adresa>:3001/ws/zarizeni` a vyšle `hello`. Odpověď `sparovani_ceka` znamená, že je nutné schválení správcem. Po `sparovano` si zařízení uloží token a ID pro další připojení. Známý medvídek dostane `vitej`. Po `odmitnuto` spojení končí.
3. Centrum odešle `config`. Medvídek oznamuje stav, průběh a upozornění v textových zprávách JSON. Čas `ts` je v sekundách od začátku unixové epochy. Ke každému příkazu s číselným `id` očekává Centrum odpověď `ack` se stejným číslem na stejném spojení.
4. Upozornění má vlastní `id`. Centrum po přijetí vrátí `upozorneni_ack`. Při opakování musí zařízení zachovat původní ID. Nové upozornění vyžaduje nové ID.

## Hlášení o chybě

U zprávy `chyba` rozhoduje pole `faze`. Centrum rozlišuje potíže s rozpoznáváním řeči, přípravou odpovědi, převodem textu na řeč, sítí Wi-Fi a zvukem. Jinou fázi označí jako obecnou chybu. Čas a český popis najdete u medvídka v části **Diagnostika**. Tlačítko **Obnovit diagnostiku** načte až deset posledních chyb.

Do technické zprávy neposílejte úryvky rozhovorů, osobní údaje ani přístupové údaje. Centrum nepřebírá volný text chyb do nových přepisů ani do živého stavu. U potvrzení příkazu `ack` a hlášení aktualizace `ota` přebírá výsledek a sestavuje vlastní popis. Přivolání pomoci i sdělení dítěte mají samostatný postup.

Starší přepisy se při čtení zobrazí s novými popisy. Původní soubory a zálohy mohou dál obsahovat starší texty. Zajistěte jejich ochranu podle pravidel pracoviště.

## Párování a vrácení

Správce porovná adresu MAC na medvídkovi s žádostí v **Nastavení → Párování medvídků**. Zdroj platných vazeb je kniha párování, včetně momentálně odpojených zařízení. Ruční zápis adresy do YAML žádný token nevytvoří.

| Interní operace | Co se ověřuje |
| --- | --- |
| `POST /api/parovani` | Centrum ověří MAC, čas připojení `ceka_od`, předchozí `puvodni_mac` a cílové oddělení. U existujícího záznamu ověří také `id` a `puvodni`. Nový záznam nebo záznam bez vazby má prázdnou původní MAC. |
| `DELETE /api/parovani/:mac` | Tělo `{"od":"…"}` musí odpovídat okamžiku připojení. Odmítnutá adresa se deset minut nenabízí. |
| `POST /api/zarizeni/:id/odparovat` | Centrum ověří adresu `mac` v knize párování a údaje `puvodni` v aktuálním záznamu. Ještě před odesláním příkazu v knize trvale zruší přístup. Smazání paměti tím není potvrzené. |

V provozu pošlete u existujícího záznamu při párování i odpárování přesně tři původní hodnoty z okamžiku výběru. Například `"puvodni":{"nazev":"Medvídek Bruno","umisteni":"pokoj 12","oddeleni":"Odběry"}`. Údaje dítěte sem nepatří. Při párování patří požadovaný nový název, umístění a oddělení přímo do těla požadavku vedle `puvodni`. Pokud zakládáte nový záznam, vynechte `id` i `puvodni`.

Dokud Centrum čeká na potvrzení odpárování, v přehledu zůstává stav `nepotvrzeno: "odparovat"`. ID ani adresu MAC zatím nelze znovu přiřadit. Ze stávajícího spojení Centrum přijme jen potvrzení tohoto příkazu. Původní token zůstane neplatný i po výpadku spojení nebo restartu Centra.

Při výměně za jinou MAC Centrum po ověření aktuálních údajů nejdřív zruší původní přístup, potom uloží název, umístění a oddělení a nakonec povolí nového medvídka. Když se původní přístup nepodaří zrušit, zůstane původní vazba i umístění beze změny. Při pozdějším selhání zůstane záznam bez párování a může už mít nové umístění. Po opravě úložiště obnovte seznam, porovnejte štítek s čekající žádostí a před dalším schválením ověřte záznam včetně pokoje a oddělení. Samotná adresa v YAML přístup neobnoví.

Při úspěchu vrátí Centrum stav 200 a po spárování záznam zařízení, po odmítnutí nebo odpárování `{"ok":true}`. Jestliže se před zápisem změnil třeba pokoj, Centrum vrátí 409. Obnovte seznam a ověřte znovu medvídka i jeho umístění. Pokud odpověď nedorazila, zkontrolujte nejdřív aktuální vazbu v Centru. Požadavek automaticky neopakujte.

Již vydaného medvídka nejdřív vraťte. U zápůjčky ho vraťte na stránce **Rodiče**. Pokud Centrum čeká na potvrzení smazání paměti, nepředávejte ho dalšímu dítěti. Při ztrátě tokenu lze obnovit vazbu na stejné ID se stejnou adresou MAC. Po opětovném připojení Centrum zopakuje čekající vrácení. Náhrada jiným přístrojem toto potvrzení nenahradí.

## Ověření bez hardwaru

Na oddělené vývojové instalaci se smyšlenými daty spusťte z `app` příkaz `npm run sim -- --pocet 1`. Simulátor používá ve výchozím nastavení `ws://127.0.0.1:3001/ws/zarizeni`. Pro jinou zkušební bránu zadejte přes `--url` její soukromou IP adresu, port a cestu `/ws/zarizeni`. Simulátor nevyhledává Centrum přes UDP. Příjem zpráv o vyhledávání ověřte fyzickým medvídkem. Další možnosti uvádí [příručka simulátoru](SIMULATOR.md).

Zkontrolujte port zkušební brány a zvolte **Spárovat**. Při vydání zkontrolujte dítě, vyšetření a volbu **Začít hned**. Vyzkoušejte odpojení během vrácení a opětovné připojení. Po potvrzení smí být medvídek znovu volný.

[Popis rodičovského API a ukázky](RODIC-API.md) vysvětluje pozvánky, přípravu, živé události a samostatné zápůjčky. Další podrobnosti uvádějí [nastavení tunelu](../relay/README.md) a [příprava konfigurace medvídka](FIRMWARE.md).

## Bezdrátová údržba

Ve výchozím stavu je přenos vypnutý. Při `HUGO_OTA=1` lze po [kontrole správce](FIRMWARE.md#bezdrátová-aktualizace-v-servisní-síti) odeslat příkaz `ota` pouze připojenému, volnému a spárovanému medvídkovi. Zpráva `stav` musí být mladší než 25 sekund a spojení musí mít známou verzi firmwaru. Ostatní zprávy tuto dobu neprodlužují.

Medvídek převezme původní pole `url` a `md5`. Jediné stažení z `GET /ota/:soubor` musí začít do dvou minut. Vyžaduje hlavičku `X-Hugo-Token` téhož medvídka a stále platné spojení. Centrum při předání znovu kontroluje vybranou verzi pomocí SHA-256. URL ani oprávnění k souboru se nepřenáší na nové spojení. Aktualizaci nelze zařadit do fronty pro pozdější připojení. Potvrzení `ack` hlásí přijetí příkazu. Výsledek `ota` od zařízení nenahrazuje kontrolu skutečné verze po restartu.
