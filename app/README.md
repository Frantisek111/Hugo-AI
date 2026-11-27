# HUGO Centrum

Místní webová aplikace pro správu a nastavení medvídků HUGO: chytrých plyšáků, kteří dětem před odběrem krve, EKG nebo ultrazvukem
vysvětlí, co je čeká, a uklidní je. Celé rozhraní je česky. Aplikace běží na jednom počítači v nemocnici, data jsou ve dvou
textových souborech, které jde upravovat i ručně, a medvídci se k ní mohou připojit přes Wi-Fi.

Co umí:

- přehled všech medvídků (barva karty odpovídá barvě LED srdce medvídka),
- úpravu nastavení každého medvídka a výrobu souboru `config.h` pro firmware,
- živé přijímání rozhovorů a **tichá upozornění pro personál** (informace, důležité, naléhavé),
- denní souhrn rozhovorů u každého dítěte (obrazovka Dnes),
- historii všech změn.

## Obsah

1. [Spuštění](#1-spuštění)
2. [Obrazovky](#2-obrazovky)
3. [Soubory a jejich formát](#3-soubory-a-jejich-formát)
4. [Přidání, duplikace a smazání medvídka](#4-přidání-duplikace-a-smazání-medvídka)
5. [Nahrání nastavení do medvídka (Export)](#5-nahrání-nastavení-do-medvídka-export)
6. [Spojení s medvídky přes Wi-Fi](#6-spojení-s-medvídky-přes-wi-fi)
7. [Zkouška bez medvídka: simulace](#7-zkouška-bez-medvídka-simulace)
8. [Upozornění pro personál](#8-upozornění-pro-personál)
9. [PIN, soukromí a uchovávání dat](#9-pin-soukromí-a-uchovávání-dat)
10. [Vývoj a testy](#10-vývoj-a-testy)
11. [Řešení potíží](#11-řešení-potíží)

## 1. Spuštění

Potřebujete [Node.js](https://nodejs.org) ve verzi 20 nebo novější. Nic dalšího se neinstaluje ručně.

**Windows, nejjednodušeji:** dvakrát klikněte na `start.bat` ve složce `app`. Při prvním spuštění si stáhne potřebné balíčky
(trvá to chvíli), vytvoří soubor `.env` z `.env.example` a otevře prohlížeč na adrese <http://localhost:5173>.

**Z příkazového řádku:**

```bash
cd app
npm install        # jen poprvé
npm run dev        # spustí server i rozhraní
```

Pak otevřete <http://localhost:5173>.

Co kde běží:

| Adresa | Co to je | Dostupné z |
|---|---|---|
| `http://localhost:5173` | rozhraní aplikace (Vite) | jen z tohoto počítače |
| `http://127.0.0.1:8787` | vlastní API aplikace (port jde změnit proměnnou `HUGO_API_PORT` v `.env`) | jen z tohoto počítače |
| `http://<IP počítače>:3001` | brána pro medvídky (port jde změnit v Nastavení) | celá síť, jen tři cesty, vyžaduje token |

API aplikace záměrně poslouchá jen na `127.0.0.1`: zápis do firmwaru a klíče nesmí být vidět ze sítě.
Z ostatních počítačů a z medvídků je dostupná jen brána (viz [kapitola 6](#6-spojení-s-medvídky-přes-wi-fi)).

Po prvním spuštění vyplňte v **Nastavení → Klíče a hesla** API klíče (Anthropic, Soniox, ElevenLabs) a heslo k Wi-Fi.
Klíče se ukládají do souboru `.env`, který se nikdy neposílá do gitu. Prohlížeč je vidí jen zkrácené (například `sk-ant-…gAA`).

## 2. Obrazovky

| Obrazovka | K čemu je |
|---|---|
| **Přehled** | karty všech medvídků: jméno, oddělení a místnost, stav (barva i slovo), baterie, dítě a vyšetření, poslední aktivita. Rychlé akce: **Nové dítě**, hlasitost ±5 %, **Upravit**. Vyhledávání a filtr podle oddělení a stavu, nahoře souhrn (kolik online, nabíjí se, s chybou). |
| **Detail medvídka** | záložky Údaje o medvídkovi, Dítě a vyšetření, Hlas a osobnost, Zvuk a mikrofon, Chování rozhovoru, Paměť, Diagnostika, Export a Rozhovory. U každého pole je popis lidskou řečí a tlačítko **Výchozí**. Změny se uloží až tlačítkem **Uložit**; nechcete-li je, **Zahodit změny**. |
| **Dnes** | pro každé dítě a medvídka denní souhrn rozhovoru: nálada, co pomohlo, důležité okamžiky s citací. Nahoře pás za celé oddělení (kolik dětí mluvilo s Hugem, celkový čas, upozornění podle úrovně, průměrná doba odpovědi). Souhrn jde přegenerovat tlačítkem. Vyžaduje PIN personálu. |
| **Upozornění** | seznam upozornění od nejnaléhavějších. Vyžaduje PIN personálu. |
| **Historie** | kdo, kdy a co změnil; jde filtrovat podle medvídka. Obnovuje se sama. |
| **Nastavení** | klíče a hesla, upozornění a soukromí, Wi-Fi profily, oddělení, výchozí hodnoty nových medvídků, hlasy, složka firmwaru, demo režim, **Otevřít složku s daty**. |

Úvodní adresa `/` se při prvním otevření rozhodne sama: je-li právě nějaké nepřevzaté upozornění, otevře se **Dnes**, jinak **Přehled**.
Rozhraní má světlý a tmavý vzhled (přepínač v záhlaví) a jde ovládat dotykem i klávesnicí.

**Demo režim** (výchozí zapnutý, značka „Demo režim“ v záhlaví): stav, baterie a poslední aktivita medvídků se v přehledu samy
mírně mění, aby aplikace působila živě. Nikdy se tím nepřepisují soubory. Vypnete ho v Nastavení.

## 3. Soubory a jejich formát

Všechno důležité je ve složce `data/` jako obyčejný text. Soubory `zarizeni.yaml` a `nastaveni.yaml` jde otevřít v libovolném
textovém editoru. Aplikace změny načte do asi jedné sekundy a **ruční komentáře i pořadí při ukládání z rozhraní zachová**.

### `data/zarizeni.yaml`: seznam medvídků

```yaml
zarizeni:
  - id: hugo-01                   # jedinečné: malá písmena, číslice, pomlčky
    nazev: Medvídek Bruno
    oddeleni: Dětská ambulance – odběry
    umisteni: Odběrová místnost 1
    poznamka: Prototyp z Hack jak Brno 2026.
    stav: online                  # online | offline | nabíjí | chyba | údržba
    aktivita: klid                # klid | poslouchá | přemýšlí | mluví (barva LED)
    baterie: 86
    firmware_verze: 0.4.0-arduino
    posledni_aktivita: 2026-11-27T21:40:00+01:00
    wifi_profil: Domov            # název profilu z nastaveni.yaml
    pamet: []                     # co si medvídek pamatuje o aktuálním dítěti
    # Pole VELKÝMI PÍSMENY jdou do firmwaru, mají stejné názvy jako #define v config.h:
    CHILD_NAME: ""
    CHILD_AGE: ""
    PROCEDURE: odber              # odber | ekg | uzv | jine | prázdné
    VOICE_ID: OAAjJsQDvpg3sVjiLgyl
    VOICE_SPEED: 0.95
    DEFAULT_VOLUME: 75
    # …a další (hlas, mikrofon, chování rozhovoru); úplný seznam vidíte v detailu medvídka
```

Chybí-li u medvídka některé pole firmwaru, doplní se z `nastaveni.yaml → vychozi`.

### `data/nastaveni.yaml`: společné nastavení

Obsahuje `demo_rezim`, seznam `oddeleni`, `wifi_profily` (název a SSID), `hlasy` (název a ID hlasu z ElevenLabs),
`vychozi` (výchozí hodnoty pro nové medvídky a pro tlačítko **Výchozí**), `firmware_slozka`, a pro upozornění
sekce `upozorneni` (`retence_hodin`, `eskalace_s`, `ntfy_zapnuto`, `ntfy_server`, `zvuk`) a `brana` (`port`, `app_url`).
**Hesla ani klíče sem nepatří.**

### `.env`: tajné hodnoty

```
ANTHROPIC_API_KEY=
SONIOX_API_KEY=
ELEVENLABS_API_KEY=
WIFI_PASS_DOMOV=        # heslo k profilu „Domov“
DEVICE_TOKEN=           # sdílené tajemství medvídků (kapitola 6)
STAFF_PIN=              # PIN personálu (kapitola 9); prázdný = stačí zadat jméno
NTFY_TOPIC=             # tajný název kanálu pro push na telefon (kapitola 8)
```

Heslo k Wi-Fi profilu se jmenuje `WIFI_PASS_` a název profilu velkými písmeny bez diakritiky, mezery a jiné znaky jsou `_`
(profil „Dětské odd.“ → `WIFI_PASS_DETSKE_ODD`). Volitelně lze nastavit `FIRMWARE_DIR` (složka sketche) a `HUGO_API_PORT`.
Hodnoty se dají měnit v Nastavení (**Změnit**), nebo přímo v souboru.

### Ostatní soubory ve `data/`

| Soubor | Obsah |
|---|---|
| `historie.log` | jeden řádek na změnu: čas, medvídek, pole, stará a nová hodnota. Tajemství jsou `***`; jméno a věk dítěte a paměť medvídka se v historii nikdy nezapisují (také `***`). |
| `udalosti/RRRR-MM-DD/<id>.jsonl` | přepisy rozhovorů a události z medvídků (jen se připisuje). |
| `upozorneni.jsonl` | upozornění a jejich převzetí. |
| `souhrny/`, `statistiky/`, `zive.json` | denní souhrny, anonymní denní statistiky, živý stav medvídků. |

Soubory s rozhovory a upozorněními jsou citlivá data a **jsou v `.gitignore`**, do gitu se nedostanou.

### Chyba v ručně upraveném souboru

Když se při ruční úpravě udělá chyba (špatné odsazení, hodnota mimo rozsah), v horní části každé obrazovky se objeví červený
pruh s názvem souboru a **číslem řádku**. Aplikace dál ukazuje poslední platný stav a **soubor nikdy nepřepíše**.
Opravte ho v editoru a pruh zmizí sám.

## 4. Přidání, duplikace a smazání medvídka

**V rozhraní:** na Přehledu **Přidat medvídka** (nový dostane výchozí hodnoty z Nastavení a nové `id` typu `hugo-05`), nebo na
kartě **⋯ → Duplikovat medvídka** (převezme nastavení, ale ne údaje o dítěti a paměť), případně **⋯ → Smazat medvídka** (s potvrzením).

**Ručně:** v `data/zarizeni.yaml` zkopírujte celý blok existujícího medvídka, změňte `id` a `nazev`, uložte. Do sekundy se objeví na Přehledu.
Smazání medvídka z aplikace nemění žádný `config.h` v počítači.

## 5. Nahrání nastavení do medvídka (Export)

Firmware se nastavuje při překladu souborem `config.h`. Aplikace ho umí vyrobit ve **stejném formátu** jako ručně psaný
(stejná jména `#define`, uvozovky i komentáře); tajné hodnoty doplní z `.env` a z Wi-Fi profilu.

V detailu medvídka záložka **Export**:

1. **Náhled** ukazuje soubor se zakrytými tajemstvími. **Zkopírovat** a **Stáhnout config.h** dají soubor, který už je obsahuje.
2. **Zapsat do firmware** po potvrzení zapíše `config.h` do složky sketche (Nastavení → Složky a soubory, nebo `FIRMWARE_DIR` v `.env`).
   Předchozí soubor se nejdřív uloží jako `config.h.bak-RRRRMMDD-HHMMSS`.
3. **Zavřete Arduino IDE, sketch otevřete znovu a dejte Upload.** (Otevřené IDE nový `config.h` nenačte.)

Hodnoty, které se liší od výchozích hodnot sketche, jsou v souboru v samostatné sekci přepsání. Chybí-li v `.env` některé tajemství,
Export na to upozorní, ať nenahrajete medvídka s prázdným klíčem.

## 6. Spojení s medvídky přes Wi-Fi

Medvídek posílá aplikaci události (stav, rozhovor, paměť, chyby, upozornění) a každou minutu si stahuje živé nastavení
(jméno a věk dítěte, vyšetření, hlasitost, jas, model, rychlost řeči, „nové dítě“), takže tyto změny platí **bez nového nahrání firmwaru**.
Přesný popis pro vývojáře firmwaru: [`docs/FIRMWARE-PROTOKOL.md`](docs/FIRMWARE-PROTOKOL.md).

### Nastavení krok za krokem

1. **Token.** V Nastavení → Klíče a hesla nastavte **Token medvídků** (`DEVICE_TOKEN`), nejlépe dlouhý náhodný řetězec.
   Bez něj je brána vypnutá a odpovídá chybou 503.
2. **Adresa.** Zjistěte IP adresu počítače v nemocniční síti (`ipconfig`) a v Nastavení → Upozornění a soukromí → Brána pro medvídky
   zadejte **Adresu pro medvídky**, například `http://192.168.1.50:3001`. Doporučujeme tomuto počítači přidělit pevnou IP adresu.
3. **Firewall.** Windows musí dovolit příchozí spojení na port brány (výchozí 3001). V příkazovém řádku spuštěném jako správce:

   ```
   netsh advfirewall firewall add rule name="HUGO Centrum brana" dir=in action=allow protocol=TCP localport=3001
   ```

4. **config.h medvídka.** Do `config.h` přidejte tři řádky (ve sketchi mají výchozí hodnotu prázdnou, a pak se medvídek chová jako dřív):

   ```c
   #define APP_URL        "http://192.168.1.50:3001"   // adresa z kroku 2; "" = vypnuto
   #define DEVICE_ID      "hugo-01"                    // id medvídka v HUGO Centru
   #define DEVICE_TOKEN   "…"                          // stejný jako DEVICE_TOKEN v .env
   ```

5. Nahrajte firmware (kapitola 5). Medvídek se po chvíli ozve a na Přehledu se jeho stav začne řídit skutečnými daty.

Brána odpovídá jen na tři cesty (`POST /api/zarizeni/<id>/udalosti`, `GET …/nastaveni-zive`, `GET …/config`) a každá vyžaduje hlavičku
`X-Hugo-Token`. Špatný token znamená `401`, chybějící `DEVICE_TOKEN` v aplikaci `503`, neznámé id `404`.
Když je aplikace nedostupná, medvídek si události ukládá do paměti (až 200) a po obnovení spojení je pošle; upozornění opakuje každé 2 sekundy,
dokud je aplikace nepotvrdí.

## 7. Zkouška bez medvídka: simulace

```bash
npm run dev          # v jednom okně
npm run simulace     # ve druhém okně
```

Simulace je „falešný medvídek“ posílající stejné události jako skutečný firmware. Použije `DEVICE_TOKEN` z `.env` a port brány z Nastavení.
Scénáře: `klid` (klidný rozhovor), `strach` (vystrašené dítě, upozornění „důležité“), `info` (dítě chce za maminkou),
`nalehave` (dítě řekne, že mu někdo ubližuje, upozornění „naléhavé“).

```bash
npm run simulace -- --scenar nalehave     # jeden scénář
npm run simulace -- --rychlost 2          # dvakrát rychleji
npm run simulace -- --opakovat            # dokola do Ctrl+C
```

Simulované rozhovory používají medvídky `hugo-01` až `hugo-03` ze vzorových dat.

## 8. Upozornění pro personál

Když dítě řekne něco, co má personál vědět, vznikne **tiché upozornění**. Medvídek se při něm nijak nemění (LED ani zvuk),
dítě se nesmí vylekat; upozornění vidí jen personál. Vznikne dvěma cestami: medvídek ho sám označí ve své odpovědi a aplikace navíc
každou větu dítěte prožene vlastní kontrolou (Claude Haiku, potřebuje `ANTHROPIC_API_KEY`). Platí vyšší z obou úrovní.

| Úroveň | Příklady | Jak se ukáže |
|---|---|---|
| **Informace** | chce k mamince nebo tatínkovi, potřebuje na záchod, nudí se, má hlad, ptá se po sestřičce | tichý modrý oznamovací pruh |
| **Důležité** | velký strach nebo pláč, bolest, je mu zle, odmítá vyšetření | oranžový pruh a jedno pípnutí |
| **Naléhavé** | někdo mu ubližuje, nevhodný dotek, nemůže dýchat, myšlenky na sebepoškození, cizí člověk, kterého se bojí | **červený pruh přes celou obrazovku na každé stránce**, opakovaný zvuk a oznámení prohlížeče |

U **naléhavého** upozornění pruh ukazuje medvídka, místnost, čas a větu dítěte. Zůstane, dokud někdo nezadá své jméno a nestiskne
**Převzato**; potom ukazuje, kdo a kdy upozornění převzal. Není-li převzato do `eskalace_s` sekund (výchozí 120), pruh bliká
(při nastavení „omezit pohyb“ v systému jen silně orámuje), zvuk zesílí a, je-li zapnuto, odejde push na telefon.
Prohlížeč smí přehrát zvuk až po prvním kliknutí do stránky; do té doby pruh upozorní, že je zvuk ztlumený.

Seznam všech upozornění je v **Upozornění** (zvonek v záhlaví ukazuje počet nepřevzatých). U každého jde zapnout
**Ponechat pro hlášení**, takové upozornění se nikdy nesmaže.

**Oznámení prohlížeče:** v Nastavení → Upozornění a soukromí klikněte **Povolit oznámení** (tlačítko **Vyzkoušet** pošle zkušební).
Oznámení obsahuje jen medvídka a místnost, nikdy slova ani jméno dítěte, protože se může zobrazit na zamčené obrazovce.

**Push na telefon (volitelné):** nainstalujte aplikaci [ntfy](https://ntfy.sh), zvolte dlouhý náhodný název kanálu, zadejte ho jako
**Téma ntfy** (`NTFY_TOPIC`) a zapněte „Posílat upozornění na telefon“. Zpráva obsahuje **jen medvídka, místnost a úroveň**
(například „Hugo, pokoj 12: naléhavé upozornění“), nikdy slova ani jméno dítěte. Kdo zná téma, zprávy čte, proto ho držte v tajnosti.

## 9. PIN, soukromí a uchovávání dat

Jde o dětskou nemocnici, proto:

- **Všechno zůstává lokálně.** Mimo počítač míří jen volání služeb, které už aplikace používá: Anthropic (mozek, kontrola, souhrny),
  Soniox (rozpoznávání řeči) a ElevenLabs (hlas), případně ntfy (jen medvídek, místnost a úroveň).
- **PIN personálu** (`STAFF_PIN`, Nastavení → Klíče a hesla) chrání **Rozhovory, Dnes a Upozornění**. Po zadání jména a PINu platí přihlášení 8 hodin.
  Není-li PIN nastaven, stačí zadat jméno, ale nastavit ho doporučujeme.
- **Každé zobrazení přepisu** se zapíše do `historie.log` (kdo, kdy, který medvídek).
- **Uchovávání:** přepisy a souhrny se po `retence_hodin` hodinách (výchozí 24) mažou. Nepřevzatá naléhavá upozornění a ta označená
  **Ponechat pro hlášení** se nemažou nikdy. Nastavuje se v Nastavení → Upozornění a soukromí.
- **Nové dítě** na Přehledu smaže jméno a věk dítěte a vše, co si medvídek o dítěti pamatuje; medvídek při dalším dotazu na živé nastavení
  zapomene i rozhovor.
- Stránky s rozhovory nesou upozornění „Citlivá data, jen pro zdravotnický personál“. Počítač, na kterém aplikace běží, zamykejte.

## 10. Vývoj a testy

```bash
npm run typecheck   # kontrola typů
npm test            # testy (schéma, ukládání, export config.h, brána, upozornění, souhrny, firmware-protokol)
npm run build       # produkční sestavení
```

Struktura složky `app/src`:

| Složka | Obsah |
|---|---|
| `shared/` | schéma (zod) sdílené serverem i prohlížečem, popisy polí, tvary událostí. Jediný zdroj pravdy. |
| `server/` | Fastify API, čtení a zápis YAML (komentáře se zachovají), sledování souborů, export `config.h`, brána pro medvídky, upozornění, souhrny |
| `client/` | rozhraní (React + Tailwind); návrhový systém je popsán v [`DESIGN.md`](DESIGN.md), komponenty v `client/ui/` |

Přenos dat k medvídkovi je za rozhraním `DeviceTransport` (`server/transport`): dnes soubory, přes Wi-Fi si medvídek bere data z brány.

## 11. Řešení potíží

| Příznak | Co zkusit |
|---|---|
| Stránka se nenačte nebo v záhlaví svítí „Spojení přerušeno“ | Běží `npm run dev`? Okno s ním nezavírejte. |
| Červený pruh „Soubor … se nepodařilo přečíst“ | Otevřete soubor na uvedeném řádku a opravte ho; do té doby platí poslední dobrý stav. |
| Medvídek se na Přehledu neozve | Souhlasí `APP_URL`, `DEVICE_ID` a `DEVICE_TOKEN` s aplikací? Je otevřený port ve firewallu a jsou počítač i medvídek ve stejné síti? Zkuste `npm run simulace`: pokud ten funguje, chyba je v síti nebo v `config.h`. |
| Brána odpovídá 503 | V `.env` chybí `DEVICE_TOKEN`. |
| Zvuk upozornění neslyšet | Klikněte kamkoli do stránky (prohlížeč blokuje zvuk, dokud se jí uživatel nedotkne) a zkontrolujte, že je v Nastavení zvuk zapnutý. |
| Export upozorňuje na chybějící tajemství | Doplňte klíč nebo heslo k Wi-Fi v Nastavení → Klíče a hesla. |
| Po „Zapsat do firmware“ se nic nezměnilo | Zavřete Arduino IDE, sketch otevřete znovu a nahrajte ho. Složku sketche zkontrolujte v Nastavení. |
