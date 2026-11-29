# HUGO Centrum pro Android (verze 2.1)

Kopie aplikace z `app/mobile` předělaná pro telefon. Sestra má v kapse pager a ovladač medvídků: přivolání přes celou
obrazovku, medvídky oddělení, vyšetření krok za krokem, předání a přepis. Původní `app/mobile` zůstává beze změny.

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

## Když telefon centrum nevidí

Nejčastější příčina: centrum poslouchá jen na tomto počítači. Na počítači s HUGO Centrem:

1. Do `app/.env` přidejte řádek `HUGO_MOBIL=1` a centrum restartujte (zavřít okno `npm run dev` / `start.bat` a spustit znovu).
   Poznáte to v `netstat -ano | findstr :5173`: musí tam být `0.0.0.0:5173`, ne `127.0.0.1:5173`.
2. Ve firewallu povolte port pro telefony (příkazový řádek jako správce):
   `netsh advfirewall firewall add rule name="HUGO Centrum telefony" dir=in action=allow protocol=TCP localport=5173`
   (hledání v síti používá UDP 47800, stejně jako medvídci, viz hlavní README).
3. Telefon musí být ve stejné Wi-Fi jako počítač, ne na mobilních datech.

Aplikace to rozliší: když centrum v síti najde, ale nepustí ho dovnitř, napíše jeho IP adresu a co přesně zapnout.
Adresu centra jde kdykoli změnit na přihlašovací obrazovce (řádek **Centrum**, *Změnit*), na obrazovce chyby spojení a v záložce **Já**.

## Sestavení APK

Stejně jako verze 1: Node.js 22+, JDK 21, Android SDK s platformou API 36 (`ANDROID_HOME`, nebo `%LOCALAPPDATA%\Android\Sdk`).

```powershell
cd app/mobile-v2
npm ci
npm run apk
```

APK se zkopíruje do `release/HUGO-Centrum-2.1.apk` (verze 2.1, kód 5, tedy novější než dřívější verze 2.0). Je podepsané ladicím klíčem tohoto počítače, takže
verzi 1 nepřepíše: verzi 1 nejdřív odinstalujte. Do provozu patří podepsané vydání (release) s klíčem nemocnice.

## Nasazení

1. Na počítač s HUGO Centrem zkopírujte složku `app/mobile-v2` (stačí `web/`). Centrum ji servíruje samo, restart není nutný.
2. `HUGO_MOBIL=1` v `app/.env` jako ve verzi 1 (centrum je pak dostupné v síti oddělení), restart centra.
3. Na telefonu: nainstalovat APK, **Najít centrum v síti**, přihlásit se, povolit oznámení.
   Na Androidu 14+ v nastavení aplikace povolte **Celoobrazovková oznámení**, ať naléhavé přivolání rozsvítí displej.

Správa (uživatelé, párování, firmware, IRIS, Profil pro Huga) zůstává záměrně jen na počítači.
