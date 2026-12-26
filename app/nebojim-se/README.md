# HUGO – Nebojím se

Androidová aplikace pro děti ve věku 4–10 let a jejich rodiče. Doma si mohou projít odběr krve, EKG nebo ultrazvuk. Rodič může během návštěvy sledovat průběh vyšetření v HUGO Centru. Pokud nemocnice půjčí rodině medvídka, spravuje ho rodič ve stejné aplikaci.

Projekt vznikl pro výzvu 05 Hack jak Brno „Nebojím se výkonu“ (FN Brno, Dětská nemocnice). **Před skutečným použitím musí sestry FN Brno zkontrolovat [texty vyšetření](src/content/procedures.ts).** Postup kontroly je v [pokynech pro obsah](src/content/README.md).

Tento návod popisuje sestavení z aktuálního zdrojového kódu. Starší APK v adresáři `release` změny neobsahuje.

## Dítě s rodičem

Na společném telefonu zvolte **Dítě s rodičem** a vyberte vyšetření. K přípravě nepotřebujete účet, síť ani medvídka.

- Na cestě klepněte na **Začít** nebo **Pokračovat**. Po zavření aplikace se vrátíte ke stejné kartě. Rozehrané cvičení začne od začátku. Pokud dítěti gesto nebo pohyb telefonu nevyhovuje, **Pokračovat bez hry** otevře otázku.
- Za dokončený krok získá dítě nálepku jen jednou. U každého vyšetření si telefon pamatuje vlastní postup. **Můj statečný plán** je společný. Při úpravě se ukládají rozpracované volby, dokud dítě nový plán nepotvrdí.
- **Pro rodiče** podržte dvě sekundy. Podržení omezuje náhodné přepnutí, kdokoli s odemčeným telefonem je ale může provést. Volba **Jen rodič** otevře rodičovskou část i při dalším spuštění. Před předáním telefonu dítěti zvolte **K dítěti**.

## Příprava a návštěva v nemocnici

V záložce **Příprava** najdete postup vyšetření, tipy pro rodiče, seznam před návštěvou i dosavadní pokrok dítěte.

1. V **Návštěvě** naskenujte pozvánku od sestřičky nebo zadejte šest znaků ručně. Pomlčku můžete ponechat. Zkontrolujte adresu centra a klepněte na **Připojit**. Kamera je volitelná.
2. Průběh můžete sledovat bez sdílení. Chcete-li poslat přípravu, zvolte **Sdílet přípravu**. Před potvrzením zkontrolujte jméno, vyšetření, dokončené kroky a uložený plán. Souhlas platí i pro další dokončené kroky tohoto vyšetření a uložené změny plánu pro tuto návštěvu. Rozpracované volby v telefonu zůstanou.
3. Při výpadku aplikace označí poslední známé údaje a neodeslané změny ponechá ve frontě. Po obnovení spojení přenos zopakuje. Můžete také zvolit **Zkusit znovu** nebo **Zkusit odeslat znovu**.
4. **Zastavit sdílení** zruší čekající změny. Už přijaté údaje v nemocnici zůstanou. Po dokončení vyšetření se sdílení zastaví, výsledek si můžete přečíst až do uzavření návštěvy. V **Nastavení** lze návštěvu odpojit. Další návštěva vyžaduje nový souhlas.

## Můj Hugo a Zprávy

Pokud nemocnice nabízí zápůjčku domů, vyžádejte si samostatný aktivační kód. V **Můj Hugo** naskenujte aktivační QR kód nebo jej zadejte ručně. Ověřte adresu centra a dvakrát zadejte šestimístný PIN. Pro další odemčení potřebujete PIN i spojení s centrem. Při ztrátě přístupu vyžádejte nový kód a zvolte **Aktivovat znovu**.

- Po zapůjčení uvidíte termín vrácení a stav medvídka. Připojeného Huga můžete vyhledat tlačítkem **Najít medvídka**. Změny hlasitosti, jasu srdíčka, hlasu a jazyka potvrďte společně tlačítkem **Uložit nastavení**.
- Když se telefon nemůže spojit s centrem, ukáže čas poslední aktualizace. Hledání a ukládání se zpřístupní po obnovení spojení. Pokud se odpojí jen medvídek, můžete nastavení dál uložit v centru.
- Po uplynutí termínu nebo vrácení Huga ovládání zmizí. Vlastní zprávy si dál přečtete po zadání PINu. Pokud máte medvídka po termínu ještě u sebe, domluvte se se sestřičkou na vrácení.
- **Zprávy** se aktualizují jen při odemčeném přístupu k Hugovi doma. Při výpadku zůstávají poslední údaje dostupné v odemčené rodičovské části. Přepnutí do jiné aplikace, **Zamknout** i **K dítěti** ukončí domácí spojení a odstraní zprávy a naléhavou kartu z paměti. Po návratu zadejte znovu PIN. Aplikace načte aktuální údaje z centra.
- Pokud centrum tuto službu neposkytuje, příprava a návštěva dál fungují samostatně.

