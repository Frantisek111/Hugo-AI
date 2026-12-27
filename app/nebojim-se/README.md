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

1. V záložce **Návštěva** načtěte QR kód od sestřičky. Bez kamery zadejte šest znaků a celou adresu z pozvánky, potom zvolte **Zkontrolovat údaje**. Pomlčku v kódu můžete ponechat. Porovnejte adresu i kód s údaji od personálu. Pokud souhlasí, klepněte na **Připojit**.
2. Průběh můžete sledovat bez sdílení. Chcete-li poslat přípravu, zvolte **Sdílet přípravu**. Před potvrzením zkontrolujte jméno, vyšetření, dokončené kroky a uložený plán. Souhlas platí i pro další dokončené kroky tohoto vyšetření a uložené změny plánu pro tuto návštěvu. Rozpracované volby v telefonu zůstanou.
3. Při výpadku aplikace označí poslední známé údaje a neodeslané změny ponechá ve frontě. Po obnovení spojení přenos zopakuje. Můžete také zvolit **Zkusit znovu** nebo **Zkusit odeslat znovu**.
4. **Zastavit sdílení** zruší čekající změny. Už přijaté údaje v nemocnici zůstanou. Po dokončení vyšetření se sdílení zastaví, výsledek si můžete přečíst až do uzavření návštěvy. V **Nastavení** lze návštěvu odpojit. Další návštěva vyžaduje nový souhlas.

Když při kontrole kódu přepnete do jiné aplikace nebo zamknete telefon, celou pozvánku zadejte znovu. Platí to i pro aktivační kód k domácímu účtu. Již připojená návštěva v telefonu zůstává.

## Můj Hugo a Zprávy

Pokud nemocnice nabízí zápůjčku domů, vyžádejte si samostatný aktivační kód. V záložce **Můj Hugo** načtěte aktivační QR kód nebo zadejte kód a adresu ručně. Porovnejte obojí s údaji od personálu. Teprve poté zvolte **Pokračovat k PINu** a dvakrát zadejte šestimístný PIN. Pro další odemčení potřebujete PIN i spojení s centrem. Při ztrátě přístupu vyžádejte nový kód a zvolte **Aktivovat znovu**.

- Po zapůjčení uvidíte termín vrácení a stav medvídka. Připojeného Huga můžete vyhledat tlačítkem **Najít medvídka**. Změny hlasitosti, jasu srdíčka, hlasu a jazyka potvrďte společně tlačítkem **Uložit nastavení**.
- Když se telefon nemůže spojit s centrem, ukáže čas poslední aktualizace. Hledání a ukládání se zpřístupní po obnovení spojení. Pokud se odpojí jen medvídek, můžete nastavení dál uložit v centru.
- Po uplynutí termínu nebo vrácení Huga ovládání zmizí. Vlastní zprávy si dál přečtete po zadání PINu. Pokud máte medvídka po termínu ještě u sebe, domluvte se se sestřičkou na vrácení.
- **Zprávy** se aktualizují jen při odemčeném přístupu k Hugovi doma. Při výpadku zůstávají poslední údaje dostupné v odemčené rodičovské části. Přepnutí do jiné aplikace, **Zamknout** i **K dítěti** ukončí domácí spojení a odstraní zprávy a naléhavou kartu z paměti. Po návratu zadejte znovu PIN. Aplikace načte aktuální údaje z centra.
- Pokud centrum tuto službu neposkytuje, příprava a návštěva dál fungují samostatně.

## Co zůstává v telefonu

Telefon ukládá postup, plán, nálepky, volby aplikace, údaje potřebné k obnovení spojení a případné neodeslané změny. Každý ze dvou přístupů má vlastní token v `SecureStore`. PIN se neukládá. Běžné úložiště neobsahuje jména, čas návštěvy, schránku ani přístupové tokeny. Při přechodu ze starší verze aplikace zachová postup a odstraní staré kopie zpráv a jmen. Původní frontu bez souhlasu neodešle.

