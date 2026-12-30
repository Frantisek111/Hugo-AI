# Kontrola HUGO Centra před spuštěním

Po [přípravě aplikace](SPUSTENI.md), při aktualizaci a po změně nastavení spusťte ve složce `app` následující příkaz. Použijte stejný účet počítače a stejné proměnné prostředí jako při `npm start`.

```sh
npm run kontrola
```

Kontrola běží bez připojení k síti. Nic neinstaluje, nespouští Centrum ani neupravuje data. Čte nastavení z prostředí, souboru `.env` a souboru `nastaveni.yaml` nebo jeho vzoru. U účtů, medvídků a provozních záznamů ověřuje pouze údaje o souborech. Nevypisuje klíče, adresy služeb, cesty k soukromým souborům ani obsah chybných řádků.

## Jak postupovat podle výsledku

| Návratový kód | Význam | Další krok |
| --- | --- | --- |
| `0` | Kontrola nenašla překážku spuštění. | Projděte všechna upozornění **POZOR**. Řádky **INFO** shrnují porty a povolená připojení. |
| `1` | **CHYBA** označuje problém se spuštěním nebo riziko pro data. | Před nasazením opravte uvedené nastavení a kontrolu zopakujte. |
| `2` | Kontrolu se nepodařilo dokončit. | Ověřte místní cesty, oprávnění ke čtení a typ souborů. Použijte běžné soubory bez odkazů. |

Stejnou kontrolu spustíte přímo příkazem `node --import tsx scripts/kontrola.ts`. Příkaz potřebuje připravené závislosti včetně `tsx`. Pro provoz použijte podporované vydání Node.js LTS od verze 22 výše. Pokud se nástroj vůbec nespustí, ověřte instalaci podle [příručky pro spuštění](SPUSTENI.md).

## Čas na oddělení

Provozní záznamy se ukládají do dnů podle hodin počítače Centra. Personál vidí časy událostí v pásmu `Europe/Prague` i na telefonu nastaveném na jiné pásmo. Kontrola porovná místní den, hodinu a minutu služby s časem v Praze v okamžiku kontroly a na dvanácti měsíčních vzorcích. Zohlední tak i letní čas. Samotné názvy pásem se mohou lišit.

Při upozornění **Zkontrolujte časové pásmo služby** požádejte správce, aby prověřil pásmo počítače i případnou proměnnou `TZ` účtu služby. Před nasazením kontrolu zopakujte ve stejném prostředí jako při spuštění Centra. Samostatně ověřte přesnost hodin podle nemocničního zdroje času. Kontrola žádné nastavení nemění a starší záznamy nepřesouvá.

## První instalace a aktualizace

- **První instalace.** Chybějící soubory YAML doplní až Centrum ze vzorů. Po spuštění vytvořte osobní účet správce přímo u počítače Centra a ověřte seznam oddělení.
- **Aktualizace.** Pokud kontrola hlásí první instalaci, i když už Centrum používáte, nepokračujte. Ověřte `HUGO_DATA_DIR`, účet služby a [zálohu](ZALOHY.md). Při chybějícím souboru účtů vedle dřívějších záznamů nejprve prověřte původ dat. Samotná přítomnost souboru nepotvrzuje platnost účtů.
- **Uložení dat.** Výchozí složka je `app/data`. Datovou složku a soubor `.env` držte mimo `dist`. Do datové složky neumisťujte ani samotný adresář `dist`. Případný `HUGO_ENV_FILE` nastavte přímo v prostředí služby. Pro port a přístup z telefonu mají běžně přednost proměnné prostředí. Pro bránu a externí služby mají přednost hodnoty ze souboru.
- **Další soubory a porty.** Kontrola hledá také `relay/cesty.json` a `firmware-ref/config.h.reference`. Centrum a brána používají dva různé porty v rozsahu 1024 až 65535. Výchozí hodnoty jsou 8787 a 3001. Změnu portu Centra promítněte i do místní proxy.

## Když web Centra není úplný nebo se změnil

