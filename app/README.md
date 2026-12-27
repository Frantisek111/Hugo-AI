# HUGO Centrum na oddělení

Na obrazovce **Medvídci** vidíte, kdo už má medvídka, kdo čeká a které zařízení můžete vydat. Návštěvu lze připravit předem, i když ještě není volný žádný medvídek. Pro přivolání pomoci dál používejte zavedený postup nemocnice.

- Před první zkouškou si vyberte [ukázku bez pacientů](docs/DEMO-POROTA.md) nebo [zkoušku s fyzickým medvídkem](docs/TEST-SE-SKUTECNYM-MEDVIDKEM.md).
- Před nasazením projděte [kontrolní seznam pro pilotní provoz](docs/NEMOCNICE.md).
- Při výpadku zastavte nové předávání zařízení a přejděte na dohodnutý náhradní postup. Po návratu spojení nejdřív porovnejte skutečný stav na oddělení s Centrem.

## 1. Spuštění

Správce připraví počítač podle [návodu ke spuštění](docs/SPUSTENI.md). Příkazy níže předpokládají podporovaný Node.js s npm, složku `app`, vlastní nastavení podle [vzoru](.env.example) a oddělené úložiště dat. Před aktualizací proveďte [zálohu a zkušební obnovu](docs/ZALOHY.md).

```sh
npm ci --include=dev
npm run build
npm run kontrola
```

