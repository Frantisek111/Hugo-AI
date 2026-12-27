# Spuštění HUGO Centra na počítači oddělení

Web pro personál i jeho API obsluhuje jeden proces na počítači Centra. Ve výchozím nastavení se k němu připojíte jen na tomto počítači. Přístup z telefonů vyžaduje samostatné nastavení níže. Zprovoznění medvídků a rodičovské služby popisuje [hlavní příručka](../README.md). Před první návštěvou s pacientem projděte s pracovištěm [kontrolní seznam pro pilotní provoz](NEMOCNICE.md).

## Příprava a aktualizace

1. Vyhraďte Centru účet operačního systému s přístupem k aplikaci, její složce dat a souboru `.env`. Omezte přístup ostatních uživatelů. Před aktualizací zastavte Centrum, zálohujte data i nastavení chráněným postupem pracoviště a ověřte, že je umíte obnovit.
2. Vyberte [řadu Node.js s platnou dlouhodobou podporou (LTS)](https://nodejs.org/en/about/previous-releases) od verze 22 výše. Nainstalujte její poslední opravné vydání včetně npm. Pracujte ve složce `app`. Při první instalaci vytvořte ze souboru `.env.example` vlastní `.env`. Při aktualizaci zachovejte dosavadní nastavení a zkontrolujte nové volby.
3. Po instalaci i po každé změně vydání připravte obě rozhraní. Instalace vychází ze souboru `package-lock.json`. Ponechte i vývojové nástroje, protože spouštěč používá `tsx`.

```sh
npm ci --include=dev
npm run build
```

Zkontrolujte, že oba příkazy uspěly. Pod účtem služby a se stejnými proměnnými prostředí proveďte `npm run kontrola`. Při chybě nepokračujte. Každé upozornění posuďte podle [výkladu výsledků kontroly](KONTROLA.md). Na počítači ponechte celou aplikaci včetně `src`, `node_modules`, `relay/cesty.json`, `firmware-ref/config.h.reference` a `dist`. Do `dist` neukládejte data, klíče, zálohy ani odkazy do jiných složek.

## Běžné spuštění

Ve Windows spusťte `app\start.bat`. Na ostatních systémech nebo v příkazovém řádku spusťte ve složce `app` příkaz `npm start`. Spouštěč nastaví provozní režim a použije připravené soubory. Pokud sestavení chybí, dokončete přípravu výše. Okno ponechte otevřené. K ukončení použijte Ctrl+C.

**Po aktualizaci** ověřte, že zdrojové soubory a [webové sestavení](KONTROLA.md#když-web-centra-není-úplný-nebo-se-změnil) pocházejí ze stejného vydání. Web se načítá do paměti při spuštění služby. Za provozu soubory nenahrazujte. Po restartu znovu otevřete Centrum na všech stanicích a služebních telefonech. Přihlaste se a ověřte správné oddělení, připojené přístroje a otevřená přivolání.

Pro jednu datovou složku spusťte Centrum jen jednou. Před otevřením záznamů si aplikace na tomto počítači rezervuje skutečnou cestu ke složce. Další spuštění nad stejnými daty se zastaví i při jiné hodnotě `HUGO_API_PORT`. Pro více uživatelů otevřete tutéž službu v prohlížeči. Před [zálohou nebo obnovou](ZALOHY.md) vyčkejte, až se služba úplně ukončí. Pokud rezervace selže, postupujte podle [návodu pro správce](KONTROLA.md#když-se-centrum-zastaví-před-spuštěním).

Na počítači Centra otevřete [HUGO Centrum](http://127.0.0.1:8787/). Pokud jste změnili `HUGO_API_PORT`, použijte port uvedený při spuštění. Vytvořte prvního správce přímo na počítači Centra. Založte samostatné účty pro personál a přidělte jim oddělení. Správa zůstává dostupná pouze na tomto počítači.

Příkaz `npm run dev` spouští vývojový server. I vývojové API musí mít vlastní volnou složku pro zkušební data. Pokud zjistí `NODE_ENV=production` v prostředí nebo v souboru `.env`, skončí před načtením dat. Pro provoz použijte `npm start`. Při zapnutém `HUGO_MOBIL` může zpřístupnit vývojové rozhraní na portu 5173 po HTTP. Používejte jej pouze na oddělené testovací síti se smyšlenými údaji.

## Předání účtu zaměstnanci

1. Na počítači Centra otevřete **Nastavení → Uživatelé**. Vyhledejte osobní číslo. U jmenovců porovnejte i oddělení a roli. Nový účet vytvořte přes **Přidat uživatele**. Správce vidí všechna oddělení.
2. Ověřte příjemce osobně a v soukromí zvolte **Zobrazit heslo**. Centrum před zobrazením znovu zkontroluje účet. Heslo nikam neposílejte ani neukládejte. Po předání zvolte **Hotovo**. Uživatel si při prvním přihlášení nastaví vlastní heslo.
3. Okno se zavře i při přepnutí jinam nebo po dvou minutách od otevření okna. **Zavření okna neruší vydané heslo.** Pokud jste ho nepředali, ověřte příjemce a použijte **Vystavit dočasné heslo**. Tím zneplatníte předchozí heslo i PIN a ukončíte přihlášení uživatele na všech zařízeních.
4. Při přerušení zápisu nechte načíst aktuální seznam. Ověřte stav účtu a záznam činností, než provedete další změnu. Při podezření na předání nesprávné osobě účet deaktivujte a postupujte podle pravidel pracoviště.

Nové heslo musí mít aspoň osm znaků a vejít se do 72 bajtů v kódování UTF-8. Například písmeno „ř“ zabere dva bajty. Mezery na začátku i na konci se počítají. Řiďte se také pravidly pracoviště.

PIN pro rychlé odemknutí účtu zaměstnance má přesně čtyři číslice. Na běžném zámku se ověří po zadání čtvrté číslice. U přivolání na počítači ještě zvolte **Potvrdit a jít**. Na služebním telefonu dokončíte potvrzení na číselné klávesnici čtvrtou číslicí. Vždy zkontrolujte, kdo přivolání skutečně převzal.

## Síť medvídka a přístupové klíče

Ponechte `HUGO_OTA=0`. Bezdrátový přenos obrazu ve starším protokolu používá HTTP. Před případnou údržbou prostudujte [přípravu firmwaru a ověření medvídka](FIRMWARE.md).

1. Na počítači Centra otevřete **Nastavení → Obecné → Wi-Fi profily**. Název profilu slouží obsluze. Název sítě (SSID) musí přesně odpovídat síti včetně mezer. Pro jinou síť použijte nový název profilu. Rozdíl jen v diakritice, mezerách nebo velikosti písmen nestačí.
2. Uložte profil. V části **Klíče a hesla** porovnejte název profilu i síť a zvolte **Zadat** nebo **Změnit**. U hesla k Wi-Fi zůstanou mezery zachované. Správce vidí jen stav **Nastaveno** nebo **Nezadáno**. Samotné uložení neověří připojení ani nezmění firmware medvídka.
3. Pokud se mezitím změní síť nebo heslo, načtěte stav a porovnejte síť znovu. Při ztrátě potvrzení neodesílejte hodnotu naslepo podruhé. **Načíst stav** ukáže, zda je něco uloženo. Obsah a platnost ověřte samostatně podle postupu pracoviště.
4. U medvídka v části **Údaje** vyberte síť, změnu uložte a ověřte [náhled firmwaru](FIRMWARE.md). Odebrání profilu ze seznamu samo nesmaže uložené heslo. Nepotřebné přístupy musí správce vyřadit i na zařízení a v chráněné konfiguraci. Hesla, klíče ani jejich části nepatří do záznamu o zkoušce.

## Nemocniční systém

Bez propojení ponechte `IRIS_ENABLED=0`. Personál může zadat návštěvu ručně. Pokud pracoviště povolilo čtení ze systému InterSystems IRIS for Health, nejprve ověřte postup na jeho zkušebním serveru se smyšlenými údaji.

1. Vyžádejte si vyhrazený účet a službu FHIR R4 s přístupem omezeným na jedno oddělení. Omezení musí platit i při vyhledávání a načítání souvisejících záznamů na straně nemocničního systému. Účet potřebuje čtení a vyhledávání. Oprávnění k vytváření a změnám záznamů mu nepřidělujte.
2. V souboru `.env` zadejte přesný název oddělení ze seznamu Centra do `IRIS_ODDELENI`, adresu služby HTTPS bez přihlašovacích údajů a parametrů do `IRIS_FHIR_URL`, účet do `IRIS_USER` a jeho heslo do `IRIS_PASS`. Nastavte `IRIS_ENABLED=1` a `HUGO_DEMO=0`. Po změně restartujte Centrum. Nemocniční připojení nespouští SQL ani vektorové vyhledávání.
3. V **Nastavení → Integrace** zkontrolujte označení **Pouze čtení**, název oddělení a adresu. **Otestovat spojení** ověří odpověď služby na dotaz `GET metadata`. Samostatně vyzkoušejte hledání podle křestního jména a data narození, předchozí návštěvy i odmítnutí přístupu uživatele jiného oddělení. Hledání používá `POST Patient/_search`. Jméno a datum se odesílají v těle požadavku. Zkontrolujte také nastavení protokolů a přístup k nim na nemocniční straně.

Při zkoušce otevřete ve dvou kartách stejný zkušební záznam. Nový výběr stejného pacienta nahradí předchozí nabídku. Starší karta musí při pokusu o založení návštěvy nabídnout nový výběr. Výběr platí nejvýše 15 minut v dané odemčené relaci a po úspěšném založení návštěvy ho nelze použít podruhé.

Po restartu ověřte předchozí návštěvy u stejného zkušebního záznamu. Centrum před načtením historie nebo profilu porovnává původní zdroj a následně i totožnost včetně data narození. Do knihy návštěv ukládá vedle identifikátoru otisk pro kontrolu shody. Plné datum narození z výběru do ní nepřenáší. Změnu zdroje, neshodu údajů nebo starší návštěvu bez ověřitelné vazby řešte se správcem. Neupravujte uložené identifikátory ručně.

Při každém spuštění musí `IRIS_ODDELENI` odpovídat oddělení v nastavení. Chcete-li oddělení přejmenovat nebo odebrat, nejdřív vypněte propojení pomocí `IRIS_ENABLED=0` a restartujte Centrum. Po změně ověřte, ke kterým záznamům má účet přístup. Pro případné obnovení propojení použijte nový název a zopakujte zkoušku.

Centrum při tomto nastavení neodesílá návštěvy, hodnocení, prosby, přivolání ani souhrny do FHIR. Při aktualizaci může ve staré datové složce zůstat `fhir-fronta.json` a `fhir-mapa.json`. Centrum tyto soubory neotevírá ani nedoručí dřívější požadavky. Obsah mohou tvořit osobní údaje. S pověřenou osobou nejprve zkontrolujte skutečný stav dřívějších přenosů a rozhodněte o dalším uložení podle pravidel pracoviště. Nepřesouvejte soubory do ukázky.

[Místní ukázka](../iris/README.md) vyžaduje samostatnou vývojovou instalaci a smyšlené údaje. V nemocnici ji nezapínejte.

## Volitelný přístup z telefonů po HTTPS

Bez telefonů ponechte `HUGO_MOBIL=0`. Pro připojení pověřte správce nemocniční sítě nastavením jednoho jména a certifikátu, kterému důvěřují cílové telefony. Příklad používá vyhrazené ukázkové adresy.

```dotenv
HUGO_MOBIL=1
HUGO_MOBIL_ORIGIN=https://centrum.nemocnice.example
```

1. V interním DNS nasměrujte jméno na počítač Centra. V `.env` nastavte přesnou adresu HTTPS. Místo jména můžete uvést úplnou adresu IPv4, pokud pro ni certifikát platí. Nepřidávejte cestu, údaje uživatele ani parametry. Adresy localhost a zpětné smyčky jsou vyhrazené počítači. Při chybné nebo chybějící adrese přístup z oddělení zůstane vypnutý.
2. Na **tomtéž počítači** připravte Caddy podle [vzorové konfigurace](../deploy/Caddyfile). Na řádku `bind` uveďte IP adresu počítače v síti oddělení. Na obou místech změňte ukázkové jméno na skutečné. Upravte cesty k certifikátu a privátnímu klíči. Přístup ke klíči omezte na službu proxy. Při jiném portu než 443 přidejte stejný port do adresy HTTPS v nastavení Centra, v telefonu, v adrese webu Caddy i v pevné hlavičce `Host`, například `centrum.nemocnice.example:8443`.
3. Caddy předává požadavky na `127.0.0.1:8787`. Port upravte podle `HUGO_API_PORT`. Pro všechny požadavky musí proxy nastavit **pevnou hlavičku Host se jménem oddělení**. Nikdy do ní nevkládejte adresu místního serveru ani hodnotu od klienta. Nepovolujte ukládání obsahu do mezipaměti proxy ani zpožďování proudu `/api/udalosti`. Vynechte adresy s parametry, cookies, hlavičky i těla požadavků z provozních záznamů.
4. Před spuštěním ověřte upravený soubor například příkazem `caddy validate --config deploy/Caddyfile --adapter caddyfile`. Povolte přístup na port HTTPS pouze ze spravované sítě oddělení. Nevystavujte do ní porty 8787 a 5173. Rodičovská služba a brána pro medvídky mají vlastní nastavení.
5. Restartujte Centrum a spusťte ověřenou konfiguraci Caddy. Pro obě aplikace Android nastavte při sestavení stejnou adresu HTTPS jako v `HUGO_MOBIL_ORIGIN`. Po instalaci na telefonu zkontrolujte zobrazenou adresu. První aplikace načítá `/`, druhá `/mobile-v2/web/`. Při chybě důvěry zkontrolujte jméno, platnost certifikátu a celý řetězec na telefonu. Ověření certifikátu ponechte zapnuté.

## Zkouška před předáním pracovišti

- Na počítači a v obou aplikacích pro Android použijte zkušební účty a smyšlená data. Ověřte přihlášení, správné oddělení, zamčení po nečinnosti a odhlášení. Na telefonu ověřte, že nelze provést správu ani s účtem správce.
- Ověřte přivolání, přerušení sítě, návrat z uspání a přijetí dalšího přivolání. Zkontrolujte soukromí zamčené obrazovky. S pracovištěm dohodněte postup při výpadku spojení nebo počítače.
- Zkontrolujte omezení přístupu ze sítě, záznamy proxy a obnovu certifikátu. Při vypnutí přístupu zastavte proxy, nastavte `HUGO_MOBIL=0` a restartujte Centrum, aby skončila i již otevřená spojení.
