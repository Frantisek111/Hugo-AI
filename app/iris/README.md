# Místní ukázka IRIS pro Centrum

Používejte jen na odděleném vývojovém počítači se smyšlenými údaji. Na nemocničním serveru ani nad kopií skutečné databáze tyto příkazy nespouštějte. Ani štítek kontejneru nedokáže ověřit původ uložených dat.

## Než začnete

1. Ověřte v Docker Desktop nebo pomocí `docker context show` a `docker context inspect`, že používáte vlastní místní Docker. Zkontrolujte také případné proměnné `DOCKER_HOST` a `DOCKER_CONTEXT`. Vzdálený server ani přesměrovaný socket nepoužívejte. [Kontexty Dockeru](https://docs.docker.com/engine/manage-resources/contexts/)
2. Ověřte, že jméno `hugo-iris`, projekt Compose a jeho svazek `hugo-iris-data` patří výhradně této ukázce. **Pokud už instalace existuje, nejdřív proveďte kontrolu před spuštěním starší ukázky.**
3. Zkontrolujte obraz. Výchozí volbou je `containers.intersystems.com/intersystems/irishealth-community:latest-em`. Pro opakované spuštění se stejnou verzí použijte v `IRIS_IMAGE` ověřený konkrétní obraz. Ověřte jeho licenční a systémové podmínky.
4. Pracujte v novém terminálu bez produkčních voleb a přístupových údajů. `HUGO_DEMO=1` nastavte jen v tomto terminálu. Nepřidávejte ho do společného nastavení služby.

## Příprava terminálu

Příkazy spouštějte ze složky `app`. V PowerShellu nastavte `$env:HUGO_DEMO = '1'`, v Bash použijte `export HUGO_DEMO=1`. Oba příkazy vyžadují přesně tuto hodnotu v prostředí procesu. Přijmou pouze nenastavený nebo prázdný `NODE_ENV`, `development` nebo `test`. Produkční nastavení neměňte kvůli ukázce.

Skripty nečtou souhlas ze souboru `.env`. Spouštěcí skript vypíná i [automatické načtení souboru v Compose](https://docs.docker.com/compose/how-tos/environment-variables/envvars/#compose_disable_env_file). Pokud jste dříve měli `COMPOSE_PROJECT_NAME` nebo `IRIS_IMAGE` v souboru, nastavte původní hodnoty znovu přímo v terminálu. Jinak se použije [výchozí projekt podle složky](https://docs.docker.com/compose/how-tos/project-name/) `iris` a výchozí obraz.

Oba příkazy ověří místní unixový socket nebo místní pojmenovanou rouru Windows. Odmítnou současné nastavení `DOCKER_HOST` a `DOCKER_CONTEXT`. Přímé spuštění přes `docker compose up` tyto kontroly obchází.

## Kontrola před spuštěním starší ukázky

1. V Docker Desktop ověřte u původního kontejneru `hugo-iris` projekt Compose, obraz a skutečný název svazku připojeného do `/durable`. Datový adresář zůstává `/durable/iris`. Pokud kontejner chybí a svazek zůstal, ověřte jeho přiřazení v záznamu o instalaci. Při pochybnostech o původu dat nepokračujte.
2. V čistém terminálu s hodnotami pro ukázku, bez `COMPOSE_ENV_FILES` a jiných doplňkových voleb Compose, nastavte pro ruční kontrolu také `COMPOSE_DISABLE_ENV_FILE=1`. Ze složky `app` spusťte `docker compose -f iris/docker-compose.yml config --format json`. [Náhled konfigurace Compose](https://docs.docker.com/reference/cli/docker/compose/config/) ukáže výsledný projekt v `name`, obraz v `services.iris.image` a název svazku v `volumes.hugo-iris-data.name`. Všechny tři hodnoty porovnejte s původní instalací. Jiný projekt může použít jiný svazek. Při neshodě ukázku nespouštějte.
3. Pořiďte konzistentní zálohu podle pokynů pro danou verzi IRIS a ověřte možnost obnovy. Skript zálohu nevytváří, data nemaže a svazek nevyměňuje. Starší kontejner bez štítku nepřeznačujte ručně. [Compose při změně konfigurace znovu vytvoří kontejner a zachová připojené svazky](https://docs.docker.com/reference/cli/docker/compose/up/). Počítejte s krátkým přerušením.

## Oddělení od nemocničního systému

Propojení v režimu [Pouze čtení](../docs/SPUSTENI.md#nemocniční-systém) nepoužívá SQL ani frontu zápisů. V samostatné místní ukázce s vývojovým Centrem, `HUGO_DEMO=1`, `IRIS_ENABLED=1` a místním FHIR i SQL se naopak zápisy spouštějí automaticky. Použijte čistou datovou složku pro tuto ukázku. V **Nastavení → Integrace** musí být označení **Místní ukázka**.

První spuštění nové ukázky zařazuje návštěvy od okamžiku jejího spuštění. Další spuštění se stejnou složkou navazuje na uložený začátek. Fronta a mapa klíčů leží v podsložce `iris-ukazka` dat Centra. Nikdy sem nekopírujte starou frontu ani nepoužívejte data oddělení.

## Spuštění a příprava FHIR

```sh
npm run iris:up
```

Příkaz `node iris/spustit-demo.mjs` volá Compose nad původním souborem `iris/docker-compose.yml`. Úspěch znamená, že Docker přijal požadavek na spuštění. U starší ukázky před přípravou FHIR znovu porovnejte připojený svazek s původním. Při neshodě nepokračujte.

Vyčkejte na dokončení startu IRIS. Pokud obraz požaduje změnu hesla nebo přihlášení, vyřešte ji v místní ukázce podle pokynů dodavatele. Skript účty ani platnost hesel nemění. Nepoužívejte pro ukázku nemocniční přihlašovací údaje.

```sh
npm run iris:fhir
```

Příkaz `iris:fhir` podle jména najde úplné ID kontejneru, potom pod stejným ID ověří štítek `cz.hugo.iris-demo=1`, službu Compose `iris`, běh, vypnutý automatický restart a zveřejněné porty. Příkaz pro IRIS spustí jen pod tímto ID. Samotný soubor `init/fhir-setup.script` nespouštějte ručně.

Pokud prostor `FHIRSERVER` chybí, skript ho vytvoří a připraví v něm cestu `/fhir/r4` pro balíček `hl7.fhir.r4.core@4.0.1`. V existujícím prostoru pouze ověřuje registraci cesty. Chybějící nebo rozpracovanou instalaci automaticky neopravuje. Postup vychází z [instalace FHIR podle InterSystems](https://docs.intersystems.com/irisforhealthlatest/csp/docbook/DocBook.UI.Page.cls?KEY=HXFHIRINS_server_install_new).

K zastavení ukázky vyberte v Docker Desktop ověřený místní kontejner `hugo-iris` a zastavte ho. Ponechte svazek na místě a zavřete terminál. Po restartu počítače se ukázka sama nespustí.

## Co ověřit ručně

- [Publikování portů](https://docs.docker.com/engine/network/port-publishing/) je omezené na IPv4 adresu `127.0.0.1`. Webové rozhraní a FHIR používají port `52773`, SQL port `1972`. Zkontrolujte také pravidla sítě a další místní uživatele. Nepřesměrovávejte tyto porty do sítě.
- Úspěch příkazu `iris:fhir` potvrzuje registraci cesty v IRIS. Samostatně zkontrolujte přihlášení, oprávnění a odpověď místního cíle `http://127.0.0.1:52773/fhir/r4/metadata`. Ověřte, že jde o očekávaný server a verzi FHIR R4. Spojení přes SQL vyžaduje vlastní zkoušku.
- Při selhání se nevypisuje obsah odpovědi Dockeru ani IRIS. Jednotlivé kontroly mají nejvýše deset sekund, každý příkaz celkem nejvýše pět minut. Po vypršení limitu může práce uvnitř kontejneru pokračovat. Před dalším pokusem zkontrolujte stav v místním portálu. Neodstraňujte data kvůli chybě přípravy.
- Příkaz `node --test iris/spustit-demo.test.mjs iris/nastavit-fhir.test.mjs` ověří soubor Compose a oba skripty s náhradou Dockeru. Testy nespouštějí Docker ani IRIS. Skutečné načtení obrazu, chování terminálu ObjectScript, instalační metody a dostupnost balíčku v konkrétní verzi IRIS zůstávají k ověření na odděleném ukázkovém počítači.
