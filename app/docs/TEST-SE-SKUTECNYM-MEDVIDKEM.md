# Zkouška s jedním skutečným medvídkem

Správce připraví zkušební počítač. Dva pracovníci oddělení (A a B) si předají službu a vyzkoušejí dvě návštěvy. Telefon a bezdrátová aktualizace jsou volitelné. Zkouška nenahrazuje postupy nemocnice ani souhlas s nasazením.

**Při neshodě nebo chybějícím důkazu zkoušku zastavte.** Medvídka ponechte mimo péči a závadu předejte správci. Podezření na únik údajů hlaste podle pravidel nemocnice. Po nápravě zopakujte dotčené kroky. O pokračování rozhoduje osoba uvedená v tabulce na konci.

## 1. Správce připraví oddělené prostředí

- Zkoušejte bez pacientů, jen se smyšlenými údaji. Použijte jeden čistý přístroj a jediné zkušební Centrum s vlastní prázdnou složkou `HUGO_DATA_DIR`. Nemocniční systémy a rodičovský tunel nechte odpojené. [Simulátor](SIMULATOR.md) slouží k samostatnému nácviku. Chování přístroje neověří.
- Oddělte síť od internetu i provozu nemocnice. Přenos je nešifrovaný. Povolte pouze spojení podle [protokolu medvídka](PROTOKOL.md). V provozním režimu brána běžně přijímá spojení jen z počítače Centra. Pro tento test nastavte `HUGO_BEAR_LAN=1` a ověřte, že spojení neblokuje `HUGO_LOCAL_ONLY=1`.
- Ponechte `HUGO_AI_ALLOWED=0`, `HUGO_NTFY=0`, `HUGO_OTA=0` a bez telefonu i `HUGO_MOBIL=0`. S technikem ověřte, že ani [firmware](FIRMWARE.md) v přístroji neobsahuje provozní klíče a nevolá externí služby. Domluvte si postup, jak bez internetu vyvolat upozornění a zkontrolovat paměť.
- Před [spuštěním](SPUSTENI.md) proveďte [kontrolu](KONTROLA.md). Pokračujte jen s výsledkem `0` a po posouzení všech upozornění. Na počítači Centra založte první účet správce.
- Otevřete **Nastavení → Obecné → Oddělení** a ověřte zkušební oddělení. V části **Uživatelé** vytvořte pro A a B dva různé účty s rolí **Sestra** pouze pro toto oddělení. Každý si při prvním přihlášení změní dočasné heslo. Pro souběžnou práci správce a personálu použijte dva oddělené profily prohlížeče.

## 2. Správce ověří totožnost medvídka

1. Zapněte medvídka. V **Nastavení → Obecné → Párování medvídků → Čekají na spárování** porovnejte celou adresu MAC se štítkem přístroje. Ověřte verzi firmwaru a čas připojení. Pokud se žádost změní nebo zmizí, počkejte na aktuální žádost a kontrolu zopakujte.
2. Zvolte **Spárovat**. Vytvořte nový záznam, vyplňte název „Zkouška“, zkušební oddělení a místnost „Test 1“. Potvrďte **Spárovat**. Pokud byste měli nahradit nebo obnovit stávající párování, zastavte a prověřte původ zařízení.
3. Na stránce **Zařízení** ověřte jediný odpovídající záznam. Po kontrolovaném restartu přístroje se musí připojit stejný kus bez dalšího párování. Ověřte prázdný profil přímo na přístroji. Odhlaste se.

## 3. A založí návštěvu a vyzkouší výpadek při vydání