Po úspěšném sestavení a posouzení [výsledků kontroly](docs/KONTROLA.md) spusťte `npm start` nebo ve Windows `start.bat`. Otevřete [Centrum na tomto počítači](http://127.0.0.1:8787/). Při změně portu použijte adresu z výpisu. Okno ponechte otevřené. Příkaz `npm run dev` patří do samostatné vývojové instalace se smyšlenými daty.

Pro jednu složku dat spusťte jen jedno Centrum. Pokud se [rezervace složky nezdaří](docs/KONTROLA.md#když-se-centrum-zastaví-před-spuštěním), zkontrolujte, zda už Centrum neběží nebo zda neprobíhá záloha či obnova.

## 2. Osobní účty a služba

Prvního správce vytvořte u počítače Centra. V **Nastavení → Obecné → Oddělení** zkontrolujte názvy oddělení. V části **Uživatelé** založte osobní účty. Každý pracovník se přihlašuje vlastním osobním číslem a heslem.

| Kdo | Co má k dispozici |
| --- | --- |
| **Sestra** | Medvídci, Návštěvy, Upozornění, Výsledky a Zápůjčky domů pro přidělená oddělení. Při více odděleních ověřte před každým předáním aktuální výběr. |
| **Správce na počítači Centra** | Všechna oddělení, Zařízení a nabídku Správa včetně Nastavení a Záznamu činností. Správa účtů a zařízení zůstává na tomto počítači. |

Při odchodu zvolte **Zamknout obrazovku**. Při střídání služby použijte **Přepnout uživatele** nebo se odhlaste. Po 15 minutách nečinnosti se relace zamkne. K odemčení slouží heslo nebo vlastní PIN. Po pěti chybných pokusech o PIN potřebujete heslo. Přihlášení končí nejpozději za 12 hodin a také při restartu Centra.

## 3. První medvídek

Brána pro medvídky je v provozním režimu standardně přístupná jen z počítače Centra. Použitý protokol přenáší údaje bez šifrování. Přístup ze sítě medvídků povolte přes `HUGO_BEAR_LAN=1` až po prověření [protokolu](docs/PROTOKOL.md), konkrétního [firmwaru](docs/FIRMWARE.md) a oddělení sítí s nemocničním správcem.

V **Nastavení → Obecné → Párování medvídků** porovnejte celou adresu MAC, verzi a čas připojení. Zvolte **Spárovat**, přiřaďte oddělení a místnost. V části **Zařízení** zkontrolujte návrat stejného kusu po restartu. Při nečekané žádosti o nové párování ověřte původ zařízení a poslední předání.

## 4. Od čekárny po vrácení

1. Zvolte **Návštěvy → Nová návštěva** a zadejte křestní jméno, věk a plánované vyšetření. Když není určené, zvolte **Bez vyšetření**. Potvrďte **Založit návštěvu**. Záznam uvidíte v části **Čeká**.
2. Pokud je připojená služba pro rodiče, můžete u návštěvy zvolit **Pozvat rodiče**. Před předáním kódu si ověřte příjemce. Nová pozvánka odpojí dříve připojené telefony. Při návratu rodiny zkontrolujte přípravu dítěte a jeho přání.
3. U čekající návštěvy zvolte **Vydat medvídka**. Ověřte dítě, přístroj, oddělení, místnost a vyšetření. Volný medvídek musí být připojený a musí sám ohlásit klid. Pokud chcete začít rozhovor později, vypněte **Začít hned**. Po potvrzení počkejte na odpověď přístroje. Návštěvu najdete v části **Probíhá**.
4. Na kartě na obrazovce **Medvídci** můžete při zvoleném vyšetření posouvat kroky. Na obrazovce **Výsledky** porovnávejte hodnocení strachu před a po jen u návštěv s oběma hodnotami. Chybějící odpověď neznamená nulu. Návštěva bez vyšetření nemá průvodce a do těchto výsledků se nezapočítá.
5. Na kartě dítěte zvolte **Vrátit medvídka**. Porovnejte dítě, označení přístroje, oddělení a místo. Pokud se údaje změnily, zavřete okno a kontrolu zopakujte. Volbou **Vrátit a smazat údaje** ukončíte návštěvu i přístup rodičů k ní. Záznam o návštěvě zůstane uložený po nastavenou dobu.
6. Dokud přístroj nepotvrdí smazání a znovu neohlásí klid, dalšímu dítěti ho nevydávejte. Před opětovným použitím postupujte podle pravidel pracoviště pro kontrolu a čištění přístroje.

### Zápůjčka domů

Zvolte **Medvídci → Zápůjčky domů → Nový účet rodiče**. Na úzké obrazovce má odkaz zkrácený název **Zápůjčky**. Každé dítě potřebuje samostatný účet. Telefon aktivujte jednorázovým kódem v aplikaci **Nebojím se**. Kód pro domácí účet a pozvánka k návštěvě slouží k různým účelům. Podrobnosti uvádí [přístup rodičů](docs/RODIC-API.md).

Přes **Půjčit domů** vyberte volný kus a termín vrácení. Po potvrzení zkontrolujte spojení na telefonu rodiče. Uplynutím termínu se medvídek neuvolní. Při fyzickém návratu připojte správný kus a zvolte **Převzít zpět**. Zaškrtněte **Mám medvídka zpět na oddělení** a zvolte **Potvrdit vrácení**. Počkejte na potvrzení smazání paměti. Při výpadku rodičovské služby můžete stále přijmout medvídka připojeného k Centru.

## 5. Aktualizace firmwaru přes Wi-Fi (OTA)

Ponechte `HUGO_OTA=0`, dokud není připravená oddělená servisní síť a ověřený obraz pro konkrétní desku. Při údržbě správce v nastavení porovná SHA-256 a vybere konkrétního volného medvídka podle adresy MAC. Přijetí příkazu nezaručuje úspěšnou instalaci. Před dalším použitím ověřte restart, verzi a prázdný profil podle [pokynů pro přípravu firmwaru](docs/FIRMWARE.md).

## 6. Upozornění a přivolání

U běžné prosby vyberte **Vyřizuji**. U naléhavého přivolání k aktuální návštěvě použijte **Jdu tam**. Na zamčené obrazovce ověřte vlastní účet a potvrďte **Potvrdit a jít**. Po vyřízení zvolte **Vyřešeno**. Na začátku služby ověřte, že přivolání uvidíte i uslyšíte.

U záznamu **Dřívější návštěva** nebo ze zápůjčky použijte **Přebírám**. Zjistěte, ke komu původní událost patří. Aktuální dítě nebo umístění medvídka může být jiné. Při nejasném původu postupujte podle dohody pracoviště.

## 7. Soukromí a uchovávání dat

- Přepisy, plány, denní souhrny, exporty výsledků i záznamy o činnosti zpřístupněte jen oprávněným osobám. Při sdílení obrazovky může být vidět i přivolání. Prezentaci předvádějte se smyšlenými údaji.
- Centrum při vrácení spouští úklid přepisů a denních souhrnů zařízení. Pro starší data používá také nastavení `retence_hodin`. Některá hlášení zůstávají chráněná, zejména nevyřízená naléhavá přivolání a záznamy označené **Ponechat pro hlášení**.
- Na údaje návštěv, výsledky, účty, provozní záznamy, exporty, rodinné telefony a zálohy se vztahují další pravidla. Vrácení přístroje nesmaže všechny kopie. S pracovištěm určete, kdo přístup, uchovávání a odstranění každé skupiny údajů kontroluje.
- Externí služby vyžadují zvláštní nastavení. Při `HUGO_AI_ALLOWED=0` ověřte také firmware už nahraný do zařízení. Změna v Centru sama dříve uložené klíče z medvídka neodstraní.

### Co se Hugo naučil

V **Nastavení → Co se Hugo naučil** může správce zkontrolovat společné rady pro nemocniční medvídky. Centrum vybírá z předem připravených vět pro dané vyšetření. Lekci nabídne po výskytu alespoň ve dvou různých rozhovorech. Rozhovory označené jako důležité do výběru nezahrne. Rozdíl skóre strachu před vyšetřením a po něm sám o sobě neprokazuje účinek postupu.

1. S odpovědným pracovníkem projděte jednotlivé rady. Přepínače upraví pouze návrh. V náhledu ověřte, které věty se do něj skutečně vešly.
2. Zvolte **Schválit a poslat** a přečtěte si celý text ještě jednou. **Zpět k návrhu** zavře kontrolu beze změny. Po potvrzení zkontrolujte číslo verze, čas a jméno správce.
3. Pro odvolání vypněte všechny lekce, zvolte **Odvolat všechny rady** a zkontrolujte původní znění. Teprve potvrzením vznikne v historii záznam o odvolání.
4. Pokud se návrh mezitím změnil nebo chybí potvrzení, použijte **Obnovit návrh**. Než změnu zopakujete, porovnejte výběr se schválenou verzí a historií. Po aktualizaci Centra znovu načtěte dříve otevřené stránky.

Centrum žádá připojené nemocniční medvídky o použití nebo odstranění rad a žádost opakuje při připojení. Medvídci přijetí nepotvrzují. Chování přístroje proto ověřte při nácviku na pracovišti.

## 8. Soubory a nastavení

| Umístění | Co chránit |
| --- | --- |
| `HUGO_DATA_DIR`, jinak `app/data` | Nastavení, seznam zařízení, účty, párování, návštěvy, zápůjčky, přepisy, upozornění a další provozní soubory. Přístup omezte na účet služby a pověřené správce. |
| `.env` nebo `HUGO_ENV_FILE` | Připojení služeb, klíče a hesla. Uchovávejte mimo web a odděleně od zálohy dat. |
| `dist` | Pouze sestavená rozhraní pro personál. Při vydání aktualizujte obě společně se serverem. |
| Export `config.h`, APK a soubory firmwaru | Ověřte původ, verzi a příjemce. Konfigurace zařízení může obsahovat přístupové údaje. |

## 9. Zkouška se simulátorem

Na zkoušku použijte samostatnou vývojovou instalaci se smyšlenými údaji. Nepřipojujte simulátor k nemocničnímu Centru. V adresáři `app` spusťte po přípravě podle kapitoly 1 v jednom okně `npm start` a ve druhém následující příkaz.

```bash
npm run sim -- --pocet 1
```

Simulátor se ve výchozím nastavení připojí k `ws://127.0.0.1:3001/ws/zarizeni` na stejném počítači. Jinou zkušební bránu v oddělené síti zadejte výslovně přes `--url` s její soukromou IP adresou a portem. Příklad pro testovací počítač s adresou 192.168.10.32 uvádí příkaz níže.

```bash
npm run sim -- --pocet 1 --url ws://192.168.10.32:3001/ws/zarizeni
```

V Centru otevřete jako správce **Nastavení → Obecné → Párování medvídků** a porovnejte adresu MAC s výpisem simulátoru. Po spárování vydejte medvídka smyšlenému dítěti a po zkoušce ho vraťte. Další volby, ukládání párování a opakování zkoušky popisuje [příručka simulátoru](docs/SIMULATOR.md).

## 10. Spojení fyzického medvídka s Centrem

Fyzický medvídek v povolené síti může najít Centrum přes UDP na portu 47800. Simulátor používá předem zvolenou adresu. Místní zkouška tak neověří dostupnost brány z Wi-Fi oddělení. Párování, příkazy a potvrzení vysvětluje [protokol medvídka](docs/PROTOKOL.md).

## 11. Vývoj a testy

[Výsledky a postup pro ověření celého vydání](docs/OVERENI.md) zahrnují obě mobilní edice Centra, rodinnou aplikaci, zálohy i připojené služby.

Použijte čistou vývojovou kopii bez provozních údajů, se samostatnou datovou složkou a bez připojených služeb. Příkazy spouštějte postupně ve složce `app`. Prohlížečové zkoušky potřebují Chromium pro Playwright.

```sh
npm run build
npx --no-install tsc -p mobile-v2/web/tsconfig.json --noEmit
npm test
node --test e2e/porty.test.mjs
npm run e2e
node --test --test-concurrency=1 e2e/provoz.mjs e2e/nacitani.mjs e2e/ukazka.mjs e2e/iris.mjs e2e/firmware.mjs
```

Zkouška `e2e/nacitani.mjs` otevře sestavené Centrum v prohlížeči. Na dočasném účtu správce ověří přímé odkazy do nastavení, přechod na výsledky a možnost zamknutí při výpadku načítání. Pro již nainstalovaný prohlížeč Chromium nebo Chrome můžete v tomto okně nastavit `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` na cestu k jeho spustitelnému souboru.

Každý soubor testů Vitest dostane vlastní dočasný adresář. Playwright standardně používá místní porty 5193 pro web, 8797 pro API a 3021 pro simulátor. Pokud jsou obsazené, ponechte spuštěné služby beze změny. V samostatném okně PowerShellu můžete pro jedinou zkoušku zvolit tři volné porty za sebou. Následující příklad použije 52000, 52001 a 52002. Po zkoušce okno zavřete.

```powershell
$env:HUGO_E2E_PORT = '52000'
npm run e2e
```

V `src/shared` jsou sdílené datové typy a ověřovací pravidla. Fastify obsluhuje požadavky v `src/server`. Rozhraní pro počítač je v `src/client` a pro druhou mobilní verzi v `mobile-v2/web`. Přehled ovládacích prvků najdete v [příručce rozhraní](DESIGN.md).

## 12. Řešení potíží

| Co vidíte | Co udělat |
| --- | --- |
| Centrum se odpojilo | Ověřte běh služby a připojení. Do obnovení aktuálního přehledu používejte náhradní postup oddělení. |
| Medvídek je připojený, ale nelze ho vydat | Zkontrolujte průběh rozhovoru, původní návštěvu, zápůjčku a nevyřízený příkaz. Počkejte na hlášení klidu. |
| Čeká na potvrzení smazání | Připojte stejný kus a vyčkejte. Pokud stav trvá, předejte ho správci. Neobcházejte čekání odpárováním. |
| Po aktualizaci se nabízí první instalace | Zastavte Centrum. Ověřte cesty a původ dat podle [postupu obnovy](docs/KONTROLA.md). |
| Nelze ověřit pacienta | Ověřte pracoviště, totožnost, přihlášení a platnost výběru. Při nejasné shodě nepředávejte profil. |
| Soubor nelze načíst | Ponechte původní data beze změny. Chybu předejte správci bez obsahu souboru. |

## 13. Nemocniční systém a telefony

### InterSystems IRIS for Health

Propojení je volitelné. Bez něj můžete vytvořit návštěvu ručně, předat rodině pozvánku a vydat medvídka.

V nemocničním režimu Centrum ze služby FHIR R4 pouze čte. Správce nastaví adresu, samostatný účet a jedno povolené oddělení podle [návodu ke spuštění](docs/SPUSTENI.md#nemocniční-systém). V **Nastavení → Integrace** zkontrolujte adresu a oddělení. Volba **Otestovat spojení** ověří odpověď služby. Přístup k jednotlivým záznamům prověřte zvlášť.

- V nové návštěvě nebo při vydání zvolte **Hledat v nemocničním systému**. Zadejte křestní jméno. Výběr můžete upřesnit datem narození. Porovnejte údaje s dítětem, které máte před sebou. Při nejasné shodě si totožnost ověřte s pracovištěm.
- Předchozí návštěvy a návrh profilu načtěte jen tehdy, když je potřebujete. Před předáním textu medvídkovi zkontrolujte jeho obsah. Vydání lze dokončit i bez profilu.
- Při vrácení medvídka se návštěva ani její souhrn do nemocničního systému nezapíší. Dřívější nevyřízené přenosy proberte se správcem před aktualizací.

[Místní ukázka IRIS](iris/README.md) slouží k předvedení průběžných zápisů, fronty, SQL a vektorového vyhledávání na smyšlených údajích. Vyžaduje oddělené vývojové prostředí. Nespouštějte ji nad skutečnými návštěvami.

### Mobilní přístup pro personál

Přístup z telefonů je ve výchozím stavu vypnutý. Pokud má pracoviště používat spravované telefony s Androidem, postupujte podle [nastavení HTTPS pro oddělení](docs/SPUSTENI.md#volitelný-přístup-z-telefonů-po-https). V provozu používá aplikace předem určenou adresu Centra. Vývojový port 5173 do sítě oddělení nepatří.

Rodiny používají samostatnou aplikaci [Nebojím se](nebojim-se/README.md). Její přístup přes [rodičovský tunel](relay/README.md) nevyžaduje vystavení rozhraní pro personál.
