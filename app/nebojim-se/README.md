# HUGO – Nebojím se

Aplikace pro Android, která dítě (4–10 let) a rodiče **předem** provede odběrem krve, EKG nebo ultrazvukem.
Odpověď na výzvu 05 Hack jak Brno „Nebojím se výkonu“ (FN Brno, Dětská nemocnice).

Patří k systému HUGO: medvídek HUGO provází dítě v nemocnici, HUGO Centrum (`app/`) je server a aplikace sester.
Tahle aplikace je pro doma a pro rodiče během návštěvy.

| Režim | Co umí |
|---|---|
| **Dítě** (výchozí, sdílený telefon) | Cesta se zastávkami pro každý krok vyšetření. Lekce: co se stane → co uvidíš/uslyšíš/ucítíš → hra nanečisto → otázka → nálepka. Na konci „Můj statečný plán“. Vše offline, texty čte Hugo nahlas. |
| **Rodič** (podržet „Pro rodiče“ 2 s) | Příprava dospělými slovy a tipy „Jak pomoct“, seznam před návštěvou. Živé zprávy z návštěvy (krok, co dělá Hugo, strach před → po, plán, prosby). Připojení QR kódem nebo kódem ze 6 znaků. |

Rodič **nikdy nevidí přepis rozhovoru** dítěte s Hugem. Žádné účty, analytika ani sledování; data zůstávají v telefonu
(„Smazat vše“ v Připojení → Nastavení). Do centra jde jen plán a dokončené kroky, a jen po připojení k návštěvě.

Texty o vyšetřeních jsou v [`src/content/procedures.ts`](src/content/procedures.ts). **Před skutečným použitím je musí zkontrolovat
sestry FN Brno** (viz [`src/content/README.md`](src/content/README.md)).

## Nastavení na Windows

1. **Node.js 22+**
2. **JDK 17 nebo 21** (např. Temurin). Nastavte `JAVA_HOME`.
3. **Android SDK** s platformou API 36 a build-tools (Android Studio, nebo samotné command-line tools).
   Nastavte `ANDROID_HOME` (obvykle `%LOCALAPPDATA%\Android\Sdk`) a přidejte `platform-tools` do `PATH` (kvůli `adb`).
   NDK a CMake si Gradle stáhne sám při prvním sestavení.

```powershell
cd app\nebojim-se
npm ci
```

## Spuštění

```powershell
npm run mock       # zkušební HUGO Centrum na portu 8790, kód DEMO42
npm run android    # vývojová verze na připojeném telefonu / emulátoru
```

**QR kód pro rodiče:** v prohlížeči na počítači otevřete `http://localhost:8790/qr` (adresu vypíše `npm run mock`).
Stránka napodobuje tlačítko „Pozvat rodiče“ z aplikace sester: QR s adresou centra v síti a kódem `DEMO42`.
V aplikaci: Pro rodiče → Připojení → Naskenovat QR kód. Telefon musí být ve stejné Wi-Fi a firewall musí pustit TCP 8790.
Ručně: Adresa centra `http://<IP počítače>:8790`, kód `DEMO42`.

Ve skutečném provozu QR ukáže HUGO Centrum (aplikace sester, „Pozvat rodiče“), obsah `{"url":"https://…","kod":"K7M4QX"}`.
Bez serveru: **Spustit ukázku** přehraje stejnou návštěvu přímo v telefonu (na prezentaci).

Kontroly: `npm run typy` a `npm run lint`.

## Hlas Huga

Věty pro dítě jsou přibalené jako MP3 (fungují offline). Co chybí, přečte hlas telefonu, vždy česky: aplikace si vybere český hlas syntézy. Když ho telefon nemá, ukáže to v Pro rodiče → Připojení → Nastavení s tlačítkem do nastavení hlasu (stáhnout češtinu).

```powershell
# .env (nikdy do gitu, nikdy do aplikace)
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=...
# volitelně ELEVENLABS_MODEL=eleven_flash_v2_5  (výchozí eleven_multilingual_v2)

npm run audio            # namluví jen chybějící věty do assets/audio a přepíše src/audio/hlas.ts
npm run audio -- --vse   # přegenerovat všechno (po změně textů)
```

Krátké zvuky (pop, ding, fanfára…) jsou vlastní syntéza: `npm run zvuky`. Ikony z mřížky srdce: `npm run ikony`.