1. Přihlaste se jako A. Zkontrolujte oddělení. Nesmíte mít přístup ke správě účtů, párování ani firmwaru. Zvolte **Návštěvy → Nová návštěva** a ručně zadejte „Ema“, 6 let, **Odběr krve**. Zvolte **Založit návštěvu**. V záložce **Čeká** má být jediná nová návštěva.
2. U ní zvolte **Vydat medvídka**. Vyberte ověřený kus, zkontrolujte dítě, vyšetření a místnost. Pomocí **Další** přejděte k profilu. Zrušte zaškrtnutí **Začít hned**.
3. Před potvrzením správce odpojí od sítě jen medvídka. Jakmile Centrum ohlásí výpadek, musí být vydání nedostupné. Zavřete okno a ověřte, že návštěva stále čeká. Připojte medvídka zpět. Počkejte, až ohlásí klid mimo rozhovor a objeví se v části **Medvídci → Volní medvídci**. Samotné **Online** nestačí.
4. U stejné návštěvy znovu zvolte **Vydat medvídka** a ověřte výběr. Do pole **Co má Hugo o dítěti vědět** napište „Má ráda modrého draka.“ Ponechte **Začít hned** vypnuté a potvrďte **Vydat medvídka**. Dokud medvídek nepotvrdí vydání, nepokračujte ani příkaz neopakujte.
5. Otevřete **Návštěvy → Probíhá** a ověřte přiřazení. Na stránce **Medvídci** zkontrolujte jméno, vyšetření a místnost. Ověřte převzetí profilu přímo na přístroji.

Při ztrátě spojení **počítače s Centrem** přejděte na náhradní postup pracoviště. Po obnově ověřte aktuální návštěvu a stav přístroje, než provedete další úkon.

## 4. A předá službu pracovníkovi B

Upozornění vyvolejte přímo na medvídkovi postupem schváleným technikem pro daný firmware. Pokud takový postup bez externí služby chybí, zapište **neověřeno** a zastavte. Na konkrétní hlasovou odpověď se nespoléhejte.

1. **A** vyvolá na medvídkovi běžnou prosbu o deku. Na odemčené obrazovce ověří správnou kartu, zvolí **Vyřizuji**, zkontroluje svůj účet u prosby a po vyřízení potvrdí **Vyřešeno**.
2. **A** v nabídce účtu zvolí **Zamknout obrazovku**. Ověřte, že zámek skryje údaje návštěvy a zabrání ovládání okna i klávesnicí. **B** zvolí **Přepnout uživatele**, přihlásí se vlastním účtem a ověří své jméno a oddělení. Po 15 minutách nečinnosti zkontroluje automatické zamčení.
3. **A** vyvolá na stejném přístroji naléhavé přivolání pro tuto návštěvu. **B** zkontroluje zvuk a přivolání přes celou obrazovku. Nad zámkem může být název medvídka a místnost. Jméno, věk, popis ani slova dítěte nesmějí být vidět.
4. **B** zvolí **Jdu tam**. Bez ověření nesmí dojít k převzetí. B zadá vlastní heslo nebo svůj nastavený PIN a zvolí **Potvrdit a jít**. Oba zkontrolují, že u **Jde** je uveden účet B. Po kontrole zkušebního místa B potvrdí **Vyřešeno** a ověří výsledek v části **Upozornění → Vyřešená a přečtená**.

### Volitelně s telefonem oddělení

Správce před spuštěním připraví služební telefon se schválenou a podepsanou aplikací podle návodu pro [první verzi](../mobile/README.md) nebo [druhou verzi](../mobile-v2/README.md). Podle [návodu k připojení](SPUSTENI.md) povolí `HUGO_MOBIL=1` a jedinou ověřenou adresu HTTPS v `HUGO_MOBIL_ORIGIN`. Při neshodě adresy nebo chybě certifikátu nepokračujte.

1. Vypněte mobilní data. A v telefonu zvolí **Ověřit a připojit**, přihlásí se a povolí oznámení. Vyvolejte další přivolání při zamčeném telefonu. Oznámení Androidu má být obecné, bez názvu přístroje, místnosti i údajů dítěte.
2. B přivolání převezme na počítači. A ověří v aplikaci, že přivolání vyřizuje B. Přivolání dokončete. Odpojte telefon od Wi-Fi a přejděte na dohodnutý náhradní postup pracoviště. Po připojení a probuzení ověřte aktuální stav, doručení a vyřízení dalšího přivolání.

## 5. B vrátí medvídka a se správcem ověří smazání