Před prvním spuštěním této verze připravte nové sestavení. Centrum potřebuje ve složce `dist` soupis `vydani.json` ve verzi 3. Při volbě „Přečteno“ nebo „Vyřešeno“ musí počítač i telefon odeslat údaj o tom, kterou podobu upozornění pracovník viděl. Starší web tento údaj neposílá. Pokud se mezitím z poznámky stalo přivolání, pracovník musí zkontrolovat aktuální upozornění.

Příkazy `npm run kontrola` i `npm start` ověřují podle soupisu obě stránky pro personál, obrázky, písma, styly a skripty včetně částí, které se načítají až při otevření příslušné obrazovky. Kontrolují seznam souborů, jejich velikosti a otisky SHA-256. Tak se pozná i neúplná aktualizace, při které by se úvodní stránka ještě otevřela.

1. Na schváleném počítači ve složce `app` připravené z důvěryhodného vydání spusťte `npm run build`. Pracujte v čisté kopii mimo běžící instalaci. Při chybě sestavení výsledek nepoužívejte.
2. Při odstávce Centra nahraďte celou složku `dist` z téhož vydání včetně `vydani.json`. Nekombinujte jednotlivé soubory z různých verzí. Nepoužívejte odkazy ani připojené složky. Data a nastavení ponechte beze změny.
3. Pod účtem služby zopakujte `npm run kontrola`. Pokud chyba trvá, ověřte, že má tento účet oprávnění číst všechny soubory vydání. Centrum spusťte až po úspěšné kontrole.

Při spuštění si Centrum ponechá ověřené soubory v paměti. Stejné vydání poskytuje počítačům i telefonům až do vypnutí. Změny na disku se za provozu neprojeví. Po aktualizaci a úspěšném spuštění otevřete Centrum znovu na počítačích i telefonech.

Centrum soupis neposkytuje přes web. Neupravujte ho ručně. Zachytí změny oproti sestavení, ale sám nepotvrzuje původ vydání. Při pochybnostech o zdroji použijte ověřenou kopii od správce pracoviště.

## Když se Centrum zastaví před spuštěním

**Složku dat se nepodařilo rezervovat.** Zkontrolujte, jestli už Centrum neběží jako služba nebo v jiném okně a zda neprobíhá záloha či obnova. Spojte se se správcem probíhající operace. Po jejím řádném ukončení zkuste spuštění znovu. Neměňte port kvůli této chybě a nemažte soubory. Příkaz `npm run kontrola` pouze čte a dostupnost rezervace neověřuje.

Rezervaci sdílejí provozní spouštěč, vývojové API a [nástroj pro zálohu a obnovu](ZALOHY.md). Ve Windows se využívá pojmenovaná roura, v Linuxu abstraktní místní soket. Ten vyžaduje Node.js alespoň 20.8, pro provoz používejte podporované vydání LTS od verze 22. Na ostatních unixových systémech může po pádu zůstat místní soket v `/tmp`. Pokud chyba trvá i po ověřené odstávce, požádejte správce počítače o kontrolu oprávnění a místní komunikace.

Data udržujte na místním disku pod jedinou cestou. Rezervace nebrání zápisu ze starších verzí, jiné aplikace, dalšího počítače ani z odděleného prostředí se samostatnou místní komunikací. Stejnou složku nepřipojujte do více prostředí.

I při vynechání kontroly ověří `npm start` před zápisem dat umístění souborů, provozní režim a úplnost instalace. Při hlášení o režimu zrušte přepis `NODE_ENV` přes `DOTENV_CONFIG_OVERRIDE` a odstraňte `NODE_TLS_REJECT_UNAUTHORIZED=0`. Opravte důvěru k certifikátu na počítači služby. Cestu k nastavení zadejte přes `HUGO_ENV_FILE` v prostředí služby. Vynechte argumenty `dotenv_config_*`.

Pokud už v instalaci byly osobní účty, obnovte související soubory ze stejné ověřené zálohy do nové chráněné složky. Při chybějícím `uzivatele.json` vedle dřívějších záznamů nebo chybějícím `nastaveni.yaml` či `zarizeni.yaml` vedle účtů se spuštění zastaví. Nemažte historii ani nevytvářejte prázdný soubor účtů. Při pochybnostech o původu dat předejte obnovu správci pracoviště.

