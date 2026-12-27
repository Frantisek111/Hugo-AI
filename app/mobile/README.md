# Hugo AI pro Android

První verze otevírá přihlášení a obrazovky Centra pro počítač. [Druhá verze](../mobile-v2/README.md) otevírá rozhraní pro telefon. Obě aplikace se sestavují pro jednu adresu dané nemocnice. Dříve vydaná APK ve složkách `release/` tyto změny neobsahují.

## Připojení na oddělení

1. Připojte telefon k Wi-Fi oddělení a otevřete aplikaci dodanou správcem. Zkontrolujte zobrazenou adresu HTTPS včetně případného portu. Pokud nesouhlasí s údaji správce, nepřihlašujte se a požádejte o správnou verzi aplikace.
2. Klepněte na **Ověřit a připojit**. Přihlaste se osobním účtem a povolte oznámení Androidu. Pokud se připojení nezdaří, ověřte Wi-Fi a požádejte správce o kontrolu dostupnosti Centra a certifikátu.
3. Po přechodu ze starší verze bude potřeba znovu ověřit připojení a přihlásit se. Aplikace znovu kontroluje uloženou adresu i při spuštění služby na pozadí. Při novém připojení smaže místní relaci. Změna adresy nemocnice vyžaduje nové sestavení.

Otevřete aplikaci, zkontrolujte, odkud přivolání přišlo, a potvrďte ho. Telefon používá na pozadí samostatné spojení se stejnou relací. Oznámení Androidu obsahuje jen obecnou výzvu, bez jmen, místností a slov dítěte. Skutečné doručení závisí na spojení i nastavení telefonu.

### Když se Centrum neotevře

Pokud se zobrazí **Centrum není dostupné**, ověřte Wi-Fi oddělení a zvolte **Zkusit znovu**. Aplikace znovu otevře ověřenou adresu. Volba **Odhlásit** ukončí místní přihlášení i hlídání přivolání a vrátí vás k ověření adresy. Při výpadku používejte náhradní postup oddělení.

Po otevření aplikace dál hlídá přivolání Android. Až když přihlášená stránka Centra v popředí hlásí živé spojení a spuštěný zvuk, přebírá upozornění stránka. Telefon ji kontroluje každých 1,8 sekundy. Po přechodu na pozadí nebo při chybě stránky se systémová oznámení znovu zapnou. Pokud stránka přestane odpovídat, poslední potvrzení platí nejvýše 5 sekund. U staršího Centra bez této signalizace může přivolání zaznít dvakrát.

## Sestavení obou verzí pro správce

Obě edice mají stejný identifikátor `cz.hugo.centrum`. Na jednom telefonu se tedy při aktualizaci nahrazují. Vyberte jednu edici podle toho, jaké rozhraní personál potřebuje. Pro sestavení použijte celý repozitář. Obě edice používají společný skript `app/mobile/scripts/build.mjs`.

| Edice | Složka | Dřívější APK v repozitáři | Nová verze | Nový `versionCode` |
|---|---|---|---|---|
| Webové rozhraní pro počítač | `app/mobile` | 1.2, kód 3 | 1.3 | 6 |
| Rozhraní pro telefon | `app/mobile-v2` | 2.1, kód 5 | 2.2 | 7 |

