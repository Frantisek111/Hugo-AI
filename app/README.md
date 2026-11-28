# HUGO Centrum

Místní aplikace pro oddělení, na kterém pracují medvídci HUGO: chytří plyšáci, kteří dětem před odběrem krve, EKG nebo
ultrazvukem vysvětlí, co je čeká, a uklidní je. Celé rozhraní je česky. Aplikace běží na jednom počítači v nemocnici
a medvídci se k ní **sami připojí přes Wi-Fi**. Odtud se vydávají dětem, nastavují a sledují.

Co umí:

- tabulku všech medvídků s živým stavem (online, offline, chyba, v rozhovoru), bočním panelem a akcemi
  **Vydat dítěti**, **Vrátit**, **Najít medvídka**, hlasitost,
- spárování nového medvídka bez psaní IP adres, nastavení za běhu bez nového nahrávání firmwaru, aktualizaci firmwaru přes Wi-Fi,
- živé přepisy rozhovorů a **tichá upozornění pro personál** (informace, důležité, naléhavé),
- denní souhrn u každého dítěte (obrazovka Dnes),
- historii všech změn a dvě role: **Sestra** a **Technik**.

Aplikace nikdy neukazuje vymyšlená data: co medvídek nenahlásil, je „—“ s údajem, kdy byl naposledy viděn.

## Obsah