Systémová oznámení se týkají jen návštěvy v nemocnici. Neobsahují jména ani texty zpráv. Doručení závisí na uděleném oprávnění a na tom, zda Android nechá spojení běžet na pozadí. Po návratu aplikace stav návštěvy obnoví.

### Když se lekce neotevře

- **Postup se nenačetl.** Zvolte **Zkusit znovu**. Aplikace se znovu pokusí načíst uložené lekce a nálepky. Nic tím nesmažete.
- **Postup se neuložil.** Než aplikaci zavřete, klepněte na **Zkusit znovu**. Neuložené změny by se po zavření mohly ztratit.
- **Tuhle stránku se nepodařilo otevřít.** Volbou **Zpátky k Hugovi** znovu otevřete aplikaci. Uložený postup zůstane v telefonu. K domácím zprávám budete znovu potřebovat PIN.

### Smazání všech údajů z telefonu

V části **Návštěva → Nastavení** zvolte **Smazat vše** jen tehdy, když chcete odstranit postup, plán, nálepky, neodeslané změny, místní zprávy, oznámení i oba přístupy. Stejná možnost se nabízí při chybě načítání. Po potvrzení nelze smazání vrátit. Data v nemocnici zůstanou. K novému připojení si vyžádejte nové kódy.

Při hlášení **Smazání se nepodařilo potvrdit** mohou některé údaje v telefonu zůstat. Zvolte **Zkusit smazat znovu**. Do potvrzení smazání telefon nepředávejte další rodině. Při opakované chybě se obraťte na pracoviště.

### Snímky obrazovky a přepínání aplikací

