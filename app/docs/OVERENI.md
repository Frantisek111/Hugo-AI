# Technické ověření Huga

**Před zkouškou na oddělení porovnejte ověřenou verzi se svou instalací.** Zkratka ve sloupci „Revize“ označuje konkrétní stav zdrojů v Gitu. Ověření starší revize neplatí automaticky pro novější úpravy. Výsledky si zaznamenejte vedle [rozhodnutí pracoviště](NEMOCNICE.md#záznam-rozhodnutí).

## Co se ověřilo na počítači

Zkoušky proběhly na Windows se smyšlenými údaji v oddělené pracovní kopii. Uvedené počty se týkají jednotlivých běhů. Některé scénáře se překrývají.

| Revize | Rozsah | Výsledek |
| --- | --- | --- |
| `1301da73` | Sestavení Centra, oba weby pro personál | Kontrola typů a sestavení prošly. Všech 87 souborů odpovídalo soupisu vydání. |
| `1301da73` | Chrome a Playwright, šířky od 320 px | 178 ze 178 zkoušek prošlo. Mimo jiné čekárna, předání, přivolání, přepnutí účtu a souběžná práce dvou stanic. |
| `1301da73` | Sestavené Centrum se simulátorem | 20 z 20 zkoušek prošlo. Spuštění a odmítnutí chybné instalace, načítání obrazovek, zkušební režim, náhrada FHIR a přenos firmwaru. |
| `1301da73` | Kontrola instalace, porty, simulátor, zálohy, IRIS a rodičovský tunel | 55 z 55 zkoušek v Node.js a 8 z 8 v Pythonu prošlo. Node.js hlásil zastaralé rozhraní spouštěče `tsx`. |
| `30916637` | Vitest a typy mobilního webu | 1 660 zkoušek prošlo, 2 zkoušky odkazů na soubory se ve Windows přeskočily. Kontrola typů mobilního webu prošla. |
| `c879f7ad` | Web služebních telefonů a náhrada nativního rozhraní | 48 ze 48 zkoušek prošlo v Chromu. |
| `c1888800` | Adresa Centra, předání přivolání a příprava vydání pro obě edice Androidu | 18 z 18 zkoušek s JDK 21 a 10 z 10 s náhradami sestavovacích nástrojů prošlo. |
| `c49953f2` | Nebojím se, dvě rodiny, zkušební server a export pro Android | Kontrola typů a stylu kódu prošla. Úspěšných bylo 100 zkoušek aplikace, 2 spojení s Centrem a 6 zkoušek místního serveru. Expo dokončilo export pro Android s 12 doprovodnými soubory. |

**Před předáním zopakujte dotčené zkoušky na stejné revizi.** Na společné ověření čekají tyto změny.

- V `e2e/nacitani.mjs` porovnejte obě stránky, všechny skripty, styly, písma a obrázky poskytnuté přes HTTP s ověřeným soupisem verze 3. V `src/server/provoz/web.test.ts` ověřte, že změna zkušební složky po spuštění nezmění poskytovaný web. Kontrola před spuštěním musí odmítnout soupisy verzí 1, 2 a 4 i při shodě všech souborů.
- Na počítači i telefonu otevřete zkušební poznámku. Než Centrum přijme odpověď „Přečteno“, změňte tutéž poznámku na přivolání. Ověřte, že přivolání zůstane aktivní a „Jdu tam“ ho převezme jedním stiskem. Pokud se upozornění změní při psaní poznámky k vyřešení, původní text se nesmí připojit ke změněnému upozornění.
- Zkontrolujte přihlášení personálu, zadávání kódu rodičem, schránku rodiče, ovládání medvídka, práci s klávesnicí a záložky na úzkých obrazovkách.
- Ověřte novou verzi spouštěče a chování odkazů ve Windows. V `e2e/provoz.mjs` ověřte, že spuštěné Centrum zabrání druhému spuštění i záloze stejných dat, po vypnutí záloha i obnova projdou a správce se přihlásí k obnovené kopii. Soubor `e2e/ukazka.mjs` ověřuje i obsazenou složku a zákaz spuštění vývojového API v provozním režimu.
- Zkontrolujte shodu časů přepisu mezi telefonem a počítačem v `e2e/prepis.e2e.ts` a upozornění na odlišné časové pásmo služby v `scripts/kontrola.test.ts`.
- Na smyšleném příkladu v `e2e/uceni.e2e.ts` ověřte návrat z kontroly bez odeslání, změnu výběru, samostatné schválení a odvolání, kolizi dvou změn, neúplné potvrzení a přístup sestry pouze ke čtení. V `e2e/ukazka.mjs` proveďte změny i se skutečným zkušebním serverem.

## Jak kontrolu zopakovat

Použijte čistou kopii bez souborů oddělení, skutečných účtů, klíčů a připojených zařízení. Na začátku poznamenejte výstupy `git rev-parse HEAD`, `node --version` a `npm --version`. Příkaz `git status --short` by neměl vypsat žádné změny. Zajistěte si aktuální podporované vydání Node.js LTS, Chrome nebo Chromium, JDK 21 a Python 3. Příkazy spouštějte postupně. Při chybě zapište příkaz, výsledek a přeskočené případy.

### Centrum a služební telefony

Začněte ve složce `app`. Postup pro [výběr volných portů a prohlížeče](../README.md#11-vývoj-a-testy) používejte jen ve zkušebním prostředí. Pro zkoušky telefonu nastavte `CHROMIUM` na stejnou cestu jako `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Příkazy `java` a `javac` musí používat stejnou sadu JDK.

```sh
npm ci --include=dev
npm run build
npx --no-install tsc --noEmit -p mobile-v2/web/tsconfig.json
npm test -- --minWorkers=1 --maxWorkers=1
npm run e2e -- --workers=1
node --test --test-concurrency=1 e2e/provoz.mjs e2e/nacitani.mjs e2e/ukazka.mjs e2e/iris.mjs e2e/firmware.mjs
node --import tsx --test --test-concurrency=1 scripts/kontrola.test.ts scripts/simulator.test.ts scripts/zaloha.test.mjs iris/nastavit-fhir.test.mjs iris/spustit-demo.test.mjs relay/relay.test.mjs e2e/porty.test.mjs
node --test --test-concurrency=1 mobile-v2/tests/trust.mjs mobile-v2/tests/release.mjs mobile-v2/tests/android.mjs
```

Ve složce `app/sidecar` spusťte `python -B -m unittest test_iris_sql`. Tato zkouška používá náhradu databáze. Prohlédněte snímky v `app/e2e/vysledky`. Na úzké obrazovce ověřte celé názvy záložek, umístění medvídka před předáním i po něm a viditelné označení právě ovládaného prvku.

### Nebojím se

Ponechte připravené závislosti Centra. Ve složce `app/nebojim-se` spusťte `npm ci --include=dev`. Pro samotné zkoušky a export nastavte v novém okně PowerShellu následující proměnné. Export vytvoří novou dočasnou složku.

```powershell
$env:EXPO_OFFLINE = '1'
$env:EXPO_NO_TELEMETRY = '1'
$env:EXPO_NO_DOTENV = '1'
$env:CI = '1'
npm run typy
npm run lint
npm test
npm run test:centrum
node --import tsx --test --test-concurrency=1 mock-server/server.test.cjs
$cil = Join-Path $env:TEMP ("hugo-android-" + [guid]::NewGuid().ToString("N"))
.\node_modules\.bin\expo.cmd export --platform android --output-dir $cil
```

## Co zůstává na pracovišti

- Na cílovém počítači spusťte [kontrolu instalace](KONTROLA.md). Proveďte [zkušební obnovu](ZALOHY.md) a domluvte postup při výpadku. Ověřte skutečnou síť, certifikáty a přístup k povolenému oddělení.
- Ověřte [každý fyzický přístroj](TEST-SE-SKUTECNYM-MEDVIDKEM.md), včetně přivolání při zamčené obrazovce a smazání profilu před dalším vydáním. Simulátor neověří firmware konkrétní desky, zvuk, mikrofon ani provoz v místní síti.
- Připravte nové podepsané balíčky podle pokynů pro [Centrum](../mobile/README.md), [mobilní Centrum](../mobile-v2/README.md) a [Nebojím se](../nebojim-se/README.md). Ověřte aktualizaci na telefonu, oznámení, ochranu obrazovky a uchování postupu dítěte. Export Expo neověřuje instalaci ani podpis APK.
- K rozhodnutí o použití s pacienty přiložte výsledky [nácviku na oddělení](NEMOCNICE.md). Nedokončené kontroly označte jako neověřené.
