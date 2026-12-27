# HUGO Centrum pro Android (verze 2.2)

Kopie aplikace z `app/mobile` předělaná pro telefon. Sestra má v kapse pager a ovladač medvídků: přivolání přes celou
obrazovku, medvídky oddělení, vyšetření krok za krokem, předání a přepis. První verze v `app/mobile` dál otevírá webové rozhraní Centra pro počítač.

Verze 2 má dvě části:

| Složka | Co to je |
|---|---|
| `web/` | **mobilní rozhraní** (React). Servíruje ho stejné HUGO Centrum na adrese `/mobile-v2/web/`, takže API, přihlášení a živá data jsou totožná s počítačem. Logiku nepřepisuje: bere `@client/api`, `@client/hooks/useLive`, `@client/ucty/ucet`, `@client/alerts/privolani`, `@client/vysetreni/*`. |
| `native/`, `www/`, `scripts/` | **aplikace pro Android** (Capacitor + vlastní Java). Úvodní obrazovka, okno s centrem, hlídání přivolání na pozadí. |

## Vyzkoušet bez telefonu

Centrum (`npm run dev` ve složce `app`) mobilní rozhraní servíruje samo, nic dalšího není potřeba:

<http://localhost:5173/mobile-v2/web/>

V prohlížeči přepněte na zobrazení telefonu (F12 a ikona telefonu). Funguje vše kromě nativních věcí (vibrace, displej, oznámení Androidu).
Kontrola typů: `npx tsc -p mobile-v2/web/tsconfig.json` ve složce `app`.

## Vydání k návštěvě

1. Na obrazovce **Oddělení** zvolte **Vydat k návštěvě** nebo **Vydat** u volného medvídka. Při výběru z více oddělení zkontrolujte oddělení i místnost.
2. Vyhledejte dítě podle jména, klidně bez diakritiky. Čekající návštěvy patří vždy oddělení vybraného medvídka. U dítěte, které už má návštěvu, použijte řádek **Čekající návštěva**, i když ho vidíte také v nemocničním systému. Zachováte tím pozvánku rodiče, přípravu i vazbu na pacienta.
3. Zkontrolujte dítě, vyšetření, jazyk a případný statečný plán. Pod **Připravené kroky** uvidíte, co už dítě zná. Upravte místnost a volbu **Začít hned**, potom stiskněte **Vydat**. Přípravu najdete také v detailu medvídka.

Pokud se seznam nenačte, použijte **Obnovit**. Pro dítě bez návštěvy zůstává k dispozici ruční zadání. Při výpadku spojení formulář počká na návrat živých dat. Při změně oddělení vybíráte dítě znovu. Zamčení obrazovky rozpracovaný výběr odstraní.

## Ověření připojení

Vydání nemocnice zobrazí jedinou povolenou adresu HTTPS podle `HUGO_MOBIL_ORIGIN`. Porovnejte ji s údaji od správce a klepněte na **Ověřit a připojit**. Po přechodu ze starší instalace je třeba se znovu přihlásit. V záložce **Já** volba **Odhlásit a obnovit připojení** ukončí přihlášení a vrátí vás k ověření adresy.

Hledání v místní síti, ruční zadání místní IP adresy a dříve použitá testovací připojení jsou dostupná jen v aplikaci označené **(test)**. Změny v `www/` vyžadují nové sestavení APK, změny ve `web/` se nasazují s Centrem.

