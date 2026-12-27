# Příprava medvídka pro další návštěvu

Export připraví soubor `config.h` pro sestavení firmwaru. Samotné stažení ani zápis souboru nic v medvídkovi nezmění. Postup provádí přihlášený správce na chráněném počítači. Před prvním použitím projděte [kontrolu Centra](KONTROLA.md).

## Před stažením

1. Spusťte Centrum v produkčním režimu (`npm start`). Vývojový režim umí zachovat obsah místní šablony i profil dítěte. Používejte v něm jen smyšlené údaje.
2. Ověřte ID medvídka, profil Wi-Fi, typ vyšetření, hlas, hlasitost a adresu brány. Změny nejdřív uložte. Do názvů, cest, ID, modelů ani dalších nastavení nepište údaje o pacientech.
3. V detailu medvídka zkontrolujte náhled. Řádky `CHILD_NAME` a `CHILD_AGE` musí mít každý jen jednu definici s hodnotou `""` bez komentáře. Stejně prázdné jsou tyto dvě položky v exportu JSON, i když má medvídka právě přidělené dítě. Export návštěvu neukončuje.
4. Zkontrolujte **Chybějící tajné hodnoty**. Bez `HUGO_AI_ALLOWED=1` zůstanou v produkčním exportu klíče pro Anthropic, Soniox a ElevenLabs záměrně prázdné. Náhled vysvětlí, že jsou cloudové služby vypnuté. V seznamu se dál zobrazí například chybějící heslo Wi-Fi. Po povolení služeb v něm uvidíte také chybějící klíče služeb. Povolení vyžaduje souhlas pracoviště. U medvídka, který tyto služby používá přímo, ověřte jeho chování také bez nich.

## Stažení nebo zápis

Na kartě **Export** porovnejte název profilu i název sítě (SSID) se zadáním správce sítě. Volba **Bez profilu** ponechá název sítě i heslo prázdné. Použijte ji jen při přípravě bez Wi-Fi. S takovým souborem nepočítejte s připojením medvídka k Centru.

Pokud síť chybí nebo dva názvy odkazují na stejné heslo (například „Dětské“ a „Detske“), Centrum export nepovolí. Tlačítko **Vybrat Wi-Fi** vás přenese do údajů medvídka. Vyberte platný profil, změnu uložte a vraťte se na kartu **Export**. Potřebujete-li původní síť, nejprve v Nastavení zkontrolujte její profil a heslo.

Neuložené změny před stažením nebo zápisem uložte nebo zahoďte. **Zkopírovat** vloží do schránky jen maskovaný náhled. Stažený i zapsaný soubor může obsahovat skutečné heslo Wi-Fi, token brány a povolené klíče služeb.

- **Stáhnout config.h** otevře potvrzení s názvem a ID medvídka. Nejprve je vybráno **Zrušit**. Po potvrzení zkontrolujte seznam stažených souborů v prohlížeči a složku, kam se soubor uložil. Pokud soubor chybí, zvolte **Obnovit náhled**, zkontrolujte hodnoty a stažení znovu potvrďte.
- **Zapsat do firmware** vytvoří soubor na počítači Centra ve složce projektu pro Arduino. Před potvrzením ověřte medvídka a celou cílovou cestu. Cestu určuje `FIRMWARE_DIR`, případně `firmware_slozka` v nastavení. Relativní cesta začíná ve složce `app`. Vyberte soukromou složku mimo web a synchronizovaná úložiště. Omezte přístup ke složce i souborům na pověřené osoby.
- V produkci smí mít stávající i výsledný `config.h` nejvýše 1 MiB (1 048 576 bajtů). Původní soubor musí být běžný soubor bez symbolického odkazu a bez dalších pevných odkazů. Pokud Centrum náhled odmítne, ověřte cestu a původ souboru se správcem. Použijte samostatný soubor v chráněné složce. Původní soubor nezkracujte ani nemažte.
- Produkční export vychází z dodané předlohy a uložených nastavení. Ručně přidaná makra a komentáře ze starého souboru nepřenáší. Zkontrolujte, zda váš konkrétní projekt potřebuje vlastní úpravy pro zapojení desky. Před sestavením je nechte samostatně ověřit.
- Při přepisu ověřitelného souboru vznikne přesná záloha `config.h.bak-…`. Pokud Centrum nedokáže obsah bezpečně zálohovat, zápis odmítne. **Přesuňte původní soubor do chráněného úložiště**, ověřte uchovanou kopii a zápis opakujte. U symbolického odkazu nejprve ověřte skutečnou cestu se správcem. Starší zálohy mohou obsahovat původní údaje i klíče.

Každý náhled platí pro jediný pokus po dobu nejvýše pěti minut. Přepnutí na jinou kartu prohlížeče zavře potvrzení. Po odemčení, změně účtu, nastavení, přístupových údajů nebo původního souboru znovu zkontrolujte nový náhled. Po každém pokusu ho Centrum načte automaticky. Pokud Centrum zápis nepotvrdí, nejdřív zkontrolujte cílový soubor a případnou zálohu.

## Ověření před vydáním

