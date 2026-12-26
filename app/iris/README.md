# Místní ukázka IRIS pro Centrum

Používejte jen na odděleném vývojovém počítači se smyšlenými údaji. Na nemocničním serveru ani nad kopií skutečné databáze tyto příkazy nespouštějte. Ani štítek kontejneru nedokáže ověřit původ uložených dat.

## Než začnete

1. Ověřte v Docker Desktop nebo pomocí `docker context show` a `docker context inspect`, že používáte vlastní místní Docker. Zkontrolujte také případné proměnné `DOCKER_HOST` a `DOCKER_CONTEXT`. Vzdálený server ani přesměrovaný socket nepoužívejte. [Kontexty Dockeru](https://docs.docker.com/engine/manage-resources/contexts/)
2. Ověřte, že jméno `hugo-iris`, projekt Compose a jeho svazek `hugo-iris-data` patří výhradně této ukázce. **Pokud už instalace existuje, nejdřív postupujte podle části o zachování dat níže.**
3. Zkontrolujte obraz. Výchozí volbou je `containers.intersystems.com/intersystems/irishealth-community:latest-em`. Pro opakované spuštění se stejnou verzí použijte v `IRIS_IMAGE` ověřený konkrétní obraz. Ověřte jeho licenční a systémové podmínky.
4. Pracujte v novém terminálu bez produkčních voleb a přístupových údajů. `HUGO_DEMO=1` nastavte jen v tomto terminálu. Nepřidávejte ho do společného nastavení služby.

## První spuštění

Příkazy spouštějte ze složky `app`. V PowerShellu nastavte `$env:HUGO_DEMO = '1'`, v Bash použijte `export HUGO_DEMO=1`.

```sh
npm run iris:up
```

Vyčkejte na dokončení startu IRIS. Pokud obraz požaduje změnu hesla nebo přihlášení, vyřešte ji v místní ukázce podle pokynů dodavatele. Skript účty ani platnost hesel nemění. Nepoužívejte pro ukázku nemocniční přihlašovací údaje.

```sh
npm run iris:fhir
```

Příkaz `iris:up` volá přímo Compose. [Povinná proměnná v Compose](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/) vyžaduje neprázdnou hodnotu. Compose samo neověřuje produkční režim ani místní kontext. Před spuštěním je tedy zkontrolujte. Příkaz `iris:fhir` navíc vyžaduje přesně `HUGO_DEMO=1` v prostředí procesu. Přijme pouze nenastavený nebo prázdný `NODE_ENV`, `development` nebo `test`. Nečte soubor `.env` Centra.

Skript vyžaduje místní unixový socket nebo místní pojmenovanou rouru Windows. Odmítne i současné nastavení `DOCKER_HOST` a `DOCKER_CONTEXT`. Podle jména najde úplné ID kontejneru, potom pod stejným ID ověří štítek `cz.hugo.iris-demo=1`, službu Compose `iris`, běh, vypnutý automatický restart a zveřejněné porty. Příkaz pro IRIS spustí jen pod tímto ID. Samotný soubor `init/fhir-setup.script` nespouštějte ručně.

Pokud prostor `FHIRSERVER` chybí, skript ho vytvoří a připraví v něm cestu `/fhir/r4` pro balíček `hl7.fhir.r4.core@4.0.1`. V existujícím prostoru pouze ověřuje registraci cesty. Chybějící nebo rozpracovanou instalaci automaticky neopravuje. Postup vychází z [instalace FHIR podle InterSystems](https://docs.intersystems.com/irisforhealthlatest/csp/docbook/DocBook.UI.Page.cls?KEY=HXFHIRINS_server_install_new).

## Zachování existujícího svazku a starší kontejner bez štítku

- Před změnou si poznamenejte skutečný název projektu Compose, obraz a název svazku připojeného do `/durable`. Název svazku může obsahovat předponu projektu. Datový adresář zůstává `/durable/iris`. Pokud si původem dat nejste jistí, zastavte se a požádejte správce.
- U ověřené ukázky pořiďte konzistentní zálohu podle pokynů pro danou verzi IRIS a ověřte možnost obnovy. Pro další spuštění ponechte stejný projekt, cestu k souboru Compose, obraz i svazek. Nezaměňujte účet nebo kontext Dockeru. Starší kontejner nepřeznačujte ručně.
- Se správným projektem a nastavením ukázky spusťte `npm run iris:up`. [Compose při změně konfigurace znovu vytvoří kontejner a zachová připojené svazky](https://docs.docker.com/reference/cli/docker/compose/up/). Počítejte s krátkým přerušením. Před `npm run iris:fhir` znovu porovnejte skutečný název svazku s původním. Pokud jméno kontejneru patří jinému projektu nebo se svazek změnil, nepokračujte.
- Svazek nemažte ani neobnovujte jeho obsah automaticky. K zastavení ukázky ze složky `app` použijte `docker compose -f iris/docker-compose.yml stop`, dokud je proměnná ukázky nastavená. Pak zavřete terminál. Po restartu počítače se ukázka sama nespustí.

## Co ověřit ručně

- [Publikování portů](https://docs.docker.com/engine/network/port-publishing/) je omezené na IPv4 adresu `127.0.0.1`. Webové rozhraní a FHIR používají port `52773`, SQL port `1972`. Zkontrolujte také pravidla sítě a další místní uživatele. Nepřesměrovávejte tyto porty do sítě.
- Úspěch potvrzuje registraci cesty v IRIS. Samostatně zkontrolujte přihlášení, oprávnění a odpověď místního cíle `http://127.0.0.1:52773/fhir/r4/metadata`. Ověřte, že jde o očekávaný server a verzi FHIR R4. Spojení přes SQL vyžaduje vlastní zkoušku.
- Při selhání se nevypisuje obsah odpovědi Dockeru ani IRIS. Jednotlivé kontroly mají nejvýše deset sekund, celá příprava pět minut. Po vypršení limitu může práce uvnitř kontejneru pokračovat. Před dalším pokusem zkontrolujte stav v místním portálu. Neodstraňujte data kvůli chybě přípravy.
- Příkaz `node --test iris/nastavit-fhir.test.mjs` ověří soubor Compose a rozhodování skriptu s náhradou Dockeru. Testy nespouštějí Docker ani IRIS. Skutečné načtení obrazu, chování terminálu ObjectScript, instalační metody a dostupnost balíčku v konkrétní verzi IRIS zůstávají k ověření na odděleném ukázkovém počítači.