## Co zůstává v telefonu

Telefon ukládá postup, plán, nálepky, volby aplikace, údaje potřebné k obnovení spojení a případné neodeslané změny. Každý ze dvou přístupů má vlastní token v `SecureStore`. PIN se neukládá. Běžné úložiště neobsahuje jména, čas návštěvy, schránku ani přístupové tokeny. Při přechodu ze starší verze aplikace zachová postup a odstraní staré kopie zpráv a jmen. Původní frontu bez souhlasu neodešle.

Systémová oznámení se týkají jen návštěvy v nemocnici. Neobsahují jména ani texty zpráv. Doručení závisí na uděleném oprávnění a na tom, zda Android nechá spojení běžet na pozadí. Po návratu aplikace stav návštěvy obnoví.

**Návštěva → Nastavení → Smazat vše** odstraní z telefonu postup, plán, frontu, zprávy, oznámení i oba přístupy. Potvrzené smazání je nevratné. Data v nemocnici zůstanou. K novému připojení si vyžádejte nové kódy. Při chybě úložiště použijte **Zkusit znovu**.

## Vývoj na Windows

Potřebujete Node.js 22+, JDK 17 nebo 21 a Android SDK s platformou API 36 a build-tools. Nastavte `JAVA_HOME` a `ANDROID_HOME` (obvykle `%LOCALAPPDATA%\Android\Sdk`). Přidejte `platform-tools` do `PATH` pro `adb`.

```powershell
cd app\nebojim-se
npm ci
npm run android
```

Pro zkušební návštěvu spusťte v druhém terminálu ve stejném adresáři `npm run mock`. Používejte pouze smyšlená data v důvěryhodné testovací síti. Otevřete `http://localhost:8790/qr` a v záložce **Návštěva** načtěte kód. Ručně zvolte **Změnit adresu centra**, vyplňte `http://<IP počítače>:8790` a kód `DEMO42`. Telefon musí být ve stejné síti a firewall musí propustit TCP 8790. Tento server podporuje pouze návštěvu. Vývojové sestavení umožňuje také **Spustit ukázku** bez serveru.

### Kontroly

```powershell
npm run typy
npm run lint
npm test
npx expo export --platform android --output-dir dist
```

`npm test` používá místní náhrady sítě a nativních služeb. Ověřuje obnovu postupu, oba formáty snímků, výpadky, souhlas, pozdní odpovědi, PIN a smazání. Na počítači bez spustitelného kompilátoru Hermes lze pro kontrolu balíčku JavaScriptu přidat k exportu `--no-bytecode`.

### Ověření dvou rodin bez internetu

Potřebujete zdroje z téhož vydání a nainstalované závislosti v `app` i `app/nebojim-se`. V adresáři `app/nebojim-se` spusťte `npm run test:centrum`. Očekávejte dva úspěšné testy. Nemusíte spouštět Centrum, zkušební server ani připravovat `.env`.

1. [Přímá brána](tests/centrum.cjs) volá Fastify a obsluhy WebSocketu bez síťového portu. Kontroluje i opožděný zápis po vyšetření, výměnu pozvánky a samostatné odpojení návštěvy a domácího účtu.
2. [Spojení přes relay](tests/relay.cjs) otevře náhodný port na `127.0.0.1` a připojí skutečného klienta Centra. Dvě smyšlené rodiny používají různé návštěvy a účty. Test přeruší tunel, ověří obnovu fronty a schránky, zámek po chybných PINech, konec přístupu při vypršení termínu a následné předání stejného medvídka další rodině. Záměna tokenu návštěvy za domácí musí selhat.

Pouze v testu se požadavky na `rodice.test` přesměrují na místní HTTP a WebSocket. Klíč tunelu vzniká pro jediný běh, data jsou v dočasné složce. Test nahrazuje služby telefonu a odezvu medvídka. Veřejnou adresu, Caddy a certifikát TLS ověřte samostatně.

