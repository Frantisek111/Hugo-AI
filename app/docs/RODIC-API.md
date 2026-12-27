# Přístup rodičů k Centru

Aplikace **HUGO – Nebojím se** rozlišuje pozvánku k jedné návštěvě a účet pro zápůjčku domů. Každý používá jiný kód i přístupový token. Kód pro návštěvu nelze použít k ovládání půjčeného medvídka.

## Kam se připojit

Při spuštění `npm start` vede spojení z telefonu na veřejnou adresu HTTPS služby pro rodiče. Centrum se k ní připojuje odchozím tunelem WSS. Nastavení adres `RODIC_URL`, `RELAY_URL` a tajemství `RELAY_TOKEN` popisuje [návod k tunelu](../relay/README.md). Telefonu nikdy nezpřístupňujte interní API na portu 8787 ani bránu medvídků. V produkci brána rodičovské cesty neobsluhuje. Bez nastavené adresy nelze vydat pozvánku. Při výpadku tunelu nelze založit domácí účet, aktivovat telefon ani zahájit zápůjčku. Vrácení zůstává dostupné v Centru.

Přesné dvojice metod a cest uvádí [seznam pro tunel](../relay/cesty.json). Následující cesty začínají za názvem serveru. Tělo HTTP požadavku je JSON. Token patří do hlavičky `Authorization: Bearer <token>`. Neukládejte tokeny, QR kódy, přístupové adresy WebSocketu ani těla požadavků do protokolů, diagnostických výpisů nebo snímků obrazovky. Nastavení přístupových protokolů ověřte i před službou pro rodiče.

Kód pozvánky i aktivační kód pro domácí účet mají šest znaků. Při ručním zadání lze použít malá písmena, mezery a spojovník mezi skupinami. Celý vstup včetně oddělovačů smí mít nejvýše 20 znaků. Po odebrání mezer a spojovníků přijímá aplikace pouze písmena A až Z a číslice 0 až 9. Před potvrzením porovnejte všech šest znaků i adresu s údaji na obrazovce personálu. Pokud se liší, vraťte se k zadání a požádejte personál o kontrolu.

## Návštěva na oddělení

Termín není povinný. V okně **Nová návštěva** otevřete **Přidat termín**. Datum vyberte v kalendáři nebo zadejte číselně, například `06052027` pro 6. května 2027. Čas zadejte podle hodin na oddělení v Česku. Před uložením zkontrolujte i den v týdnu. Při jarní změně času nelze zadat hodinu, která se přeskočí. Na podzim u opakované hodiny určete, zda jde o první výskyt v letním čase, nebo o druhý v zimním čase.

Centrum posílá v poli `cas` jednoznačný okamžik v UTC. Například 25. října 2026 ve 2.30 v letním čase odpovídá `2026-10-25T00:30:00.000Z`, v zimním čase `2026-10-25T01:30:00.000Z`. Čekárna, výběr návštěvy při vydání medvídka i přehled pro rodiče používají pásmo `Europe/Prague` bez ohledu na nastavení telefonu.

1. Personál v Centru založí návštěvu a zvolí **Pozvat rodiče**. Před předáním kódu zkontroluje dítě a vyšetření. Ukáže rodiči také celou adresu z pole `qr.url`. Stejně postupuje u samostatného aktivačního kódu pro zápůjčku. Rodič před připojením nebo volbou PINu porovná adresu i kód s údaji na obrazovce Centra.
2. První `POST /api/navstevy/:id/rodic` v interním API přijímá `{"revize":null}`. Odpověď obsahuje `navsteva`, `kod`, `vyprsi`, `revize` a `qr`. Číslo návštěvy ověřuje obrazovka personálu. Do QR kódu patří pouze adresa a kód. Při neúplné odpovědi kód nepředávejte a zkontrolujte přístup v přehledu návštěv. Při nahrazení i při `DELETE` na stejné cestě musí personál odeslat aktuální hodnotu `revize`. Odpověď 409 znamená, že je nutné načíst pozvánku znovu.
3. Rodič načte QR kód nebo zadá šest znaků. `POST /api/rodic/pripojit` s tělem `{"kod":"ABC-234"}` vrátí `token` a údaje návštěvy. Pomlčka, mezery a velikost písmen nehrají roli. Kód lze během platnosti použít opakovaně. Server uchovává otisky nejvýše deseti posledních tokenů. Z jedné IP adresy připouští pět pokusů za minutu, po dvaceti chybných pokusech následuje patnáctiminutová přestávka.
4. Nová pozvánka odvolá starý kód i všechna jeho spojení. Platnost končí nejpozději za sedm dní, při uzavření návštěvy nebo 24 hodin po dokončení vyšetření, podle toho, co přijde dřív. Probíhající návštěvu s medvídkem personál ukončuje jeho vrácením. Čekající návštěvu bez medvídka uzavře přes `POST /api/navstevy/:id/uzavrit`. Do pole `revize` patří hodnota z kontrolované pozvánky nebo `null`, pokud pozvánka chybí. Jestliže jiná stanice mezitím přístup změnila, Centrum vrátí 409 a návštěva zůstane otevřená.