### Když se zobrazí „Účty nelze bezpečně načíst“

Obsah souboru účtů ověřuje až spuštěné Centrum. První zápis již obsahuje správce. Prázdný seznam `[]`, opakované ID nebo osobní číslo či chybějící aktivní správce proto zablokují přihlášení i založení prvního správce. U osobních čísel se při porovnání ignorují krajní mezery a velikost písmen. Číslo zůstává vyhrazené i po deaktivaci účtu.

Zastavte Centrum, ověřte cestu a oprávnění služby a použijte [postup obnovy](ZALOHY.md). Neslučujte jednotlivé účty z různých záloh. Soubor účtů neposílejte s hlášením chyby. Po obnově Centrum znovu spusťte a ověřte přihlášení správce i přístup personálu k příslušným oddělením.

### Přechod ze starší verze bez osobních účtů

Tento postup použije pověřený správce pouze při doloženém přechodu z verze, která osobní účty ještě nepoužívala.

1. Zastavte původní Centrum, pořiďte [ověřenou zálohu](ZALOHY.md) a uschovejte původní složku beze změn. Ověřte kompatibilitu dat s novou verzí. Pracujte s obnovenou kopií na odděleném počítači bez síťových integrací.
2. Na stejném počítači spusťte nové vydání se samostatnou prázdnou složkou `HUGO_DATA_DIR`. Přímo u počítače založte prvního osobního správce a Centrum zastavte.
3. Do obnovené kopie starší instalace bez souboru účtů přeneste pouze takto vytvořený `uzivatele.json`. Omezte jeho oprávnění na účet služby a pověřené správce. Zachovejte původní soubory YAML a záznamy. Při chybějících údajích nebo existujícím souboru účtů postup přerušte a ověřte zálohu.
4. Nastavte `HUGO_DATA_DIR` na připravenou kopii. Proveďte kontrolu, ověřte přihlášení po restartu, přiřazení medvídků, oddělení a přístup jednotlivých rolí. Zprovoznění i připojení služeb musí schválit pracoviště.

## Volitelná připojení

Místní provoz nevyžaduje externí služby. Před předáním ověřte u správce pracoviště, která připojení jsou schválená.

- Přístup z telefonu vyžaduje `HUGO_MOBIL=1` a jednu adresu HTTPS v `HUGO_MOBIL_ORIGIN`. Chybná adresa ponechá přístup vypnutý. Ověřte stejnou adresu v obou aplikacích Android a nastavení proxy.
- Pro rodiče vyplňte společně `RODIC_URL`, `RELAY_URL` a `RELAY_TOKEN` podle [návodu k tunelu](../relay/README.md), nebo nechte všechny tři hodnoty prázdné. Neúplný tunel zastaví spuštění.
- Při `HUGO_BEAR_LAN=1` oddělte síť medvídků a zkontrolujte firewall. `HUGO_LOCAL_ONLY=1` ponechá bránu pouze na počítači Centra.
- `HUGO_OTA=1` povolí správu i nešifrovaný přenos firmwaru. Postup pro [údržbu v servisní síti](FIRMWARE.md#bezdrátová-aktualizace-v-servisní-síti) použijte mimo péči o děti. Po údržbě volbu vypněte a Centrum restartujte.
- `HUGO_AI_ALLOWED` řídí externí služby AI a hlasu. Klíče v již nahraném firmwaru zkontrolujte zvlášť. U oznámení ntfy ověřte `HUGO_NTFY`, soukromé téma, adresu HTTPS a zapnutí v nastavení. Pro IRIS ověřte [účet jen pro čtení z jediného oddělení](SPUSTENI.md#nemocniční-systém). Ukázky ponechte vypnuté.

Kontrola nepotvrzuje bezpečnost nasazení. Nezkouší dostupnost portů, spojení, certifikáty, platnost klíčů, zápis dat ani obnovu záloh. Dokončete [zkoušku před předáním pracovišti](SPUSTENI.md#zkouška-před-předáním-pracovišti) se smyšlenými údaji.