### Kontrola na telefonu

Na zkušebním účtu rozepište PIN a přepněte aplikaci do pozadí. Po návratu mají být všechna políčka prázdná. Po odemčení přerušte spojení s centrem. Ověřte čas posledního stavu a nedostupnost hledání a ukládání. Po návratu spojení zkuste nastavení změnit. Po ukončení zápůjčky otevřete **Zprávy** a ověřte potvrzení o vrácení.

Před vydáním ověřte na fyzickém telefonu přechod ze starší verze, ukončení procesu během lekce, režim letadlo, obnovení po návratu z pozadí, odebrání přístupu a smazání obou přihlášení. Vyzkoušejte TalkBack, velké písmo, omezení pohybu, kameru i její zamítnutí, senzory, český hlas bez sítě, ztlumení, oznámení na zamčené obrazovce a skutečného zapůjčeného medvídka.

### Spojení s HUGO Centrem

Vydané sestavení vyžaduje HTTPS a WSS. Výchozí adresa je `https://centrum.hugo-ai.cz`. Místní HTTP je vyhrazené vývoji. Při skenování zkontrolujte adresu podle pozvánky. Produkční rozhraní popisují [návštěva](../src/shared/rodic.ts) a [Hugo domů](src/net/domovTypy.ts).

| Požadavek | Výsledek |
|---|---|
| `POST /api/rodic/pripojit` | Kód vrátí token návštěvy a základní údaje. |
| `GET /api/rodic/navsteva` | Snímek obsahuje objekt plánu, připravené kroky, stav medvídka a události. Aplikace načte i starší textové hodnoty. |
| `POST /api/rodic/priprava` | Po souhlasu se odešlou identifikátory kroků a text uloženého plánu. Centrum vrací aktuální snímek, testovací server potvrzení `{ "ok": true }`. |
| `POST /api/rodic/aktivovat`, `POST /api/rodic/prihlasit` | Aktivace použije vlastní kód a PIN. Odemčení pošle PIN s přístupem vázaným na původní účet a adresu. |
| `PUT /api/rodic/medvidek/nastaveni`, `POST /api/rodic/medvidek/najit` | Oba příkazy posílají pole `od` z aktuální zápůjčky. Například při změně jasu se odesílá `{ "od": "2026-11-27T10:00:00.000Z", "jas": 35 }`. Centrum odmítne opožděný příkaz i při další zápůjčce stejné rodině. Aplikace načte aktuální stav a příkaz nezopakuje. |
| `WSS /ws/rodic` | Návštěva a domácí účet používají oddělená spojení a tokeny. |

Po výpadku návštěvy se další pokusy opakují po 1, 2, 5 a pak 10 sekundách. Před obnovením přenosu aplikace načte platný snímek. Zrušení přístupu k návštěvě neukončí domácí účet a naopak.

### Hlas Huga

Aktuální [seznam přibalených nahrávek](src/audio/hlas.ts) je prázdný. Aplikace používá český hlas telefonu. Pro čtení bez sítě nainstalujte česká hlasová data v Androidu. Odkaz najdete v **Návštěva → Nastavení**, pokud telefon český hlas nenabízí.

Volitelný `npm run audio` posílá připravené věty placené službě ElevenLabs. Spouštějte ho jen se souhlasem správce a bez osobních údajů. Klíč `ELEVENLABS_API_KEY` a hlas `ELEVENLABS_VOICE_ID` patří jen do místního souboru `.env`. Skript doplní chybějící MP3 a přepíše seznam nahrávek. Přepínač `-- --vse` znovu vygeneruje všechny věty.

Krátké zvuky vytváří `npm run zvuky`, ikony `npm run ikony`. Písmo Geist je součástí aplikace pod [licencí OFL](assets/fonts/OFL.txt).

### Sestavení APK

`npm run apk` připraví Android projekt přes Expo, při prvním spuštění vytvoří podpisový klíč v `keystore\` a spustí `gradlew assembleRelease`. Výsledkem je `release\HUGO-Nebojim-se-1.1.apk`. Pro aktualizaci nainstalované aplikace použijte původní podpisový klíč. Adresář `keystore\` bezpečně zálohujte mimo repozitář. Před distribucí zkontrolujte číslo verze a podpis.

```powershell
adb install -r release\HUGO-Nebojim-se-1.1.apk
```