Zápis uloží soubor na počítači. Firmware v medvídkovi se nezmění. Zkontrolujte výsledný soubor včetně komentářů. Se schválenou verzí projektu sestavte firmware. Před nahráním do desky zkontrolujte sestavení a zapojení. Při nahrávání postupujte podle pokynů výrobce. Na vyhrazeném testovacím zařízení bez skutečného pacienta ověřte po restartu správnou identitu medvídka, připojení k zamýšlenému Centru a prázdný profil před vydáním. Projděte vydání a vrácení se smyšlenými údaji a po dalším restartu ověřte, že medvídek předchozí dítě neosloví.

Zdrojový soubor, zálohy i sestavený obraz chraňte jako přístupové údaje. Nepřikládejte je k hlášení chyby ani je neukládejte do Gitu. Změna nastavení Centra sama neodvolá klíče v dříve sestavených obrazech. Při úniku klíče zneplatněte, připravte nový obraz a ověřte jeho nasazení na všech dotčených zařízeních.

## Bezdrátová aktualizace v servisní síti

Při běžném provozu ponechte `HUGO_OTA=0`. Správa souborů i jejich výdej přes bránu zůstanou vypnuté. Export `config.h` je samostatná funkce. Brána medvídků používá nešifrovaný protokol HTTP. Při údržbě ji používejte jen na vyhrazené síti s omezeným přístupem a podle schváleného postupu pracoviště.

1. Připravte od výrobce nebo pověřeného technika ověřený obraz pro konkrétní desku a jeho hodnotu SHA-256 z důvěryhodného zdroje. Připravte také postup pro návrat k ověřené verzi po kabelu. Sestavený soubor může obsahovat přístupové údaje.
2. Vyřaďte medvídka z péče, ukončete návštěvu nebo zápůjčku a zkontrolujte smazání profilu. Ověřte jeho štítek, adresu MAC, verzi a napájení. Začněte jediným zkušebním kusem. Další kusy přidejte až po ověření výsledku.
3. Na počítači Centra v souboru `.env` nastavte `HUGO_OTA=1`. Dostupnost brány v síti řídí samostatná volba `HUGO_BEAR_LAN`. Proveďte `npm run kontrola`, zkontrolujte varování a restartujte Centrum.
4. Jako správce v nastavení otevřete správu firmwaru. Nahrajte soubor `.bin` a porovnejte **celou hodnotu SHA-256** se schválenou verzí. Neshoduje-li se, aktualizaci zastavte. Kontrola přípony, úvodního bajtu ani velikosti neurčuje vhodnost pro konkrétní desku. Pole MD5 ve starším protokolu slouží jen ke kompatibilitě.
5. Ověřte verzi souboru a každý cílový kus, potom potvrďte aktualizaci. Centrum čeká na aktuální hlášení klidového stavu. Při výměně zařízení, ztrátě spojení nebo změně obrazu výběr zopakujte po nové kontrole.
6. Potvrzení od medvídka znamená jen to, že dostal příkaz. Stažení souboru ještě nemuselo začít. Ověřte fyzický restart a očekávanou verzi po opětovném připojení. Pokud se zařízení nevrátí do klidu nebo verze nesouhlasí, ponechte ho mimo provoz a předejte technikovi. Obnovení spojení samo o sobě úspěšnou instalaci neprokazuje. Proveďte [zkoušku před vydáním](#ověření-před-vydáním).
7. Po údržbě nastavte `HUGO_OTA=0`, zkontrolujte síťové nastavení, restartujte Centrum a ověřte, že rozhraní správce hlásí vypnuté aktualizace.

### Když se přenos přeruší

Brána vydá soubor jednou, v průběhu dvou minut od potvrzení výběru a pouze pro stejného medvídka. Během přenosu se starým oprávněním nelze znovu stahovat. Pokud se ztratí potvrzení nebo spojení, nejdřív zkontrolujte stav zařízení a vyčkejte podle pokynů výrobce. Neodpojujte napájení během zápisu. Žádné automatické opakování příkazu neprobíhá.

### Uložení souborů

Složka `firmware` v datovém adresáři Centra je určena pro nejvýše 16 obrazů po 3 MiB. Ve složce může být nejvýše 128 položek včetně ostatních souborů. Použijte soukromý místní disk s podporou pevných odkazů a přístupem omezeným na službu a pověřené správce. Chraňte také nadřazené složky. Ve Windows nastavte přístupová práva přímo na disku. Nepoužívejte symbolické odkazy ani přesměrované složky.

Nahrání stejného názvu starší verzi nepřepíše. Zvolte jiný název nebo ověřte a odstraňte starý obraz. Pokud po přerušeném zápisu zůstane složka `.zapis`, zastavte Centrum. **Složku nemažte naslepo.** Může v ní být jediná kopie původního souboru. Pověřený správce musí před pokračováním porovnat obsah obou umístění s ověřenými obrazy a obnovit správné verze.

### Místní zkouška bez zařízení

Po sestavení webu spusťte ve složce `app` příkaz `node --test e2e/firmware.mjs`. Zkouška použije dočasná data, místní porty a smyšlený obraz. Ověří vypnutou správu, jedno povolené stažení, odmítnutí výdeje během přenosu a nové připojení před výdejem a vrácením. Pokud nastavíte `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` na cestu k místnímu Chromiu, provede zkouška přihlášení správce, nahrání souboru, kontrolu otisku i odeslání příkazu přes sestavené rozhraní. Snímek potvrzovacího okna uloží do `e2e/vysledky/firmware-kontrola.png`. Skutečnou instalaci a chování desky je potřeba ověřit zvlášť.
