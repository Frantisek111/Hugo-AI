# HUGO Centrum pro Android (verze 2.1)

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

V provozu zadejte adresu HTTPS od správce bez cesty a přihlašovacích údajů. Hledání v místní síti a uložené adresy HTTP jsou pod volbou **Testovací síť**. Samotné místní IP adrese aplikace doplní nešifrované HTTP a port 5173. Tyto možnosti používejte jen se smyšlenými údaji. U plné adresy aplikace zachová protokol a port i při dalším pokusu. Změny v `www/` vyžadují nové sestavení APK, změny ve `web/` se nasazují na počítač s Centrem.

Ve složce `app` po instalaci závislostí Centra a prohlížeče Chromium pro Playwright spusťte `node --test mobile-v2/tests/android.mjs`. Proměnná `CHROMIUM` může obsahovat cestu k místnímu Chromiu. Testy spustí Vite na `127.0.0.1:5293`, napodobí nativní most obou aplikací a použijí smyšlené údaje ve webovém rozhraní v2. Volitelná proměnná `SNIMKY` určuje složku pro snímky obrazovky. Hledání přes Wi-Fi a oznámení je potřeba ověřit na zařízení.

## Co je nové oproti verzi 1

**Rozhraní pro telefon místo zmenšeného počítače.** Verze 1 otevírala počítačové rozhraní: tabulka zařízení se posouvala do strany,
akce byly useknuté a texty radily klávesové zkratky. Teď:

- **Oddělení**: děti s medvídkem nahoře (jméno a věk, medvídek, místnost, krok vyšetření, strach), pod nimi volní medvídci s tlačítkem *Vydat*, nakonec nedostupní.
  Každého medvídka představuje **kruh v barvě jeho LED**: zelený online, šedý přerušovaný offline, červený při chybě; když medvídek mluví, kruh oběhne světlo jako na skutečném plyšákovi.
- **Přivolání** přes celou obrazovku: medvídek, místnost, dítě, jak dlouho čeká, co dítě řeklo. **Jdu tam** je dole pod palcem a 0,8 s se „nabíjí“, aby přivolání, které se objeví uprostřed práce, nikoho neposlalo omylem. Na zamčené obrazovce se potvrdí PINem. Víc přivolání naráz: přepínání mezi nimi.
- **Prosby dětí** (deka, pití) jako jantarový pruh s *Vyřizuji*, „jde Novotná“ jako tenký zelený pruh s *Vyřešeno*.
- **Medvídek**: vyšetření jako svislý seznam kroků s časy, **Další krok** vždy dole; při vpichu se kruh medvídka změní v **dýchací kruh** (nádech, výdech). Strach před a po, předání (kopírovat, vyžádat znovu), zpráva dítěti, jazyk, hlasitost, *Najít*, *Vrátit* s potvrzením. Během vyšetření displej nezhasne.
- **Přepis** jako konverzace: dítě vlevo, Hugo vpravo, překlad pod větou, důležité věty s pruhem, prosby jantarově.
- **Já**: PIN pro rychlé odemknutí, zamknout teď, stav oznámení Androidu, vyzkoušet zvuk, vzhled (podle telefonu / světlý / tmavý na noční službu), změna centra, odhlášení.
- Zámek po 15 minutách s velkou **číselnou klávesnicí** pro PIN.

**Vzhled** podle loga max: pixelové srdce, krémové plochy, švestkový inkoust, fialová pro akce (sytější odstín než logo, ať má bílý text kontrast přes 6:1). Písmo **Atkinson Hyperlegible Next** (přibalené offline, licence OFL v `web/fonts/OFL.txt`) je navržené pro čitelnost na první pohled: 1/l/I a 0/O se nepletou. Barva nese jen význam: červená přivolání, jantarová prosba, zelená „jdu tam“ a živý medvídek. Tmavý vzhled pro noční služby, respektuje omezení pohybu.

**Android:**