Dřívější soubory pod `release/` mají povolené ladění. Pro nasazení je nepoužívejte. Před aktualizací správce ověří [návaznost čísel verzí](https://developer.android.com/studio/publish/versioning) a původního podpisu na všech spravovaných telefonech. Zjistěte nejvyšší vydaný kód pro tento balíček napříč oběma edicemi. Například po vydání kódu 7 už kód 6 nelze použít jako aktualizaci. Pro další vydání zvyšte kódy ve společné tabulce `VERZE` v `build.mjs` a upravte odpovídající testy i tento návod.

### Příprava

1. Na serveru nastavte `HUGO_MOBIL=1` a `HUGO_MOBIL_ORIGIN` na jedinou adresu HTTPS Centra s platným certifikátem. Použijte název DNS v ASCII nebo přesnou IPv4 a případný port 1 až 65535. Vynechte cestu, uživatelské údaje, dotaz i fragment. Port 443 se při porovnání vynechá. Místní smyčku nelze použít.
2. Připravte Node.js 22 nebo novější, JDK 21, Android SDK s platformou 36 a stabilní nástroje Build Tools včetně `aapt2`. Nastavte `JAVA_HOME` a `ANDROID_HOME`. Počítač pro vydání musí mít předem připravenou distribuci Gradle 9.4.1 pro místní spouštěč a závislosti projektu v mezipaměti. Spouštěč Gradle se při chybějící distribuci může pokusit o její stažení ještě před spuštěním úlohy. Samotná úloha běží s `--offline` a [vypnutým stahováním SDK](https://developer.android.com/studio/intro/update#download-with-gradle).
3. V čisté pracovní kopii připravte projekt z kořene repozitáře. Příklad pro PowerShell používá první edici. Pro druhou změňte první cestu na `app/mobile-v2`. Nahraďte ukázkovou adresu skutečnou adresou serveru. Do projektu nekopírujte přihlašovací údaje, soubor prostředí serveru ani podpisové klíče.

```powershell
Set-Location app/mobile
npm ci
$env:HUGO_MOBIL_ORIGIN = 'https://centrum.nemocnice.example:8443'
npm run android:sync
```

Zkontrolujte `android/app/hugo-deployment.gradle`. Adresa musí odpovídat adrese na serveru. Volby `HUGO_LOCAL_TEST` a `hugoCleartext` musí mít hodnotu `false`. Tato příprava sama nevydává APK. Při chybě příkazu zastavte postup a nepoužívejte starší výstup.

### Nepodepsaná APK k předání nemocnici

V téže složce spusťte následující příkazy. Číslo 5 je příklad. Nahraďte ho nejvyšším dříve vydaným kódem z evidence nemocnice. Při úplně první instalaci použijte 0. Bez proměnné `HUGO_ANDROID_LAST_VERSION_CODE` skript zná pouze historii v tomto repozitáři.

```powershell
$env:HUGO_ANDROID_LAST_VERSION_CODE = '5'
npm run apk:release
```

Příkaz znovu synchronizuje projekt, vyžaduje `HUGO_MOBIL_ORIGIN`, odmítne testovací přepínače a spustí `:app:assembleRelease`. Pro každý pokus vznikne nová složka. Úspěšný výpis uvádí adresu, ID balíčku, verzi a kód, otisk SHA-256 a na posledním řádku přesnou cestu ve tvaru `android/hugo-release-XXXXXX/outputs/apk/release/app-release-unsigned.apk`. Skript kontroluje jediný výstup, údaje v `output-metadata.json` a balíček, verzi a vypnuté ladění v manifestu pomocí [aapt2](https://developer.android.com/tools/aapt2). Pokud příkaz selže nebo údaje nesouhlasí, nic nepředávejte. Ve složkách `release/` nic nepřepisujte.

1. Předávejte pouze tuto nepodepsanou APK, její otisk a ověřené údaje o sestavení. Při předání znovu spočítejte SHA-256 příkazem `Get-FileHash -Algorithm SHA256 -LiteralPath 'cesta-k-nepodepsane-APK'` a porovnejte jej s výpisem. Soubor zatím neinstalujte.
2. Vlastní podpis zajistí nemocnice mimo tento projekt v řízeném prostředí. Po podpisu správce ověří výsledek pomocí [apksigner](https://developer.android.com/tools/apksigner) příkazem `apksigner verify --verbose --print-certs 'cesta-k-podepsane-APK'` a porovná certifikát se schválenou evidencí. Podepsaný soubor má jiný otisk. Uložte i tento nový otisk. Pokud původní instalace používá jiný podpis, aktualizaci zastavte a předejte správci zařízení. Aplikaci kvůli tomu sami neodinstalovávejte.
3. Před distribucí ověřte instalaci, aktualizaci a funkce na spravovaném telefonu podle seznamu níže. Změna adresy serveru vyžaduje nové sestavení a schválení.

### Ladění s HTTPS

Příkaz `npm run apk` zůstává určený pro vývoj. S nastavenou adresou HTTPS vytvoří ladicí APK se stejným ID balíčku a označením **(ladění)**. Používejte ji pouze na vývojovém zařízení. Výstup je `android/app/build/outputs/apk/debug/app-debug.apk`. [Ladicí sestavení Androidu](https://developer.android.com/build/building-cmdline) používá vývojový podpis. Nemocnici je k podpisu nepředávejte.

## Oddělená testovací síť

Pouze se smyšlenými údaji na testovacím zařízení lze použít `npm run apk -- --local-test`. Tento režim má ID `cz.hugo.centrum.test`, označení **(test)** a umožňuje HTTP jen pro místní IPv4 a místní smyčku. Samotné IP adrese doplní port 5173. V2 zpřístupní i hledání v testovací síti. Pro ověření generovaných souborů bez výroby APK použijte `npm run android:sync -- --local-test`. Tento režim nevytváří variantu pro vydání.

Pro vývoj v oddělené síti lze spustit Centrum s `HUGO_MOBIL=1`. Tento přepínač nezajišťuje HTTPS. Pro emulátor je možné použít `adb reverse tcp:5173 tcp:5173` a adresu `http://127.0.0.1:5173`.

## Kontroly před pilotním provozem

Ve složce `app` spusťte `node --test mobile-v2/tests/release.mjs`. Zkouška používá dočasné soubory a náhrady nástrojů Capacitor, Gradle a aapt2. Skutečné sestavení APK, podpis a přechod na novou verzi v telefonu zůstávají k ověření nemocnicí.

Ve složce `app` s nainstalovanými závislostmi, prohlížečem Chromium pro Playwright a JDK 21 spusťte `node --test --test-concurrency=1 mobile-v2/tests/trust.mjs mobile-v2/tests/android.mjs`. Zkouška v Javě ověří v obou edicích adresu, příjem přivolání a předání mezi telefonem a stránkou. Používá řízený čas a náhrady rozhraní Androidu včetně objektů JSON. Prohlížeč nahrazuje nativní most. Tyto kontroly neověří skutečnou hlasitost ani doručení na telefonu.

Na spravovaném telefonu vyzkoušejte první připojení i přechod ze starší verze, odmítnutí chybného certifikátu, přesměrování mimo Centrum, odhlášení a návrat po ztrátě Wi-Fi. Zkontrolujte, že běžné i naléhavé přivolání funguje v popředí, na pozadí i při zamčení. Vyzkoušejte zvuk, vibrace, režim Nerušit a úsporu baterie. V2 ověřte také s povoleným a zakázaným celoobrazovkovým oznámením.

Na oddělené zkušební síti se smyšlenými údaji vyzkoušejte v obou edicích také předání přivolání. Při prvních třech zkouškách ponechte samostatné spojení služby Androidu s Centrem v provozu.

1. Vyvolejte zkušební přivolání při načítání stránky a při vypnutém zvuku stránky. Ověřte, že systémové oznámení zůstane dostupné a při povolených vibracích se připomínka opakuje po 12 sekundách. Po obnovení živých dat a zvuku ověřte přivolání přímo na stránce.
2. S otevřeným přivoláním rychle přepněte aplikaci na pozadí a zpět. Zkuste i přechod na jinou stránku, zamčení telefonu a zastavení odpovědí stránky na déle než 5 sekund. Opožděná odpověď z předchozí obrazovky nesmí skrýt oznámení.
3. S technikem ověřte chybu načtení i ukončení procesu WebView. Při chybě musí být dostupná česká volba opakování a odhlášení. Nesmí se objevit technický výpis ani docházet k opakovaným restartům. Po odhlášení nesmí pokračovat hlídání předchozí relace.
4. Odpojte telefon od sítě při nevyřízeném přivolání. Po zjištění výpadku má být v oznámení **Připojuji se k centru**. Připomínka už přijatého přivolání má pokračovat. Nová přivolání mohou dorazit až po obnovení spojení. Po návratu sítě ověřte **Hlídám přivolání** a aktuální seznam.
5. Přepněte na jiný zkušební účet bez přístupu k původnímu oddělení. Staré přivolání, vibrace i prosba ve druhé edici musí zmizet. Opožděná událost je nesmí obnovit. Vyzkoušejte nové přivolání na druhém účtu.
6. S technikem nasimulujte připojení bez úvodního seznamu přivolání, pouze s pravidelnými signály spojení nebo s chybnou položkou v seznamu. Telefon má dál ukazovat **Připojuji se k centru** a zkusit spojení znovu. Dříve přijaté přivolání stejného účtu zůstane aktivní. Poté odešlete platný prázdný seznam. Ověřte **Hlídám přivolání** a ukončení původní připomínky.

Ověřte skrytí údajů v přehledu posledních aplikací a při pořizování snímku. Obě verze používají [ochranu okna Androidu](https://developer.android.com/security/fraud-prevention/activities). Zkontrolujte také, že se relace neobnoví ze zálohy ani přenosem na jiný telefon. Manifest vypíná zálohování a explicitní [pravidla pro přenos dat](https://developer.android.com/identity/data/autobackup) vylučují soukromá data aplikace. Chování konkrétního výrobce ověřte na používaném zařízení.