Ve složce `app` po instalaci závislostí Centra a prohlížeče Chromium pro Playwright spusťte `node --test mobile-v2/tests/android.mjs`. Proměnná `CHROMIUM` může obsahovat cestu k místnímu Chromiu. Testy spustí Vite na `127.0.0.1:5293`, napodobí nativní rozhraní obou aplikací a použijí smyšlené údaje ve webovém rozhraní v2. Pokud je port obsazený, zadejte volný místní port stejným způsobem jako [při zkoušce Centra](../README.md#11-vývoj-a-testy), například `$env:HUGO_E2E_PORT = '52000'` v PowerShellu. Obě sady zkoušek spouštějte postupně. Volitelná proměnná `SNIMKY` určuje složku pro snímky obrazovky. Hledání přes Wi-Fi a oznámení je potřeba ověřit na zařízení.

## Co je nové oproti verzi 1

**Rozhraní pro telefon místo zmenšeného počítače.** Verze 1 otevírala počítačové rozhraní: tabulka zařízení se posouvala do strany,
akce byly useknuté a texty radily klávesové zkratky. Teď:

- **Oddělení**: děti s medvídkem nahoře (jméno a věk, medvídek, místnost, krok vyšetření, strach), pod nimi volní medvídci s tlačítkem *Vydat*, nakonec nedostupní.
  Každého medvídka představuje **kruh v barvě jeho LED**: zelený při připojení, šedý přerušovaný při odpojení, červený při chybě; když medvídek mluví, kruh oběhne světlo jako na skutečném plyšákovi.
- **Přivolání** se zobrazí přes celou obrazovku. V aplikaci nejprve zkontrolujte, odkud přišlo. U dítěte na oddělení podržte **Jdu tam** po dobu 0,8 sekundy. Při zamčení potvrďte přivolání PINem nebo heslem. Mezi více přivoláními můžete přepínat.
- **Prosby dětí** (deka, pití) jako jantarový pruh s *Vyřizuji*, „jde Novotná“ jako tenký zelený pruh s *Vyřešeno*.
- **Medvídek**: vyšetření jako svislý seznam kroků s časy, **Další krok** vždy dole; při vpichu se kruh medvídka změní v **dýchací kruh** (nádech, výdech). Strach před a po, předání (kopírovat, vyžádat znovu), zpráva dítěti, jazyk, hlasitost, *Najít*, *Vrátit* s potvrzením. Během vyšetření displej nezhasne.
- **Přepis** jako konverzace: dítě vlevo, Hugo vpravo, překlad pod větou, důležité věty s pruhem, prosby jantarově.
- **Já**: PIN pro rychlé odemknutí, zamknout teď, stav oznámení Androidu, vyzkoušet zvuk, vzhled (podle telefonu / světlý / tmavý na noční službu), obnova připojení, odhlášení.
- Zámek po 15 minutách s velkou **číselnou klávesnicí** pro PIN.

**Vzhled** podle loga max: pixelové srdce, krémové plochy, švestkový inkoust, fialová pro akce (sytější odstín než logo, ať má bílý text kontrast přes 6:1). Písmo **Atkinson Hyperlegible Next** (přibalené offline, licence OFL v `web/fonts/OFL.txt`) je navržené pro čitelnost na první pohled: 1/l/I a 0/O se nepletou. Barva nese jen význam: červená přivolání, jantarová prosba, zelená „jdu tam“ a živý medvídek. Tmavý vzhled pro noční služby, respektuje omezení pohybu.

**Android:**

- **Najít centrum v síti** je jen v testovací aplikaci. Telefon využívá UDP `HUGO_DISCOVER` na portu 47800 a nabídne místní adresy ověřené na portu 5173.
- **Oznámení Androidu** obsahují obecné výzvy. Jména, názvy zařízení, místnosti ani slova dítěte v nich nejsou. Naléhavé přivolání používá samostatný kanál, zvuk budíku a při dostupném oprávnění celoobrazovkové oznámení. Mírné prosby mají vlastní kanál **Prosba dítěte**.
- **Most do stránky** (`window.HugoAndroid`): displej, hlídání přivolání hned po přihlášení (dřív až po kontrole cookie každých 1,8 s), barvy systémových lišt podle tématu, odezva pod prstem, stav a nastavení oznámení, návrat k ověření připojení.
- Při chybě spojení zvolte **Zkusit znovu** nebo **Odhlásit z telefonu a obnovit připojení**. Když se ukončí proces WebView, nabídne telefon **Zkusit znovu** a **Odhlásit** i bez funkční stránky. Po odhlášení je třeba znovu ověřit adresu. Během výpadku postupujte podle pravidel oddělení.
- **Adaptivní ikona** s pixelovým srdcem (plus jednobarevná pro tematické ikony Androidu 13+), stejná ikona oznámení a úvodní obrazovka Androidu 12+. Téma DayNight, takže WebView pozná tmavý režim telefonu.
- Starší centrum bez složky `mobile-v2` nevadí: aplikace to pozná a otevře počítačové rozhraní jako verze 1.

**Opravené chyby z verze 1:**

1. **Tlačítko Zpět na Androidu 16**: aplikace cílí na API 36, kde systém přestává volat `onBackPressed()` (predictive back). Zpět by nefungovalo. Teď `OnBackInvokedCallback` a Zpět postupně zavře list, vrátí obrazovku a nakonec dá aplikaci na pozadí.
2. **Klávesnice zakrývala pole**: odsazení okna počítalo jen se systémovými lištami, ne s klávesnicí. Na Androidu 15+ (vždy přes celou obrazovku) by klávesnice překryla přihlášení i zprávu dítěti.
3. **Zvuk přivolání v popředí** čekal na první klepnutí do stránky. Teď WebView přehrávání bez gesta dovolí.
4. Otočení telefonu načítalo stránku znovu (ztráta rozepsaného textu).

## Sestavení a nasazení

Použijte celý repozitář a [společný postup přípravy a předání obou edic](../mobile/README.md#sestavení-obou-verzí-pro-správce). V kořeni zvolte složku `app/mobile-v2`. Po přípravě závislostí, JDK 21, Android SDK 36 a místní mezipaměti Gradle zadejte v PowerShellu skutečnou adresu serveru a poslední kód z evidence nemocnice. Uvedené hodnoty jsou příklady.

```powershell
$env:HUGO_MOBIL_ORIGIN = 'https://centrum.nemocnice.example:8443'
$env:HUGO_ANDROID_LAST_VERSION_CODE = '5'
npm run android:sync
npm run apk:release
```

Tato edice používá verzi 2.2 a kód 7. Obě edice mají stejné ID `cz.hugo.centrum`. Při aktualizaci musí být nový kód vyšší než všechny dříve nasazené kódy tohoto balíčku a musí navazovat podpis. Dřívější `release/HUGO-Centrum-2.1.apk` má kód 5 a zapnuté ladění. Pro nasazení ho nepoužívejte.

Úspěšný příkaz vypíše SHA-256 a cestu k nepodepsané APK `android/hugo-release-XXXXXX/outputs/apk/release/app-release-unsigned.apk`. Ověřte údaje a soubor předejte k podpisu nemocnici podle společného postupu. Při chybě nic nepředávejte. Příkaz `npm run apk` vytváří ladicí verzi pro vývoj. Jen v oddělené testovací síti se smyšlenými údaji použijte `npm run apk -- --local-test`. Testovací aplikace má ID `cz.hugo.centrum.test` a označení **(test)**.

Zkouška `node --test mobile-v2/tests/release.mjs` ze složky `app` ověřuje obě edice pomocí náhrad nástrojů. Skutečné sestavení, podpis a aktualizaci na telefonu je nutné ověřit zvlášť.

### Přivolání při výpadku stránky

Android přenechá přivolání a prosby viditelné stránce až po ověření přihlášení, adresy Centra, živých dat a spuštěného zvuku. Kontrola probíhá každých 1,8 sekundy i při použití počítačového rozhraní. Bez potvrzení do 5 sekund se obnoví systémová oznámení. Spojení služby Androidu musí být dál funkční. Zapnutý displej při vyšetření sám o sobě připravenost přivolání nepotvrzuje.

Při výpadku spojení telefonu s Centrem se objeví **Připojuji se k centru**. Hlášení **Hlídám přivolání** se vrátí až po přijetí platného seznamu přivolání. Připomínka již přijatého přivolání může pokračovat, ale nová přivolání mohou přijít až po obnovení spojení. Při změně účtu ověřte, že zmizí i staré připomínky a prosby.

V obou rozhraních ověřte i mírnou prosbu a naléhavé přivolání při načítání, po návratu z pozadí a při výpadku stránky. Na zamčeném telefonu smí být pouze obecná výzva. Při vyšetření ověřte také chování displeje nezávisle na tom, která část aplikace právě upozorňuje personál.

Před pilotním provozem ověřte na stejné adrese přihlášení, mobilní rozhraní `/mobile-v2/web/`, živé spojení a [kontroly na skutečném zařízení](../mobile/README.md#kontroly-před-pilotním-provozem). Správa uživatelů, párování, firmware, IRIS a Profil pro Huga zůstávají na počítači.
