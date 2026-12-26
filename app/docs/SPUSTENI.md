# Spuštění HUGO Centra na počítači oddělení

Web pro personál i jeho API obsluhuje jeden proces na počítači Centra. Ve výchozím nastavení se k němu připojíte jen na tomto počítači. Přístup z telefonů vyžaduje samostatné nastavení níže. Zprovoznění medvídků a rodičovské služby popisuje [hlavní příručka](../README.md).

## Příprava a aktualizace

1. Vyhraďte Centru účet operačního systému s přístupem k aplikaci, její složce dat a souboru `.env`. Omezte přístup ostatních uživatelů. Před aktualizací zastavte Centrum, zálohujte data i nastavení chráněným postupem pracoviště a ověřte, že je umíte obnovit.
2. Nainstalujte podporovanou verzi Node.js s npm. Doporučujeme Node.js 22 nebo novější. Pracujte ve složce `app`. Při první instalaci vytvořte ze souboru `.env.example` vlastní `.env`. Při aktualizaci zachovejte dosavadní nastavení a zkontrolujte nové volby.
3. Po instalaci i po každé změně vydání připravte obě rozhraní. Instalace vychází ze souboru `package-lock.json`. Ponechte i vývojové nástroje, protože spouštěč používá `tsx`.

```sh
npm ci --include=dev
npm run build
```

Zkontrolujte, že oba příkazy uspěly. Na počítači ponechte celou aplikaci včetně `src`, `node_modules`, `relay/cesty.json` a `dist`. Do `dist` neukládejte data, klíče, zálohy ani odkazy do jiných složek.

## Běžné spuštění

Ve Windows spusťte `app\start.bat`. Na ostatních systémech nebo v příkazovém řádku spusťte ve složce `app` příkaz `npm start`. Spouštěč nastaví provozní režim a použije připravené soubory. Pokud sestavení chybí, dokončete přípravu výše. Okno ponechte otevřené. K ukončení použijte Ctrl+C.

Na počítači Centra otevřete [HUGO Centrum](http://127.0.0.1:8787/). Pokud jste změnili `HUGO_API_PORT`, použijte port uvedený při spuštění. Vytvořte prvního správce přímo na počítači Centra. Založte samostatné účty pro personál a přidělte jim oddělení. Správa zůstává dostupná pouze na tomto počítači.

Příkaz `npm run dev` spouští vývojový server. Při zapnutém `HUGO_MOBIL` může zpřístupnit vývojové rozhraní na portu 5173 po HTTP. Používejte jej pouze na oddělené testovací síti se smyšlenými údaji.

## Volitelný přístup z telefonů po HTTPS

Bez telefonů ponechte `HUGO_MOBIL=0`. Pro připojení pověřte správce nemocniční sítě nastavením jednoho jména a certifikátu, kterému důvěřují cílové telefony. Příklad používá vyhrazené ukázkové adresy.

```dotenv
HUGO_MOBIL=1
HUGO_MOBIL_ORIGIN=https://centrum.nemocnice.example
```

1. V interním DNS nasměrujte jméno na počítač Centra. V `.env` nastavte přesnou adresu HTTPS. Místo jména můžete uvést úplnou adresu IPv4, pokud pro ni certifikát platí. Nepřidávejte cestu, údaje uživatele ani parametry. Adresy localhost a zpětné smyčky jsou vyhrazené počítači. Při chybné nebo chybějící adrese přístup z oddělení zůstane vypnutý.
2. Na **tomtéž počítači** připravte Caddy podle [vzorové konfigurace](../deploy/Caddyfile). Na řádku `bind` uveďte IP adresu počítače v síti oddělení. Na obou místech změňte ukázkové jméno na skutečné. Upravte cesty k certifikátu a privátnímu klíči. Přístup ke klíči omezte na službu proxy. Při jiném portu než 443 přidejte stejný port do adresy HTTPS v nastavení Centra, v telefonu, v adrese webu Caddy i v pevné hlavičce `Host`, například `centrum.nemocnice.example:8443`.
3. Caddy předává požadavky na `127.0.0.1:8787`. Port upravte podle `HUGO_API_PORT`. Pro všechny požadavky musí proxy nastavit **pevnou hlavičku Host se jménem oddělení**. Nikdy do ní nevkládejte adresu místního serveru ani hodnotu od klienta. Nepovolujte ukládání obsahu do mezipaměti proxy ani zpožďování proudu `/api/udalosti`. Vynechte adresy s parametry, cookies, hlavičky i těla požadavků z provozních záznamů.
4. Před spuštěním ověřte upravený soubor například příkazem `caddy validate --config deploy/Caddyfile --adapter caddyfile`. Povolte přístup na port HTTPS pouze ze spravované sítě oddělení. Nevystavujte do ní porty 8787 a 5173. Rodičovská služba a brána pro medvídky mají vlastní nastavení.
5. Restartujte Centrum a spusťte ověřenou konfiguraci Caddy. Pro obě aplikace Android nastavte při sestavení stejnou adresu HTTPS jako v `HUGO_MOBIL_ORIGIN`. Po instalaci na telefonu zkontrolujte zobrazenou adresu. První aplikace načítá `/`, druhá `/mobile-v2/web/`. Při chybě důvěry zkontrolujte jméno, platnost certifikátu a celý řetězec na telefonu. Ověření certifikátu ponechte zapnuté.

## Zkouška před předáním pracovišti

- Na počítači a v obou aplikacích pro Android použijte zkušební účty a smyšlená data. Ověřte přihlášení, správné oddělení, zamčení po nečinnosti a odhlášení. Na telefonu ověřte, že nelze provést správu ani s účtem správce.
- Ověřte přivolání, přerušení sítě, návrat z uspání a přijetí dalšího přivolání. Zkontrolujte soukromí zamčené obrazovky. S pracovištěm dohodněte postup při výpadku spojení nebo počítače.
- Zkontrolujte omezení přístupu ze sítě, záznamy proxy a obnovu certifikátu. Při vypnutí přístupu zastavte proxy, nastavte `HUGO_MOBIL=0` a restartujte Centrum, aby skončila i již otevřená spojení.