Při výpadku po založení nebo uzavření návštěvy otevřete **Návštěvy** a zkontrolujte záložku **Čeká** na zvoleném oddělení. Stejnou návštěvu nezakládejte znovu jen proto, že původní okno nedostalo odpověď.

### Příprava a průběh

`GET /api/rodic/navsteva` vrací stav jediné návštěvy, křestní jméno, věk, vyšetření, plánovaný čas, kroky, hodnocení strachu, plán, přípravu, stav medvídka a až 50 posledních událostí. Například po přípravě doma může část odpovědi vypadat takto.

```json
{
  "plan": { "text": "Táta mě drží za ruku.", "zdroj": "domov", "cas": "2026-03-16T08:30:00Z" },
  "pripraveno": [{ "krok": "priprava", "jak": "vysvetleno", "cas": "2026-03-16T08:30:00Z" }],
  "max": { "online": false }
}
```

Volba **Bez vyšetření** se přenáší jako `"vysetreni": ""`. Návštěva nemá kroky výkonu. Rodič vidí stav medvídka a prosby. Může si na telefonu samostatně projít některou z lekcí. K této návštěvě se její kroky neposílají. Kód `jine` znamená jiné vyšetření se samostatným obecným postupem.

Při zápisu se posílá pouze text a seznam kroků. `POST /api/rodic/priprava` přijme například `{"plan":"Táta mě drží za ruku.","pripraveno":["priprava","gumicka"]}`. Plán má nejvýše 200 znaků. Kroky musí odpovídat vyšetření. Po dokončení už nelze přípravu měnit. Po odpovědi 409 načtěte aktuální stav a starý zápis automaticky neopakujte.

Přes `/ws/rodic?token=<token>` dostane aplikace nejprve zprávu `snapshot`, pak pouze události `krok`, `strach`, `pruvodce`, `plan`, `max`, `prosba` a `hotovo`. Kontrolní zpráva `ping` chodí každých 20 sekund. Přepis, předávací souhrn, běžná upozornění ani jména personálu sem nepatří. Při ztrátě spojení ověřte platnost tokenu a načtěte nový stav. Přes WebSocket rodič neposílá příkazy.

## Hugo domů

Na stránce **Zápůjčky domů** personál založí účet na příslušném oddělení a předá jednorázový aktivační kód. Ten platí nejvýše 72 hodin. V aplikaci rodič otevře **Můj Hugo** a **Hugo domů**. Aktivace `POST /api/rodic/aktivovat` přijme `kod` a šestimístný `pin` jako řetězce. Aplikace uchová přijatý token v chráněném úložišti telefonu. Pro další přihlášení vyžaduje `POST /api/rodic/prihlasit` token aktivovaného telefonu i pole `ucet` a `pin`. Po pěti chybných pokusech se přístup zamkne na 15 minut. Při ztrátě telefonu nejdřív odvolejte jeho přístup v Centru.

### Předání v Centru

Personál ověří rodinu a příslušné oddělení. Požadavek `POST /api/domov/ucty/:id/aktivace` obsahuje původní hodnotu `revize`. Odpověď navíc potvrzuje číslo účtu v poli `ucet`. QR kód obsahuje pouze `url`, `kod` a `typ` s hodnotou `domov`. Centrum před zobrazením znovu ověří účet, revizi a platnost kódu v přehledu. Po skrytí stránky nebo po pěti minutách se okno s kódem zavře.

Při zápůjčce odešle Centrum na `POST /api/zarizeni/:id/domov` číslo účtu `ucet`, jeho `revize`, sjednaný den vrácení `do` a výběr `cil` s původními hodnotami `mac`, `oddeleni`, `nazev` a `umisteni`. Pokud místnost chybí, pošle v `umisteni` prázdný řetězec. Server ověří párování, oddělení, název, místnost a oprávnění personálu před smazáním paměti i po potvrzení od medvídka. Odpověď musí potvrdit stejné zařízení v poli `zarizeni`, jeho název, stejnou rodinu a sjednaný den. Teprve potom ověřte spojení s telefonem rodiče a medvídka předejte.

Telefon rodiče získá z `GET /api/rodic/medvidek` a z živého přehledu shodné údaje o zápůjčce. Pole `zapujcka.den` obsahuje sjednané datum vrácení ve tvaru `RRRR-MM-DD` podle kalendáře Centra. Zobrazuje se přímo i po cestě do jiného časového pásma. U starších zápůjček bez uloženého dne ho Centrum odvodí z konce přístupu podle svého místního kalendáře. Pole `od` a `do` zůstávají přesné okamžiky začátku a konce přístupu. Při chybějícím či nečitelném dni ověřte datum s oddělením.