- **Najít centrum v síti**: telefon se zeptá stejně jako medvídci (UDP `HUGO_DISCOVER` na 47800) a nabídne nalezená centra. Bez psaní IP adresy. Adresa se dá zadat i krátce (`192.168.1.50`, port 5173 se doplní) a poslední tři centra jsou na jedno klepnutí. Centrum si jen zapíše řádek „Medvídek 02:48:55:47:4D:41 hledá aplikaci“, nic se nepáruje.
- **Oznámení**: v telefonu je vidět medvídek a místnost („Bruno, Odběrová 2 volá sestru“), na zamčeném displeji jen obecná výzva. Naléhavé přivolání zvoní jako budík a rozsvítí displej přes celou obrazovku. Nový kanál **Prosba dítěte** (bez poplachu): dřív prosby na pozadí nepřišly vůbec. Trvalé oznámení ukazuje, jestli je telefon s centrem spojený.
- **Most do stránky** (`window.HugoAndroid`): displej, hlídání přivolání hned po přihlášení (dřív až po kontrole cookie každých 1,8 s), barvy systémových lišt podle tématu, odezva pod prstem, stav a nastavení oznámení, změna centra.
- Chyba spojení jako vlastní stránka ve vzhledu aplikace (*Zkusit znovu*, *Změnit adresu*) místo systémového dialogu.
- **Adaptivní ikona** s pixelovým srdcem (plus jednobarevná pro tematické ikony Androidu 13+), stejná ikona oznámení a úvodní obrazovka Androidu 12+. Téma DayNight, takže WebView pozná tmavý režim telefonu.
- Starší centrum bez složky `mobile-v2` nevadí: aplikace to pozná a otevře počítačové rozhraní jako verze 1.

**Opravené chyby z verze 1:**

1. **Tlačítko Zpět na Androidu 16**: aplikace cílí na API 36, kde systém přestává volat `onBackPressed()` (predictive back). Zpět by nefungovalo. Teď `OnBackInvokedCallback` a Zpět postupně zavře list, vrátí obrazovku a nakonec dá aplikaci na pozadí.
2. **Klávesnice zakrývala pole**: odsazení okna počítalo jen se systémovými lištami, ne s klávesnicí. Na Androidu 15+ (vždy přes celou obrazovku) by klávesnice překryla přihlášení i zprávu dítěti.
3. **Zvuk přivolání v popředí** čekal na první klepnutí do stránky. Teď WebView přehrávání bez gesta dovolí.
4. Otočení telefonu načítalo stránku znovu (ztráta rozepsaného textu).

## Když telefon Centrum nevidí

Zkontrolujte Wi-Fi oddělení a adresu včetně protokolu a portu. Adresu změníte na přihlašovací obrazovce v řádku **Centrum**, při chybě spojení nebo v záložce **Já**. Pokud spojení dál selhává, požádejte správce o ověření dostupnosti Centra a certifikátu pro danou adresu.

Pouze při vývoji v oddělené síti se smyšlenými údaji lze nastavit `HUGO_MOBIL=1` v `app/.env` a restartovat Centrum. Vývojový server pak poslouchá na síťových rozhraních na portu 5173. Tento přepínač nezajišťuje HTTPS. Vyhledání Centra pod volbou **Testovací síť** používá UDP 47800.

## Sestavení APK

Stejně jako verze 1: Node.js 22+, JDK 21, Android SDK s platformou API 36 (`ANDROID_HOME`, nebo `%LOCALAPPDATA%\Android\Sdk`).

```powershell
cd app/mobile-v2
npm ci
npm run apk
```

Příkaz vytvoří testovací APK podepsané ladicím klíčem a přepíše `release/HUGO-Centrum-2.1.apk`. Pro kontrolu souborů bez sestavení APK použijte `npm run android:sync`. Dříve vydaný soubor APK neobsahuje aktuální změny v `www/`.

## Nasazení

1. Správce zpřístupní Centrum v síti oddělení přes HTTPS. Na stejné adrese ověří přihlášení, mobilní rozhraní `/mobile-v2/web/` i živé spojení.
2. Na telefonu použijte vydání podepsané a distribuované správcem nemocnice. Zadejte adresu HTTPS od správce, přihlaste se a povolte oznámení.
3. Na skutečném zařízení se smyšlenými údaji vyzkoušejte běžné i naléhavé přivolání při otevřené aplikaci, na pozadí a při zamčení. Zkontrolujte zvuk, vibrace, zobrazení bez údajů dítěte a návrat po ztrátě Wi-Fi. Ověřte nastavení celoobrazovkových oznámení, režimu Nerušit a úspory baterie.

Správa (uživatelé, párování, firmware, IRIS, Profil pro Huga) zůstává záměrně jen na počítači.
