# Hugo AI pro Android

První verze otevírá přihlášení a obrazovky Centra pro počítač. [Druhá verze](../mobile-v2/README.md) otevírá rozhraní pro telefon. Obě aplikace se sestavují pro jednu adresu dané nemocnice. Dříve vydaná APK ve složkách `release/` tyto změny neobsahují.

## Připojení na oddělení

1. Připojte telefon k Wi-Fi oddělení a otevřete aplikaci dodanou správcem. Zkontrolujte zobrazenou adresu HTTPS včetně případného portu. Pokud nesouhlasí s údaji správce, nepřihlašujte se a požádejte o správnou verzi aplikace.
2. Klepněte na **Ověřit a připojit**. Přihlaste se osobním účtem a povolte oznámení Androidu. Pokud se připojení nezdaří, ověřte Wi-Fi a požádejte správce o kontrolu dostupnosti Centra a certifikátu.
3. Po přechodu ze starší verze bude potřeba znovu ověřit připojení a přihlásit se. Aplikace znovu kontroluje uloženou adresu i při spuštění služby na pozadí. Při novém připojení smaže místní relaci. Změna adresy nemocnice vyžaduje nové sestavení.

Otevřete aplikaci, zkontrolujte, odkud přivolání přišlo, a potvrďte ho. Telefon používá na pozadí samostatné spojení se stejnou relací. Oznámení Androidu obsahuje jen obecnou výzvu, bez jmen, místností a slov dítěte. Skutečné doručení závisí na spojení i nastavení telefonu.

## Sestavení obou verzí pro správce

Použijte Node.js 22+, JDK 21, Android SDK s platformou API 36 a proměnné prostředí `JAVA_HOME` a `ANDROID_HOME`. Následující příkazy jsou pro PowerShell. Pro druhou verzi změňte první cestu na `app/mobile-v2`.

1. Na serveru nastavte `HUGO_MOBIL=1` a `HUGO_MOBIL_ORIGIN` na jedinou adresu HTTPS obsluhovanou nemocničním serverem s platným certifikátem. Použijte jméno DNS v ASCII nebo přesnou IPv4 a případný port 1 až 65535. Vynechte cestu, uživatelské údaje, dotaz i fragment. Port 443 se při porovnání vynechá. Přístup přes místní smyčku je pro provozní adresu zakázaný.
2. Stejnou veřejnou adresu nastavte v prostředí sestavení. Příklad nahraďte skutečnou adresou. Nedávejte do sestavení soubor s tajnými údaji serveru.

```powershell
Set-Location app/mobile
npm ci
$env:HUGO_MOBIL_ORIGIN = 'https://centrum.nemocnice.example:8443'
npm run android:sync
```

3. Ověřte v `android/app/hugo-deployment.gradle` adresu, vypnuté HTTP i vypnutý testovací režim. Složka `android/` je generovaná. Po změně zdrojů `native/`, `www/` nebo prostředí zopakujte synchronizaci. Při chybě sestavení zastavte a nepoužívejte dříve vygenerovaný projekt.
4. Pro vydání použijte úlohu Gradle pro sestavení bez ladění. Zkontrolujte výstup v `android/app/build/outputs/apk/release/`. Verze 1 a 2 používají stejné ID `cz.hugo.centrum`. Před aktualizací správce ověří návaznost podpisu a vyšší číslo verze v příslušném `scripts/android.mjs`.

```powershell
Set-Location android
.\gradlew.bat --init-script hugo.init.gradle -Pandroid.newDsl=false -Pandroid.builtInKotlin=false :app:assembleRelease
```

5. Předejte sestavení ke schválenému podpisu a distribuci nemocnice. Příkaz `npm run apk` slouží jen k ladění. Vytvoří `android/app/build/outputs/apk/debug/app-debug.apk` a nepřepisuje soubory pod `release/`.

## Oddělená testovací síť

Pouze se smyšlenými údaji na testovacím zařízení lze použít `npm run apk -- --local-test`. Tento režim má ID `cz.hugo.centrum.test`, označení **(test)** a umožňuje HTTP jen pro místní IPv4 a místní smyčku. Samotné IP adrese doplní port 5173. V2 zpřístupní i hledání v testovací síti. Pro ověření generovaných souborů bez výroby APK použijte `npm run android:sync -- --local-test`. Tento režim nevytváří variantu pro vydání.

Pro vývoj v oddělené síti lze spustit Centrum s `HUGO_MOBIL=1`. Tento přepínač nezajišťuje HTTPS. Pro emulátor je možné použít `adb reverse tcp:5173 tcp:5173` a adresu `http://127.0.0.1:5173`.

## Kontroly před pilotním provozem

Ve složce `app` s nainstalovanými závislostmi, prohlížečem Chromium pro Playwright a JDK 21 spusťte `node --test --test-concurrency=1 mobile-v2/tests/trust.mjs mobile-v2/tests/android.mjs`. Java testuje skutečné rozhodování o adrese s náhradou rozhraní Androidu. Prohlížeč nahrazuje nativní most.

Na spravovaném telefonu vyzkoušejte první připojení i přechod ze starší verze, odmítnutí chybného certifikátu, přesměrování mimo Centrum, odhlášení a návrat po ztrátě Wi-Fi. Zkontrolujte, že běžné i naléhavé přivolání funguje v popředí, na pozadí i při zamčení. Vyzkoušejte zvuk, vibrace, režim Nerušit a úsporu baterie. V2 ověřte také s povoleným a zakázaným celoobrazovkovým oznámením.

Ověřte skrytí údajů v přehledu posledních aplikací a při pořizování snímku. Obě verze používají [ochranu okna Androidu](https://developer.android.com/security/fraud-prevention/activities). Zkontrolujte také, že se relace neobnoví ze zálohy ani přenosem na jiný telefon. Manifest vypíná zálohování a explicitní [pravidla pro přenos dat](https://developer.android.com/identity/data/autobackup) vylučují soukromá data aplikace. Chování konkrétního výrobce ověřte na používaném zařízení.