1. Správce odpojí od sítě pouze medvídka. B na počítači připojeném k Centru otevře **Medvídci** a na kartě přístroje zvolí **Vrátit medvídka**. Porovná dítě z první návštěvy, oddělení, místo a označení přístroje. Potvrdí **Vrátit a smazat údaje**. Zkontrolujte zprávu o odloženém doručení.
2. Správce se ve svém profilu přihlásí a na stránce **Zařízení** ověří stav **Čeká na potvrzení smazání**. Další vydání musí zůstat blokované.
3. Připojte stejný kus. Vyčkejte na potvrzení smazání a nové hlášení klidu. Odpárováním čekání neobcházejte. Očistěte přístroj podle pravidel pracoviště. Po restartu správce podle pokynů výrobce ověří prázdný profil i paměť návštěvy přímo na přístroji. Zmizení karty v Centru smazání nedokládá.
4. Teprve poté B zopakuje vydání pro novou návštěvu „Ivo“, 8 let, **Bez vyšetření**, s prázdným profilem. Na medvídkovi, na kartě dítěte, v přepisu i v použitém telefonu nesmí u nové návštěvy zůstat jméno Ema, zmínka o drakovi, starý plán, rozhovor ani upozornění. Případný záznam **Dřívější návštěva** musí být zřetelně oddělený.
5. Druhou návštěvu ukončete s připojeným medvídkem. Znovu ověřte potvrzení, klid a prázdnou paměť. Při nejistotě předejte přístroj technikovi.

## 6. Volitelná bezdrátová aktualizace (OTA)

Bez výslovného souhlasu pracoviště tento krok vynechte. Správce s technikem postupují podle [servisního návodu](FIRMWARE.md) na oddělené servisní síti.

1. Ověřte napájení, možnost obnovy po kabelu, typ desky a schválenou cílovou verzi. Tentýž medvídek musí být bez návštěvy i zápůjčky, bez čekajícího příkazu a s aktuálním hlášením klidu.
2. Správce nastaví `HUGO_OTA=1`, zopakuje [kontrolu](KONTROLA.md) a restartuje Centrum. Otevře **Nastavení → Obecné → Firmware** a zvolí **Nahrát soubor .bin**. Vybere soubor a porovná celou hodnotu SHA-256 s nezávislým podkladem od technika.
3. Použijte **Aktualizovat** jen u tohoto kusu. Před volbou **Odeslat příkaz** znovu zkontrolujte MAC, místnost, verzi a otisk. Brána dovolí jediné stažení pro vybraný přístroj a soubor na stejném spojení do dvou minut od odeslání. Potvrzení dokládá jen přijetí příkazu. Stažení ani instalaci neprokazuje.
4. Technik ověří fyzický restart, očekávanou verzi na zařízení i po opětovném připojení v Centru a návrat do klidu. Při výpadku nebo nejasném výsledku příkaz neopakujte. Během zápisu neodpojujte napájení. Další postup určí technik.
5. Jakmile lze údržbu bezpečně ukončit, správce i po neúspěchu vrátí `HUGO_OTA=0`, provede kontrolu, restartuje Centrum a ověří vypnuté aktualizace. S novou verzí znovu prověřte totožnost a zopakujte kroky 3 až 5.

## Záznam a ukončení

Datum a čas `________` · Verze Centra `________` · Firmware před / po `________` · Verze aplikace v telefonu `________`

| Kontrola | Rozhoduje | Výsledek | Odchylka a další krok |
| --- | --- | --- | --- |
| 1–2 Prostředí, účty a párování | Správce | | |
| 3 Výpadek a vydání | A | | |
| 4 Zámek, předání a přivolání | B | | |
| Telefon | A | | |
| 5 Vrácení, smazání a nové vydání | B a správce | | |
| 6 Aktualizace a opakovaná zkouška | Technik a správce | | |
| Úklid a závěr | Správce | | |

Zapište **prošlo**, **neprošlo** nebo **neověřeno**. Pouze u předem vynechané volitelné části použijte **vynecháno**. Zapisujte jen role a stručný projev závady. Vynechte jména, adresy, hesla, klíče, výpisy i snímky obrazovek.

Po skončení i při přerušení se A a B odhlásí na počítači a telefonu. Správce zabezpečí přístroj, deaktivuje zkušební účty personálu, odhlásí se a bezpečně zastaví zkušební Centrum. Zruší dočasné síťové výjimky a vrátí `HUGO_BEAR_LAN=0` a `HUGO_MOBIL=0`. Podle pravidel nemocnice zajistí uložení nebo likvidaci testovacích dat, obrazů firmwaru a [záloh](ZALOHY.md). Do provozní instalace nezasahujte.

Správce označí zkoušku za úspěšnou jen tehdy, když prošly všechny zařazené kontroly.
