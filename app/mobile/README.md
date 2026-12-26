# Hugo AI pro Android

Mobilní aplikace pro sestry. Centrum běží na počítači oddělení, telefon zobrazuje stejné přihlášení a živé údaje. Přístup k oddělením a oprávnění kontroluje server.

## Instalace na testovací telefon

1. [HUGO Centrum 1.2 (.apk)](release/HUGO-Centrum-1.2.apk) je starší sestavení pro Android 8 a novější. Aktuální připojovací obrazovku obsahuje až nové sestavení ze zdrojů. V nemocnici použijte aplikaci podepsanou a distribuovanou správcem.
2. Otevřete stažený soubor. Pokud Android instalaci zablokuje, v zobrazeném nastavení povolte **Instalovat neznámé aplikace** pro prohlížeč nebo správce souborů, ze kterého APK otevíráte. Vraťte se k souboru a potvrďte **Instalovat**. Po instalaci můžete povolení zase vypnout.
3. Připojte telefon k síti oddělení a pokračujte podle pokynů pro první připojení níže.

## Sestavení APK

Použijte Node.js 22+, JDK 21 a Android SDK s platformou API 36. Nastavte `JAVA_HOME` a `ANDROID_HOME`. Na Windows skript najde SDK také v běžné složce `%LOCALAPPDATA%\Android\Sdk`.

```powershell
cd app/mobile
npm ci
npm run apk
```

Debug APK najdete v `android/app/build/outputs/apk/debug/app-debug.apk`. Pro instalaci na připojený testovací telefon se zapnutým laděním USB použijte:

```powershell
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

APK je určené pro Android 8 a novější. Složku `android/` generuje Capacitor. Nativní zdroje se při každém sestavení berou z `native/`.

## První připojení

1. Vyžádejte si od správce adresu HTTPS v síti oddělení. Aplikační API zůstává za stejnou adresou a používá stávající přihlášení.
2. Otevřete aplikaci, zadejte adresu bez cesty a přihlašovacích údajů a stiskněte **Ověřit a připojit**. V provozu používejte HTTPS. V důvěryhodné testovací síti stačí místní IPv4, například `192.168.1.50`. Aplikace doplní `http://` a port `5173`. U celé adresy respektuje zadaný protokol i port.
3. Přihlaste se účtem sestry a povolte oznámení v Androidu.
4. Adresu lze změnit tlačítkem **Změnit adresu** při chybě spojení nebo po stisku systémového tlačítka Zpět na úvodní stránce.

Pro místní test na oddělené síti se smyšlenými údaji zapněte `HUGO_MOBIL=1` v `app/.env` a restartujte Centrum. Tento přepínač nezajišťuje HTTPS. Pro lokální vývoj s emulátorem lze použít `adb reverse tcp:5173 tcp:5173` a adresu `http://127.0.0.1:5173` se spuštěným `npm run dev` v `app/`.

Po neúspěšném ověření zkontrolujte adresu a Wi-Fi oddělení a zkuste se připojit znovu. Protokol HTTPS se při opakování zachová. Úpravy úvodní obrazovky jsou ve zdrojích `www/` a vyžadují nové sestavení aplikace. Dříve vydaný soubor APK se tím nezmění.

## Přivolání a vyšetření

Po přihlášení sleduje Android přivolání přes jedno spojení s centrem. Na pozadí přivolání zavibruje a zobrazí oznámení. Oznámení obsahuje pouze výzvu k otevření HUGO Centra. **Jdu tam** se potvrzuje v aplikaci. Běžná prosba dítěte má vlastní kartu. Naléhavá a eskalovaná prosba se chová jako přivolání.

Během otevřeného vyšetření obrazovka zůstane rozsvícená. Po ukončení vyšetření nebo odložení aplikace zase platí obvyklý čas zhasnutí displeje.

Přivolání na pozadí vyžaduje platnou relaci, spojení se serverem a povolená oznámení. Režim Nerušit a vynucené ukončení aplikace řídí Android.