## Sestavení APK

```powershell
npm run apk
```

Skript udělá `expo prebuild -p android`, při prvním spuštění vytvoří podpisový klíč do `keystore\`
(hesla v `keystore\keystore.properties`, zkopírují se do `android\keystore.properties`; obojí je v `.gitignore`),
spustí `gradlew assembleRelease` a výsledek zkopíruje do **`release\HUGO-Nebojim-se-1.1.apk`**.

**Klíč v `keystore\` zálohujte.** Bez něj nejde vydat aktualizaci, která přepíše nainstalovanou verzi.

Instalace: `adb install -r release\HUGO-Nebojim-se-1.1.apk`, nebo soubor poslat do telefonu a otevřít.

## Hugo domů (verze 1.1)

Nemocnice může rodiči půjčit Huga domů. V aplikaci: Pro rodiče → **Můj Hugo**.

1. Sestra v HUGO Centru: **Rodiče** → nový účet → **Aktivovat aplikaci** (jednorázový kód + QR, 72 h).
2. Rodič: Můj Hugo → Naskenovat aktivační kód → dvakrát PIN (6 číslic). Příště jen PIN.
3. Sestra: na kartě medvídka **Půjčit domů** (rodič + do kdy, výchozí 14 dní).
4. Rodič vidí stav (zapnutý, povídá si, do kdy je doma, poslední rozhovor), **Najít medvídka**, **Nastavení**
   (hlasitost, světlo srdíčka, hlas, jazyk; změna jde hned medvídkovi, „Uloženo ✓“, když je online).
5. **Upozornění**: prosby, upozornění, souhrn dne, strach před → po. Nová položka = místní oznámení,
   dokud aplikace běží (i na pozadí). Naléhavé otevře klidnou kartu s tlačítky 155 a Linka bezpečí 116 111.
6. Sestra **Ukončit zápůjčku** → aplikace ukáže, že zápůjčka skončila.

Přepis rozhovoru ani doslovná slova dítěte do aplikace nejdou nikdy. Bez sítě aplikace ukáže poslední známý stav.
Kontrakt API: `app/src/shared/domov.ts` (kopie v `src/net/domovTypy.ts`).

## Spojení s HUGO Centrem

Kontrakt (PROTOCOL.md, oddíl „Rodič“), adresa z QR `{"url":"https://…","kod":"K7M4QX"}`, výchozí `https://centrum.hugo-ai.cz`:

| | |
|---|---|
| `POST /api/rodic/pripojit {kod}` | `{token, navsteva:{jmeno, vek, vysetreni, cas, stav}}`, token v SecureStore |
| `GET /api/rodic/navsteva` (Bearer) | snímek `{stav, krok, strach_pred, strach_po, plan, pripraveno, udalosti}` |
| `POST /api/rodic/priprava {plan?, pripraveno?}` | po každém kroku a plánu; bez spojení se uloží a odešle později |
| `WSS /ws/rodic?token=…` | nejdřív snímek (`typ: "snapshot"`), pak `krok`, `strach`, `pruvodce`, `plan`, `max`, `prosba`, `hotovo` |

Znovupřipojení 1, 2, 5, 10 s a po každém nový snímek. 401/410 = návštěva skončila, token se smaže.
Oznámení o kroku a konci návštěvy přijde, i když je aplikace na pozadí, dokud Android spojení nezavře; po návratu se načte snímek.

## Struktura

```
App.tsx                  písma, načtení stavu, navigace
src/theme.ts             paleta webu HUGO, písmo Geist, rozměry
src/content/             texty vyšetření (FN Brno je může upravit)
src/i18n/cs.ts           texty rozhraní
src/components/          Hugo (pixelové srdce), 3D tlačítka, konfety, oslava, pixelové obrázky
src/games/               minihry (pěst, kapky, dýchací balónek, náplast, nálepky EKG, socha, gel, ultrazvuk…)
src/screens/             dítě: úvod, volba, cesta, lekce, plán, nálepky; rodic/: příprava, živě, připojení
src/net/                 API, živé spojení, fronta, ukázka
mock-server/             zkušební centrum (jen `ws`), scenar.json sdílí i ukázka v aplikaci
scripts/                 hlas, zvuky, ikony, APK
```

Písmo Geist (OFL, `assets/fonts/OFL.txt`).