1. [Spuštění](#1-spuštění)
2. [Obrazovky a role](#2-obrazovky-a-role)
3. [První medvídek: nahrání firmwaru a spárování](#3-první-medvídek-nahrání-firmwaru-a-spárování)
4. [Každodenní práce: vydat, vrátit, najít](#4-každodenní-práce-vydat-vrátit-najít)
   - [Vyšetření s medvídkem, strach před a po, předání, jazyk](#vyšetření-s-medvídkem-strach-před-a-po-předání-jazyk)
5. [Aktualizace firmwaru přes Wi-Fi (OTA)](#5-aktualizace-firmwaru-přes-wi-fi-ota)
6. [Upozornění pro personál](#6-upozornění-pro-personál)
7. [PIN, soukromí a uchovávání dat](#7-pin-soukromí-a-uchovávání-dat)
8. [Soubory a jejich formát](#8-soubory-a-jejich-formát)
9. [Zkouška bez medvídka: `npm run sim`](#9-zkouška-bez-medvídka-npm-run-sim)
10. [Protokol medvídek ↔ aplikace](#10-protokol-medvídek--aplikace)
11. [Vývoj a testy](#11-vývoj-a-testy)
12. [Řešení potíží](#12-řešení-potíží)
13. [InterSystems IRIS for Health (FHIR R4 + Vector Search)](#13-intersystems-iris-for-health-fhir-r4--vector-search)

## 1. Spuštění

Potřebujete [Node.js](https://nodejs.org) 20 nebo novější.

**Windows:** dvakrát klikněte na `start.bat` ve složce `app`. Poprvé stáhne balíčky (chvíli to trvá), vytvoří `.env`
a otevře prohlížeč na <http://localhost:5173>.

**Příkazový řádek:**

```bash
cd app
npm install        # jen poprvé
npm run dev        # server i rozhraní
```

Co kde běží:

| Adresa | Co to je | Dostupné z |
|---|---|---|
| `http://localhost:5173` | rozhraní aplikace | jen z tohoto počítače |
| `http://127.0.0.1:8787` | API aplikace (port: `HUGO_API_PORT` v `.env`) | jen z tohoto počítače |
| UDP `47800` | medvídci se tu ptají „kde je HUGO Centrum?“ | místní síť |
| `ws://<IP počítače>:3001/ws/zarizeni` | spojení s medvídky (WebSocket) a stahování firmwaru `/ota/…` | místní síť, jen spárovaní medvídci |

**Firewall Windows** musí pustit medvídky dovnitř. V příkazovém řádku spuštěném jako správce:

```
netsh advfirewall firewall add rule name="HUGO Centrum hledani" dir=in action=allow protocol=UDP localport=47800
netsh advfirewall firewall add rule name="HUGO Centrum medvidci" dir=in action=allow protocol=TCP localport=3001
```

Doporučení: přidělte tomuto počítači v síti pevnou IP adresu a nechte ho běžet trvale.

Při prvním spuštění se z `data/zarizeni.example.yaml` a `data/nastaveni.example.yaml` vytvoří pracovní soubory (bez jediného
medvídka). Pak jako **Technik** (viz kapitola 2) vyplňte v **Nastavení → Technik → Klíče a hesla** klíče (Anthropic, Soniox,
ElevenLabs) a PINy. Klíče se ukládají do `.env`, který nikdy nejde do gitu; prohlížeč je vidí jen zkrácené.

## 2. Obrazovky a role

Vlevo je navigace, nahoře výběr oddělení (platí pro všechny obrazovky), stav spojení se serverem a počet nepřevzatých upozornění.

| Obrazovka | K čemu je |
|---|---|
| **Přehled** | tabule oddělení: nejdřív nepřevzatá upozornění, pak medvídci u dětí (dítě, vyšetření, místnost), volní a offline („naposledy viděn před 12 min“). Upozorní i na medvídka, který čeká na spárování. |
| **Zařízení** | řaditelná a filtrovatelná tabulka (název, místnost, dítě, vyšetření, stav, baterie, naposledy viděn, firmware), přepínač na kompaktní mřížku. Klik na řádek otevře **boční panel** s akcemi, nastavením a živými **Rozhovory**, aniž byste opustili seznam. |
| **Upozornění** | všechna upozornění od nejnaléhavějších, převzetí, „Ponechat pro hlášení“. Vyžaduje PIN personálu. |
| **Dnes** | souhrn dne pro každé dítě (nálada, co pomohlo, důležité okamžiky s citací, doporučení) a nahoře pás za oddělení. Vyžaduje PIN personálu. |
| **Historie** | kdo, kdy a co změnil; filtr podle medvídka. |
| **Výsledky** | strach dětí před a po vyšetření s medvídkem: průměry za den, týden, měsíc nebo vše, snížení v bodech a procentech, graf před a po u každého dítěte, filtr oddělení a vyšetření, předání pro sestru, **Stáhnout CSV**. |
| **Prezentace** | celá obrazovka s jedním medvídkem pro projektor (čitelné z 4 m): živý rozhovor s překladem, kroky vyšetření, dýchací kruh, strach před a po a přivolání sestry. Mezerník = další krok, Esc = konec. |
| **Nastavení** | tento počítač (zvuk a oznámení), **Uživatelé** a **Záznam činností** (jen správce), párování, firmware, klíče, Wi-Fi, uchovávání dat, ntfy, výchozí hodnoty. |

**Účty a role** (sdílený počítač na sesterně: přihlášení osobním číslem, po 15 minutách nečinnosti se obrazovka zamkne,
přivolání sestry je ale vidět i na zamčené obrazovce):

- **Sestra**: jen svá oddělení. Vydat a vrátit medvídka, vyšetření, zprávy dítěti, přepisy, Dnes, Upozornění a Výsledky.
- **Správce**: všechna oddělení, navíc uživatelé, Záznam činností, párování, aktualizace firmwaru, Wi-Fi, klíče a ladění chování.

Každá důležitá akce (přihlášení, vydání, kroky vyšetření, zobrazení přepisu, zpráva dítěti bez jejího textu, export) se zapíše do **Záznamu činností**.

**Klávesové zkratky:** `/` hledání, `N` vydat medvídka dítěti, `Esc` zavře panel. Na tabletu jsou všechny ovládací prvky alespoň 44 px.
Světlý i tmavý vzhled (noční služby): přepínač vpravo nahoře.

## 3. První medvídek: nahrání firmwaru a spárování

1. **Firmware** nahrajte poprvé kabelem z Arduino IDE podle `firmware-arduino/README.md`
   (deska **ESP32S3 Dev Module**, USB CDC On Boot **Enabled**, Flash **16MB**, PSRAM **OPI PSRAM**,
   Partition **16M Flash (3MB APP/9.9MB FATFS)**). Do `config.h` žádné nové řádky přidávat nemusíte:
   medvídek si aplikaci najde sám. (Volitelný řádek `#define APP_URL "ws://192.168.1.50:3001/ws/zarizeni"` hledání přeskočí.)
2. Zapněte medvídka ve **stejné Wi-Fi** jako tento počítač. Do 10 sekund se v aplikaci objeví
   **„Nový medvídek čeká na spárování“** (Přehled a Nastavení → Technik → Párování) s MAC adresou a verzí firmwaru.
3. Jako Technik klikněte **Spárovat**, zadejte název, oddělení a místnost (nebo ho přiřaďte k existujícímu záznamu).
   Aplikace medvídkovi vydá jeho vlastní tajný token; medvídek si ho uloží a příště se přihlásí sám.
4. Hotovo: medvídek je v **Zařízení** jako *Online* a každé nastavení změněné v aplikaci (jméno, věk a vyšetření dítěte,
   hlasitost, jas, model, rychlost řeči, přerušování hlasem) se do něj pošle **hned, bez nového nahrávání**.

**Odmítnout** cizího medvídka: Párování → Odmítnout. **Odpárovat**: v bočním panelu (Technik); medvídek zapomene token
a znovu čeká na spárování. Nespárovaná nebo neplatně přihlášená spojení aplikace odmítá.

## 4. Každodenní práce: vydat, vrátit, najít

- **Vydat dítěti** (řádek v Zařízení, boční panel, nebo klávesa `N`): křestní jméno, věk, vyšetření, místnost,
  případně **Začít hned** (medvídek rovnou pozdraví). Medvídek předtím zapomene předchozí rozhovor i paměť.
- **Vrátit**: ukončí rozhovor a nevratně smaže jméno dítěte, přepis, souhrn a paměť medvídka. Aplikace připomene
  **medvídka očistit**. (Nevyřízená naléhavá upozornění a ta „Ponechat pro hlášení“ zůstanou.)
- **Najít medvídka**: medvídek 8 sekund bíle bliká a třikrát pípne, ať poznáte, který plyšák je který.
- Je-li medvídek zrovna offline, aplikace změnu uloží a pošle mu ji, až se připojí („Uloženo, medvídek to dostane po připojení.“).
  Smazání dat při Vrátit se tak provede vždy.
- Vratné úpravy jdou do 10 sekund vzít zpět tlačítkem **Vrátit zpět** v oznámení.

### Vyšetření s medvídkem, strach před a po, předání, jazyk

- **Zahájit vyšetření** (řádek medvídka nebo karta **Vyšetření** v panelu) ukáže velké kroky podle vyšetření:
  odběr *Příprava → Gumička → Dezinfekce → Vpich → Hotovo*, EKG *Příprava → Nálepky → Ležet bez hnutí → Hotovo*,
  ultrazvuk *Příprava → Gel → Vyšetření → Hotovo*, jiné *Příprava → Zákrok → Hotovo*. Klik nebo **mezerník** = další krok.
  Krok posune i tlačítko K2 na medvídkovi a aplikace se srovná sama. Časy kroků se uloží k dítěti.
- Při **vpichu nebo zákroku** vede Hugo dýchání: v aplikaci se zvětšuje a zmenšuje kruh (4 s nádech, 4 s výdech).
- **Strach před a po**: medvídek se dítěte zeptá, ať ukáže na prstech 0–5. V detailu je velké „Strach před 4 → po 1“, na kartě štítek „Strach 4 → 1“.
- **Předání**: po konci vyšetření pošle medvídek tři řádky pro další sestru (karta nahoře v detailu, **Kopírovat**, **Vytisknout**, **Aktualizovat souhrn**).
  Souhrn je i ve Výsledcích.
- **Jazyk dítěte** (Vydat dítěti nebo karta Vyšetření): čeština, ukrajinština, angličtina, slovenština nebo „Poznat automaticky“.
  Hugo pak s dítětem mluví jeho jazykem a v přepisu je pod každou větou šedě „Česky: …“. **Zpráva pro dítě** se píše česky
  a medvídek ji dítěti řekne v jeho jazyce (hlasem sestry nebo Huga).
- Po uplynutí doby uchovávání se jméno, věk a souhrn z vyšetření smažou; čísla (strach, kroky) zůstanou pro Výsledky.
- Jak to celé předvést za 3 minuty: [docs/DEMO-POROTA.md](docs/DEMO-POROTA.md).

## 5. Aktualizace firmwaru přes Wi-Fi (OTA)

1. V Arduino IDE **Sketch → Export Compiled Binary** vytvoří `hugo_arduino.ino.bin`.
2. Technik: **Nastavení → Technik → Firmware → Nahrát** (max. 3 MB). Aplikace spočítá MD5.
3. **Aktualizovat** u jednoho medvídka (boční panel) nebo **Aktualizovat všechny**. Medvídek si soubor stáhne ze serveru se svým
   tokenem, ověří ho, nahraje, restartuje se a ohlásí novou verzi.
4. Medvídek, který právě mluví s dítětem, se **nikdy neaktualizuje** (tlačítko je vypnuté a medvídek by příkaz stejně odmítl).

## 6. Upozornění pro personál

Když dítě řekne něco, co má personál vědět, vznikne **tiché upozornění**. Medvídek se při něm nijak nemění (LED ani zvuk),
dítě se nesmí vylekat. Vzniká dvěma cestami: medvídek ho označí ve své odpovědi, a aplikace navíc každou větu dítěte zkontroluje
vlastní pojistkou (Claude Haiku; bez klíče místní pravidla). Platí vyšší úroveň. Upozornění z jednoho rozhovoru se slučují do jednoho.

| Úroveň | Příklady | Jak se ukáže |
|---|---|---|
| **Informace** | chce za maminkou, potřebuje na záchod, nudí se, má hlad, ptá se po sestřičce | tiché modré oznámení |
| **Důležité** | velký strach nebo pláč, bolest, je mu zle, odmítá vyšetření | oranžové oznámení a jedno pípnutí |
| **Naléhavé** | někdo mu ubližuje, nevhodný dotek, nemůže dýchat, myšlenky na sebepoškození, cizí člověk, kterého se bojí | **červený pruh na každé obrazovce**, opakovaný zvuk a oznámení prohlížeče |

Červený pruh ukazuje medvídka, místnost, čas a větu dítěte a zůstane, dokud někdo nezadá jméno a neklikne **Převzato**
(pak ukáže, kdo a kdy převzal). Je jeden řádek na medvídka, další upozornění jsou za odkazem. Bez převzetí do 2 minut
(nastavitelné) pruh bliká, zvuk zesílí a, je-li zapnuto, odejde push na telefon. Prohlížeč smí hrát zvuk až po prvním kliknutí do stránky;
do té doby to aplikace hlásí.

**Push na telefon (volitelné):** aplikace [ntfy](https://ntfy.sh), dlouhý náhodný název kanálu jako **Téma ntfy** (`NTFY_TOPIC`).
Zpráva obsahuje **jen medvídka, místnost a úroveň** („Hugo, pokoj 12: naléhavé upozornění“), nikdy slova ani jméno dítěte.

## 7. PIN, soukromí a uchovávání dat

- **Všechno zůstává lokálně.** Ven míří jen služby, které medvídek a aplikace už používají: Anthropic, Soniox, ElevenLabs
  (a ntfy jen s medvídkem, místností a úrovní).
- **PIN personálu** (`STAFF_PIN`) chrání Rozhovory, Dnes a Upozornění; **PIN technika** (`TECH_PIN`) technickou část.
  Přihlášení platí 8 hodin a jen v otevřené kartě prohlížeče.
- **Každé zobrazení přepisu** se zapíše do historie (kdo, kdy, který medvídek). Jméno, věk ani paměť dítěte se do historie nezapisují.
- **Uchovávání:** přepisy a souhrny se mažou po 24 hodinách (nastavitelné) a vždy při **Vrátit**. Nepřevzatá naléhavá upozornění
  a upozornění „Ponechat pro hlášení“ se automaticky nemažou nikdy.
- Stránky s rozhovory nesou upozornění „Citlivá data — jen pro zdravotnický personál.“ Počítač zamykejte.

## 8. Soubory a jejich formát

Vše je ve složce `data/` jako obyčejný text. Pracovní soubory nejsou v gitu (vytvoří se z `*.example.yaml`).
Aplikace změny načte do asi sekundy a při ukládání z rozhraní **zachová ruční komentáře i pořadí**.
Chyba v ručně upraveném souboru = červený pruh s **číslem řádku**; aplikace drží poslední platný stav a soubor nepřepíše.

| Soubor | Obsah |
|---|---|
| `zarizeni.yaml` | spárovaní medvídci: `id`, `nazev`, `oddeleni`, `umisteni`, `poznamka`, `mac`, dítě (`CHILD_NAME`, `CHILD_AGE`, `PROCEDURE`) a nastavení VELKÝMI PÍSMENY (stejné názvy jako `#define` ve firmwaru). Stav, baterii a poslední kontakt hlásí medvídek živě, do souboru se nepíšou. |
| `nastaveni.yaml` | oddělení, Wi-Fi profily, hlasy, výchozí hodnoty nových medvídků, upozornění (`retence_hodin`, `eskalace_s`, ntfy), brána (`port`). Žádná hesla. |
| `.env` (ve složce `app`) | `ANTHROPIC_API_KEY`, `SONIOX_API_KEY`, `ELEVENLABS_API_KEY`, `STAFF_PIN`, `TECH_PIN`, `NTFY_TOPIC`, `WIFI_PASS_<PROFIL>`; volitelně `HUGO_API_PORT`, `FIRMWARE_DIR`. |
| `parovani.json` | tokeny spárovaných medvídků, jen jako otisk SHA-256. |
| `firmware/` | nahrané soubory `.bin` pro OTA. |
| `historie.log` | jeden řádek na změnu; tajemství a údaje o dítěti jako `***`. |
| `udalosti/RRRR-MM-DD/<id>.jsonl`, `upozorneni.jsonl`, `souhrny/`, `statistiky/` | přepisy, upozornění, denní souhrny, anonymní statistiky. **Citlivá data, v `.gitignore`.** |

**Export `config.h`** (Technik, boční panel): vyrobí `config.h` ve stejném formátu jako ručně psaný (jako šablonu bere váš stávající soubor,
nic z něj neztratí); náhled tajemství zakrývá, stažený nebo zapsaný soubor je obsahuje. Po **Zapsat do firmware** (záloha `config.h.bak-…`)
zavřete Arduino IDE, sketch otevřete znovu a nahrajte. Běžné nastavení dítěte a zvuku ale exportovat nemusíte, posílá se medvídkovi přes Wi-Fi.

## 9. Zkouška bez medvídka: `npm run sim`

Vývojový simulátor (není součástí aplikace) spustí falešné medvídky, kteří mluví **přesně stejným protokolem** jako firmware:
hledání přes UDP, WebSocket, párování, stav, rozhovory, paměť, upozornění (opakuje je, dokud je server nepotvrdí), příkazy a OTA.

```bash
npm run dev                      # v jednom okně
npm run sim                      # ve druhém: 3 medvídci
```

1. V aplikaci (Technik → Párování) spárujte tři čekající medvídky.
2. **Vydat dítěti** se „Začít hned“ spustí rozhovor: medvídek 1 klidný, medvídek 2 vystrašené dítě (**důležité**),
   medvídek 3 dítě, které řekne, že mu někdo ubližuje (**naléhavé**).

| Volba | Význam |
|---|---|
| `-- --pocet 1` | jen jeden medvídek (1–3) |
| `-- --hned` | rozhovor začne hned po přihlášení |
| `-- --rychlost 3` | rychlejší rozhovory |
| `-- --dokola` | rozhovory se opakují |
| `-- --url ws://127.0.0.1:3001/ws/zarizeni` | bez hledání přes UDP |
| `-- --zapomen` | smaže uložené tokeny (`.sim-tokeny.json`), medvídci znovu čekají na spárování |

## 10. Protokol medvídek ↔ aplikace

Zdroj pravdy je `firmware-arduino/PROTOCOL.md` (firmware je hotový). V aplikaci ho přesně popisuje `src/shared/protokol.ts`.
Stručně: UDP 47800 `HUGO_DISCOVER <MAC> <FW>` → odpověď s adresou WebSocketu; WebSocket `/ws/zarizeni`: `hello` →
`sparovani_ceka` / `sparovano` / `vitej` / `odmitnuto`, pak `config`; medvídek posílá `stav` (10 s), `rozhovor_start/konec`,
`replika`, `pamet`, `chyba`, `upozorneni` (server potvrdí `upozorneni_ack`), `ack`, `ota`; server posílá `config` a `prikaz`
(`vydat`, `vratit`, `najit`, `zacit`, `ukoncit`, `hlasitost`, `restart`, `odparovat`, `ota`).

## 11. Vývoj a testy

```bash
npm run typecheck   # kontrola typů
npm test            # testy (ukládání YAML, export, spojení s medvídky, upozornění, souhrny, role, OTA)
npm run build       # produkční sestavení
```

| Složka | Obsah |
|---|---|
| `src/shared/` | schéma (zod) sdílené serverem i prohlížečem, protokol, popisy polí. Jediný zdroj pravdy. |
| `src/server/` | Fastify API, YAML úložiště, spojení s medvídky (`link/`), události a upozornění, souhrny, role, OTA |
| `src/client/` | rozhraní (React + Tailwind), návrhový systém v [`DESIGN.md`](DESIGN.md), komponenty v `client/ui/` |
| `scripts/sim.ts` | simulátor medvídků |

## 12. Řešení potíží

| Příznak | Co zkusit |
|---|---|
| V záhlaví „Připojuji se k serveru“ | Běží `npm run dev`? Okno nezavírejte. |
| Nový medvídek se neobjeví | Je ve stejné Wi-Fi (jen 2,4 GHz)? Pustí firewall UDP 47800 a TCP 3001? Zkuste `npm run sim`: když simulátor funguje, chyba je v síti. Nebo nastavte `APP_URL` v `config.h`. |
| Medvídek je stále „Offline“ | Ověřte Wi-Fi medvídka v sériovém monitoru (115200 baud). Po výpadku serveru se medvídek připojí sám a dorovná zprávy. |
| Spárovaný medvídek najednou čeká na spárování | Někdo ho odpároval, nebo se změnil soubor `parovani.json`. Spárujte ho znovu. |
| Zvuk upozornění neslyšet | Klikněte kamkoli do stránky a zkontrolujte zvuk v Nastavení. |
| Aktualizace firmwaru se nespustí | Medvídek nesmí být v rozhovoru a musí být online. Soubor musí být `.bin` do 3 MB. |
| Červený pruh „Soubor … se nepodařilo přečíst“ | Opravte soubor na uvedeném řádku; do té doby platí poslední dobrý stav. |

## 13. InterSystems IRIS for Health (FHIR R4 + Vector Search)

HUGO zná dítě z nemocničního systému dřív, než ho pozdraví: jak s ním mluvit, čeho se bojí a co mu minule pomohlo.
A co se HUGO dozví, vrací se do nemocnice jako FHIR. Bez IRIS aplikace funguje dál, jen nepersonalizuje.

```
 medvídek HUGO (ESP32)                 HUGO Centrum (tento počítač)                 InterSystems IRIS for Health
 ┌──────────────────┐   Wi-Fi, WS    ┌─────────────────────────────────┐  FHIR R4   ┌──────────────────────────────┐
 │ mluví s dítětem  │ ─────────────▶ │ fronta FHIR (nic se neztratí)    │ ─────────▶ │ Encounter, Observation,      │
 │ strach, prosby,  │                │ Profil pro HUGO (sestra schválí) │ ◀───────── │ Communication, Flag,         │
 │ souhrn           │ ◀───────────── │ vektorové hledání                │   REST     │ DocumentReference, Device    │
 │ kontext dítěte   │  vydat+kontext │ Python sidecar (oficiální        │  SQL 1972  │ HUGO.Pamet  VECTOR(384)      │
 └──────────────────┘                │ ovladač intersystems-irispython) │ ─────────▶ │ VECTOR_COSINE                │
                                     └─────────────────────────────────┘            └──────────────────────────────┘
```

**Spuštění IRIS** (Docker Desktop):

```bash
cd app
npm run iris:up        # docker compose: obraz IRIS for Health, porty 52773 (web, FHIR) a 1972 (SQL)
npm run iris:fhir      # jednou: založí FHIR R4 endpoint /fhir/r4 v namespace FHIRSERVER (několik minut)
```

Obraz od InterSystems pro hackathon dosaďte do proměnné `IRIS_IMAGE` (jinak se použije veřejná Community edice
`containers.intersystems.com/intersystems/irishealth-community:latest-em`). Management Portal:
<http://localhost:52773/csp/sys/UtilHome.csp>, výchozí přihlášení `_SYSTEM` / `SYS` (v ostrém provozu změňte).

**Nastavení** v `app/.env` (nikdy do gitu):

```
IRIS_ENABLED=1
IRIS_FHIR_URL=http://localhost:52773/fhir/r4
IRIS_USER=_SYSTEM
IRIS_PASS=SYS
IRIS_SQL_HOST=localhost
IRIS_SQL_PORT=1972
IRIS_NAMESPACE=FHIRSERVER
```

Potřebné balíčky: `pip install intersystems-irispython` (oficiální ovladač pro SQL a vektory; Python najde server
jako `python`, jinak nastavte `HUGO_PYTHON`). Vícejazyčný model pro vektory (paraphrase-multilingual-MiniLM-L12-v2,
čeština i ukrajinština) se stáhne sám při prvním použití do `data/modely` (asi 120 MB).

**Co jde do FHIR** (vlastní CodeSystem `https://hugo.hackjakbrno.cz/fhir/CodeSystem/hugo`):

| Událost | FHIR |
|---|---|
| Vydat dítěti / Vrátit | Encounter in-progress → finished (subject = Patient, je-li dítě z nemocnice) |
| Strach před / po | Observation survey `fear-before` / `fear-after`, valueInteger 0–5 |
| Dítě prosí | Communication `prosba-ditete` (payload = vzkaz, note = slova dítěte) |
| Přivolání sestry (důležité, naléhavé) | Flag active → po „Jdu tam“ inactive |
| Předávací souhrn | DocumentReference „Předávací souhrn HUGO“ (další souhrn = PUT) |
| Medvídek | Device (jeden na medvídka) |

Celý přepis rozhovoru do FHIR nikdy nejde. Fronta (`data/fhir-fronta.json`) opakuje neúspěšné zápisy s backoffem
a mapa (`data/fhir-mapa.json`) drží naše id ↔ FHIR id, takže aktualizace jsou PUT bez duplikátů.

**Profil pro HUGO:** při vydání dítěte z nemocnice server načte z FHIR jméno, věk, jazyk, dnešní vyšetření, doprovod,
poznámky personálu a předchozí strach a souhrny, přidá vektorové hledání (co pomohlo tomuto dítěti a co podobným dětem)
a sestaví krátké české pokyny pro medvídka (nejvýš 1200 znaků, bez diagnóz, léků a výsledků). **Sestra text vždy vidí,
může ho upravit a teprve pak ho tlačítkem „Odeslat medvídkovi“ pošle.** Medvídek ho dostane jako `kontext`.

**Demo data:** Nastavení → Integrace → „Naplnit demo data“: čtyři děti (vracející se Tomáš, kterému minule pomohla
pohádka o hasičích; ukrajinsky mluvící Olena; stydlivá Ema; nový Jakub) a 18 starších anonymních návštěv pro
vektorové hledání a graf „Účinek HUGA“.

### Mobilní přístup (aplikace HUGO pro Android)

`HUGO_MOBIL=1` v `app/.env` a restart: webová aplikace poslouchá i v místní síti (port 5173), aplikace v telefonu
otevře `http://<adresa-počítače>:5173`. Přihlášení je stejné jako na počítači. Správa (uživatelé, párování, firmware,
IRIS, nastavení) z telefonu nejde, jen na počítači HUGO Centra. Výchozí je vypnuto.