Při fyzickém převzetí zpět odešlete na `POST /api/zarizeni/:id/domov/konec` původní `ucet` a `od`. Vrácení funguje i při výpadku spojení s aplikací rodičů. Pokud odpověď na předání nebo vrácení chybí, zvolte **Zkontrolovat přehled**. Změnu neopakujte, dokud neověříte skutečný stav zápůjčky.

### Aplikace rodiče

| Požadavek za `/api/rodic/` | Výsledek nebo potřebné údaje |
| --- | --- |
| `GET ja` | Údaje aktivovaného účtu |
| `GET medvidek` | Stav zapůjčeného medvídka nebo `{"zapujcka":null}` |
| `GET medvidek/nastaveni` | Nastavení dostupná pro tuto zápůjčku |
| `PUT medvidek/nastaveni` | Pole `od` a změněné hodnoty |
| `POST medvidek/najit` | Pole `od`. Po odpovědi přístroje Centrum znovu ověří přístup i zápůjčku. |
| `GET upozorneni` | Nejvýše 100 nejnovějších zpráv pro rodiče |
| `POST upozorneni/precteno` | `{"id":"…"}` pro jednu zprávu nebo `{"zpravy":["…","…"]}` pro výběr ze zobrazené schránky |

Při označení všech zpráv předá telefon identifikátory dosud nepřečtených zpráv z okamžiku volby. Nová zpráva doručená během přenosu zůstane nepřečtená. Přečtení zprávy nijak nepotvrzuje převzetí přivolání na oddělení.

- Pro jednu zprávu vrací Centrum `{"ok":true}`. U výběru navíc vrátí pole `zpravy` se stejnými identifikátory ve stejném pořadí. Stav na telefonu změňte až po ověření celé odpovědi.
- Výběr obsahuje 1 až 100 různých UUID z téže schránky. Při chybějící nebo cizí zprávě vrátí Centrum 409 a nezmění žádnou položku. Obnovte seznam a zkontrolujte výběr znovu.
- Starší hromadná žádost s prázdným objektem je od této verze odmítnuta stavem 400. Při přechodu aktualizujte také aplikaci rodiče. Jednotlivé zprávy lze nadále označit pomocí `id`.

Hodnotu `od` převezměte přesně ze `zapujcka.od`. Změněnou zápůjčku poznáte podle odpovědi 409. Vyžádejte stav znovu a nechte člověka potvrdit nový záměr. Na stejné cestě WebSocketu dostává domácí účet zprávy `stav`, `upozorneni`, `souhrn` a `strach`. Naléhavé upozornění se může zobrazit také personálu. Zápůjčku uzavírá personál až po připojení medvídka a potvrzení smazání paměti. Uplynutí sjednaného termínu ho samo neuvolní.

## Místní ukázka bez hardwaru

Pracujte jen se smyšlenými údaji na oddělené vývojové instalaci. Ukázka používá místní HTTP a WebSocket na stejném počítači. Adresa 127.0.0.1 v telefonu odkazuje na telefon samotný. Pro spojení z fyzického telefonu použijte zvlášť ověřené prostředí s HTTPS.

- Pro automatickou kontrolu spusťte ve složce `app` příkaz `node --test e2e/ukazka.mjs`. Test vytvoří dočasnou instalaci se dvěma místními porty, vlastními účty a prázdným nastavením služeb. Po skončení ji odstraní.
- Pro ruční ukázku spusťte samostatné vývojové Centrum s `HUGO_DEMO=1` a `HUGO_LOCAL_ONLY=1`, bez tunelu, IRIS a klíčů externích služeb. Ponechte místní adresu rodiče. Připravte ukázkový účet správce a oddělení. Příkaz `npm start` je určen pro provoz a ukázku odmítne.
- V druhém terminálu nastavte v prostředí procesu `HUGO_DEMO=1` a přihlašovací údaje ukázkového správce `HUGO_DEMO_OSOBNI_CISLO` a `HUGO_DEMO_HESLO`, případně jen jeho dočasnou relaci `HUGO_DEMO_COOKIE`. Do souborů projektu je neukládejte. Výchozí oddělení je „Dětské oddělení“. Změnit ho lze přes `HUGO_DEMO_ODDELENI`. Pro jiný místní port nastavte `HUGO_API_URL`. Skript ověří port brány u Centra a zkontroluje případnou hodnotu `HUGO_BRANA_URL`.
- Spusťte `npm run demo-rodic`. Skript ověří spárování a klidový stav, vytvoří návštěvu, vypíše dočasný kód pro rodiče a předvede průběh. Při běžném dokončení nebo po Ctrl+C vrátí ukázkového medvídka a uzavře návštěvu. Po násilném ukončení procesu nebo při poruše spojení stav ověřte v Centru. Před dalším pokusem zkontrolujte návštěvu, přístup rodiče a případné čekající potvrzení vrácení. Nikdy kvůli ukázce nemažte provozní data.