V novém vydání pro Android aplikace od spuštění žádá systém o ochranu celého okna pomocí [`FLAG_SECURE`](https://developer.android.com/security/fraud-prevention/activities). Dítě i rodič používají stejné okno. Android má skrýt obsah v přehledu posledních aplikací, zabránit pořízení snímku a omezit zobrazení na nezabezpečené obrazovce, například při přenosu na televizi. I při sdílení obyčejné lekce proto může druhá strana vidět jen prázdnou plochu. Aplikace nesleduje, kdo se pokouší pořídit snímek.

Ochranu není třeba zapínat v telefonu. Výsledek se může lišit podle výrobce, verze Androidu a způsobu záznamu, zvlášť u Androidu 11 a staršího. Nezabrání vyfocení telefonu jiným přístrojem a nevztahuje se na systémovou klávesnici ani oznámení. V nastavení Androidu zkontrolujte zámek obrazovky a viditelnost oznámení na zamčeném telefonu. Dál používejte PIN pro **Můj Hugo**.

## Vývoj na Windows

Potřebujete Node.js 22+, JDK 17 nebo 21 a Android SDK s platformou API 36 a build-tools. Nastavte `JAVA_HOME` a `ANDROID_HOME` (obvykle `%LOCALAPPDATA%\Android\Sdk`). Přidejte `platform-tools` do `PATH` pro `adb`.

```powershell
cd app\nebojim-se
npm ci
npm run android
```

### Zkušební návštěva bez údajů rodiny

Použijte samostatný vývojový profil bez skutečných jmen, plánů a pozvánek. Kód `DEMO42` je veřejný zkušební kód. Server používá nešifrované HTTP a podporuje pouze návštěvu. Na nemocniční ani veřejné síti jej nespouštějte. Vydané sestavení vyžaduje HTTPS.

**Bez serveru** můžete v záložce **Návštěva** zvolit **Spustit ukázku**. Tím si ve vývojovém sestavení přehrajete [stejný scénář](mock-server/scenar.json) bez přenosu dat.

**Přes USB** připojte vývojový telefon s povoleným laděním nebo použijte emulátor. V druhém terminálu v adresáři `app/nebojim-se` nastavte [přesměrování portu přes adb](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server) a spusťte server.

```powershell
adb reverse tcp:8790 tcp:8790
npm run mock
```

1. Na počítači otevřete [místní pozvánku](http://127.0.0.1:8790/qr). Server naslouchá jen na `127.0.0.1`. Obrázek QR vytváří místně.
2. V aplikaci zvolte **Návštěva → Naskenovat QR kód**. Bez kamery zadejte `DEMO42` a `http://127.0.0.1:8790` a zvolte **Zkontrolovat údaje**. Zkontrolujte adresu a klepněte na **Připojit**.
3. Uvidíte ukázkovou návštěvu Emy. Pro ověření přenosu potvrďte **Sdílet přípravu** pouze se smyšleným plánem. Každé připojení má vlastní plán a kroky. Přístup platí 15 minut, poté zadejte kód znovu.
4. Odpojte zkušební návštěvu v aplikaci, ukončete server pomocí `Ctrl+C` a zrušte přesměrování příkazem `adb reverse --remove tcp:8790`. Ukončení serveru odstraní údaje z jeho paměti. Postup dítěte zůstane v telefonu.

**Přes oddělenou zkušební síť** můžete výslovně vybrat soukromou adresu IPv4 počítače. V příkazu `npm run mock -- --lan 192.168.1.23` nahraďte příklad adresou příslušného adaptéru z `ipconfig`. Telefon připojte ke stejné síti. Otevřete přesnou adresu s `/qr`, kterou server vypíše. Zkontrolujte ji i v telefonu. Adresu jiné stanice, název počítače ani `0.0.0.0` server nepřijme. V produkčním prostředí se nespustí.

Volitelná proměnná `PORT` určuje port od 1024 do 65535. Při změně upravte i oba porty v příkazu pro USB. Pro kontrolu stačí místní připojení, testy neotevírají síťové rozhraní pro ostatní počítače.

### Kontroly

```powershell
npm run typy
npm run lint
npm test
node --import tsx --test mock-server/server.test.cjs
npx expo export --platform android --output-dir dist
```

Samostatná kontrola [zkušebního serveru](mock-server/server.test.cjs) ověřuje QR kód, rodičovské API, WebSocket, oddělení plánů i odmítnutí chybných zpráv na náhodném portu na `127.0.0.1`.

`npm test` používá místní náhrady sítě a nativních služeb. Ověřuje obnovu postupu, oba formáty snímků, výpadky, souhlas, pozdní odpovědi, PIN a smazání. Na počítači bez spustitelného kompilátoru Hermes lze pro kontrolu balíčku JavaScriptu přidat k exportu `--no-bytecode`.

### Ověření dvou rodin bez internetu

Potřebujete zdroje z téhož vydání a nainstalované závislosti v `app` i `app/nebojim-se`. V adresáři `app/nebojim-se` spusťte `npm run test:centrum`. Očekávejte dva úspěšné testy. Nemusíte spouštět Centrum, zkušební server ani připravovat `.env`.

1. [Přímá brána](tests/centrum.cjs) volá Fastify a obsluhy WebSocketu bez síťového portu. Ověřuje, že při hromadném označení zpráv zůstane nová naléhavá zpráva nepřečtená. Kontroluje i opožděný zápis po vyšetření, výměnu pozvánky a samostatné odpojení návštěvy a domácího účtu.
2. [Spojení přes relay](tests/relay.cjs) otevře náhodný port na `127.0.0.1` a připojí skutečného klienta Centra. Dvě smyšlené rodiny používají různé návštěvy a účty. Test přeruší tunel, ověří obnovu fronty a schránky, zámek po chybných PINech, konec přístupu při vypršení termínu a následné předání stejného medvídka další rodině. Záměna tokenu návštěvy za domácí musí selhat. Při pokusu označit zprávy dvou různých rodin najednou se nesmí změnit ani jedna schránka.

Pouze v testu se požadavky na `rodice.test` přesměrují na místní HTTP a WebSocket. Klíč tunelu vzniká pro jediný běh, data jsou v dočasné složce. Test nahrazuje služby telefonu a odezvu medvídka. Veřejnou adresu, Caddy a certifikát TLS ověřte samostatně.

### Kontrola na telefonu

Pro ověření ochrany okna použijte nainstalovanou verzi sestavenou bez ladění a pouze smyšlené údaje. V Expo Go běží jiné nativní okno. Ladicí sestavení ponechává snímky dostupné pro vývoj. Ani jedno tímto způsobem neověří ochranu vydané aplikace.

1. Spusťte aplikaci po úplném ukončení. Zkuste pořídit snímek během lekce, při otevřené návštěvě, při zadávání aktivačního kódu a PINu i v odemčených zprávách. Zkuste také otevřené dialogové okno. Systém má snímek odmítnout nebo skrýt obsah aplikace.
2. Z každé takové obrazovky přejděte přímo do přehledu posledních aplikací. V náhledu nesmí být čitelné údaje rodiny. Po návratu ověřte, že se zprávy bez nového zadání PINu neukážou.
3. Na vyhrazeném zařízení se zkušebními údaji vyzkoušejte i záznam obrazovky a přenos na nezabezpečený displej. Zkontrolujte výsledek na přijímači. Pokud je vidět soukromý obsah, poznamenejte si model telefonu, verzi Androidu a postup. Před nasazením výsledek proberte se správcem nemocnice.

Na zkušebním účtu rozepište PIN a přepněte aplikaci do pozadí. Po návratu mají být všechna políčka prázdná. Po odemčení přerušte spojení s centrem. Ověřte čas posledního stavu a nedostupnost hledání a ukládání. Po návratu spojení zkuste nastavení změnit. Po ukončení zápůjčky otevřete **Zprávy** a ověřte potvrzení o vrácení.

Na vyhrazeném zkušebním telefonu uložte lekci a aktivujte oba přístupy. Klepněte na **Smazat vše**. V potvrzovacím okně zvolte **Zpět** a ověřte, že všechna data zůstala. Poté smazání potvrďte a vyzkoušejte i spuštění aplikace po přerušení mazání systémem. Při nedokončeném mazání se má nabídnout jeho opakování. Po úspěšném smazání telefon nesmí obnovit lekci, návštěvu, zprávy ani původní oznámení.

Před vydáním ověřte na fyzickém telefonu přechod ze starší verze, ukončení procesu během lekce, režim letadlo, obnovení po návratu z pozadí, odebrání přístupu a smazání obou přihlášení. Vyzkoušejte TalkBack, velké písmo, omezení pohybu, kameru i její zamítnutí, senzory, český hlas bez sítě, ztlumení, oznámení na zamčené obrazovce a skutečného zapůjčeného medvídka.

### Spojení s HUGO Centrem

Vydané sestavení vyžaduje HTTPS a WSS. Novému připojení vždy přiřaďte adresu od pracoviště. Aplikace ji z předchozí návštěvy nedoplňuje. Při obnově dřívější návštěvy s platným přístupem se použije pouze uložená adresa. Chybí-li, požádejte o novou pozvánku. Místní HTTP je vyhrazené vývoji. Produkční rozhraní popisují [návštěva](../src/shared/rodic.ts) a [Hugo domů](src/net/domovTypy.ts).

| Požadavek | Výsledek |
|---|---|
| `POST /api/rodic/pripojit` | Kód vrátí token návštěvy a základní údaje. |
| `GET /api/rodic/navsteva` | Snímek obsahuje objekt plánu, připravené kroky, stav medvídka a události. Aplikace načte i starší textové hodnoty. |
| `POST /api/rodic/priprava` | Po souhlasu se odešlou identifikátory kroků a text uloženého plánu. Centrum vrací aktuální snímek. Zkušební server přidá ke snímku potvrzení `ok: true`. |
| `POST /api/rodic/aktivovat`, `POST /api/rodic/prihlasit` | Aktivace použije vlastní kód a PIN. Odemčení pošle PIN s přístupem vázaným na původní účet a adresu. |
| `PUT /api/rodic/medvidek/nastaveni`, `POST /api/rodic/medvidek/najit` | Oba příkazy posílají pole `od` z aktuální zápůjčky. Například při změně jasu se odesílá `{ "od": "2026-11-27T10:00:00.000Z", "jas": 35 }`. Centrum odmítne opožděný příkaz i při další zápůjčce stejné rodině. Aplikace načte aktuální stav a příkaz nezopakuje. |
| `WSS /ws/rodic` | Návštěva a domácí účet používají oddělená spojení a tokeny. |

Po výpadku návštěvy se další pokusy opakují po 1, 2, 5 a pak 10 sekundách. Před obnovením přenosu aplikace načte platný snímek. Zrušení přístupu k návštěvě neukončí domácí účet a naopak.

### Hlas Huga

Aktuální [seznam přibalených nahrávek](src/audio/hlas.ts) je prázdný. Aplikace používá český hlas telefonu. Pro čtení bez sítě nainstalujte česká hlasová data v Androidu. Odkaz najdete v **Návštěva → Nastavení**, pokud telefon český hlas nenabízí.

Volitelný `npm run audio` posílá připravené věty placené službě ElevenLabs. Spouštějte ho jen se souhlasem správce a bez osobních údajů. Klíč `ELEVENLABS_API_KEY` a hlas `ELEVENLABS_VOICE_ID` patří jen do místního souboru `.env`. Skript doplní chybějící MP3 a přepíše seznam nahrávek. Přepínač `-- --vse` znovu vygeneruje všechny věty.

Krátké zvuky vytváří `npm run zvuky`, ikony `npm run ikony`. Písmo Geist je součástí aplikace pod [licencí OFL](assets/fonts/OFL.txt).

### Vydání APK správcem nemocnice

Běžný vývoj v Expo nevyžaduje podpisové údaje. Pro kontrolu postupu bez klíče, Android SDK a skutečného APK spusťte v `app/nebojim-se` příkaz `npm run test:apk`. Samotné `npm run apk` skončí nápovědou.

Test použije nainstalované závislosti a místní šablonu Expo. V dočasné složce vygeneruje projekt pro Android bez stahování a ověří začátek metody `onCreate` v `MainActivity.kt`. Doplněk [withSecureWindow.cjs](plugins/withSecureWindow.cjs) má nastavit ochranu při `!BuildConfig.DEBUG` před úvodní obrazovkou i před `super.onCreate(null)`. Při vydání skript kontroluje i skutečný výstup Expo. Chybějící doplněk nebo změněné pořadí zastaví vydání před spuštěním Gradle. Po změně šablony ověřte znovu i chování dialogů na telefonu.

Příprava projektu v Expo má limit **120 sekund**. Používá dočasný profil a šablonu z nainstalovaného balíčku Expo. Nic nedoinstaluje. Pokud se zastaví, zkontrolujte místní závislosti a volné místo. Správci předejte jen krátké hlášení s důvodem a posledním rozpoznaným krokem. Samotný manifest ještě nepotvrzuje ochranu okna. Dokud kontrola neprojde, ve vydání nepokračujte.

Ve Windows skript při hledání zdrojů Androidu pro varianty `debug` a `release` předává knihovně `tinyglobby` složku projektu odděleně od vyhledávacího vzoru. Zpětná lomítka v cestě se tak nedostanou do vzoru. Úprava platí jen v procesu Expo. Nainstalované soubory se nemění. Při aktualizaci Expo znovu ověřte příkazem `npm run test:apk` vyhledání zdrojů i ochranu okna.

#### Příprava na zabezpečeném počítači správce

1. Obnovte ze zabezpečené zálohy původní úložiště `max-nebojim-se.p12` s aliasem `max`. **Pokud chybí, vydání zastavte.** Nový klíč by znemožnil běžnou [aktualizaci původní instalace](https://developer.android.com/studio/publish/app-signing). Při neshodě aplikaci z telefonu neodinstalovávejte.
2. Připravte mimo repozitář úložiště a jednořádkový soubor s heslem. Přístup povolte pouze správci. Původní `keystore/keystore.properties` obsahoval hesla v otevřené podobě. Nevypisujte ho do konzole ani ho nekopírujte do projektu. Liší-li se heslo klíče, nastavte také `HUGO_NEB_KEY_PASS_FILE` na cestu k druhému souboru. Do proměnných prostředí patří pouze **cesty** k heslům.
3. Z nezávislého, ověřeného záznamu nemocnice získejte otisk SHA-256 původního podpisového certifikátu (64 hexadecimálních znaků, případně dvojice oddělené dvojtečkami). Kontrolní součet souboru APK se pro tento účel nehodí.
4. Použijte schválené zdrojové soubory a místní závislosti projektu. Předem zajistěte JDK, Android SDK s Build Tools (výchozí `36.0.0`), NDK a CMake. V místní mezipaměti musí být všechny moduly, knihovny a distribuce Gradle odpovídající šabloně Expo (nyní `gradle-9.4.1-bin.zip`). Gradle Wrapper vyhledá distribuci ještě před zpracováním přepínače `--offline`. Sestavení navíc zakazuje stahování SDK pomocí `-Pandroid.builder.sdkDownload=false`. Pokud některá závislost chybí, zastavte vydání a doplňte ji schváleným postupem mimo sestavení.
5. Zkontrolujte `JAVA_HOME`, `ANDROID_HOME` a volné místo na dočasnou kopii včetně `node_modules`. Výstupní adresář vytvořte předem mimo repozitář.

Příklad nastavení v PowerShellu upravte podle zabezpečeného počítače. Ukázkový text otisku nahraďte ověřenou hodnotou.

```powershell
$env:HUGO_NEB_KEYSTORE = 'D:\Sprava\max-nebojim-se.p12'
$env:HUGO_NEB_STORE_PASS_FILE = 'D:\Sprava\heslo.txt'
$env:HUGO_NEB_ALIAS = 'max'
$env:HUGO_NEB_CERT_SHA256 = '<ověřený otisk certifikátu>'
$env:HUGO_NEB_OUTPUT = 'D:\Vydani'
$env:HUGO_NEB_BUILD_TOOLS = '36.0.0'
```

#### Ověření a vydání

Verze `1.2.0` a [kód vydání](https://developer.android.com/studio/publish/versioning) `3` jsou příklady. Zvolte kód vyšší než u **všech** dosud vydaných verzí. Skript zná pouze `app.json` a archiv `release/HUGO-Nebojim-se-1.1.apk`. Nemocnice vede evidenci dalších vydání.

1. Spusťte `npm run apk -- --overit 1.2.0 3`. Skript zkontroluje konfiguraci, volný název výstupu, podpis archivu a shodu obou certifikátů s otiskem správce. Tato kontrola nic nesestaví ani nepodepíše. Správnost hesla k samotnému soukromému klíči ověří až podpis.
2. Po schválení vydání spusťte `npm run apk -- --vydat 1.2.0 3`. Po stejné kontrole připraví Expo dočasnou kopii projektu s vybranou verzí. Gradle sestaví nepodepsané APK pro ARM. Změna očekávané podpisové části šablony zastaví postup. Po kontrole balíčku, verze, ladění a zarovnání provede [apksigner](https://developer.android.com/tools/apksigner) podpis a ověření. Ověřený soubor se uloží jako `D:\Vydani\HUGO-Nebojim-se-1.2.0-3.apk`. Existující soubor se nepřepíše. Archiv i vývojový projekt zůstanou beze změn.
3. Na vyhrazeném testovacím telefonu s původní instalací a zkušebními údaji ověřte aktualizaci pomocí `adb install -r D:\Vydani\HUGO-Nebojim-se-1.2.0-3.apk`. Zkontrolujte zachování postupu dítěte, přípravu bez sítě, uzamčení rodičovské části a spojení se zkušebním centrem. Teprve po kontrole a souhlasu nemocnice lze APK distribuovat.
