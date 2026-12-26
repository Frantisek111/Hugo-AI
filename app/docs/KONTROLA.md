# Kontrola HUGO Centra před spuštěním

Po [přípravě aplikace](SPUSTENI.md), při aktualizaci a po změně nastavení spusťte ve složce `app` následující příkaz. Použijte stejný účet počítače a stejné proměnné prostředí jako při `npm start`.

```sh
node --import tsx scripts/kontrola.ts
```

Kontrola běží bez připojení k síti. Nic neinstaluje, nespouští Centrum ani neupravuje data. Čte nastavení z prostředí, souboru `.env` a souboru `nastaveni.yaml` nebo jeho vzoru. U účtů, medvídků a provozních záznamů ověřuje pouze údaje o souborech. Nevypisuje klíče, adresy služeb, cesty k soukromým souborům ani obsah chybných řádků.

## Jak postupovat podle výsledku

| Návratový kód | Význam | Další krok |
| --- | --- | --- |
| `0` | Kontrola nenašla překážku spuštění. | Projděte všechna upozornění **POZOR**. Řádky **INFO** shrnují porty a povolená připojení. |
| `1` | **CHYBA** označuje problém se spuštěním nebo riziko pro data. | Před nasazením opravte uvedené nastavení a kontrolu zopakujte. |
| `2` | Kontrolu se nepodařilo dokončit. | Ověřte místní cesty, oprávnění ke čtení a typ souborů. Použijte běžné soubory bez odkazů. |

Příkaz potřebuje připravené závislosti včetně `tsx` a Node.js alespoň 20. Doporučená verze je 22 nebo novější. Pokud se nástroj vůbec nespustí, ověřte instalaci podle [příručky pro spuštění](SPUSTENI.md).

## První instalace a aktualizace

- **První instalace.** Chybějící soubory YAML doplní až Centrum ze vzorů. Po spuštění vytvořte osobní účet správce přímo u počítače Centra a ověřte seznam oddělení.
- **Aktualizace.** Pokud kontrola hlásí první instalaci, i když už Centrum používáte, nepokračujte. Ověřte `HUGO_DATA_DIR`, účet služby a [zálohu](ZALOHY.md). Při chybějícím souboru účtů vedle dřívějších záznamů nejprve prověřte původ dat. Samotná přítomnost souboru nepotvrzuje platnost účtů.
- **Uložení dat.** Výchozí složka je `app/data`. Datovou složku a soubor `.env` držte mimo `dist`. Do datové složky neumisťujte ani samotný adresář `dist`. Případný `HUGO_ENV_FILE` nastavte přímo v prostředí služby. Pro port a přístup z telefonu mají běžně přednost proměnné prostředí. Pro bránu a externí služby mají přednost hodnoty ze souboru.
- **Sestavení a porty.** Kontrola hledá vstupy obou webových rozhraní a `relay/cesty.json`. Centrum a brána používají dva různé porty v rozsahu 1024 až 65535. Výchozí hodnoty jsou 8787 a 3001. Změnu portu Centra promítněte i do místní proxy.

## Volitelná připojení

Místní provoz nevyžaduje externí služby. Před předáním ověřte u správce pracoviště, která připojení jsou schválená.

- Přístup z telefonu vyžaduje `HUGO_MOBIL=1` a jednu adresu HTTPS v `HUGO_MOBIL_ORIGIN`. Chybná adresa ponechá přístup vypnutý. Ověřte stejnou adresu v obou aplikacích Android a nastavení proxy.
- Pro rodiče vyplňte společně `RODIC_URL`, `RELAY_URL` a `RELAY_TOKEN` podle [návodu k tunelu](../relay/README.md), nebo nechte všechny tři hodnoty prázdné. Neúplný tunel zastaví spuštění.
- Při `HUGO_BEAR_LAN=1` oddělte síť medvídků a zkontrolujte firewall. `HUGO_LOCAL_ONLY=1` ponechá bránu pouze na počítači Centra.
- `HUGO_AI_ALLOWED` řídí externí služby AI a hlasu. Klíče v již nahraném firmwaru zkontrolujte zvlášť. U oznámení ntfy ověřte `HUGO_NTFY`, soukromé téma, adresu HTTPS a zapnutí v nastavení. Pro IRIS ověřte účet, jediné oddělení a místní připojení SQL. Ukázky ponechte vypnuté.

Kontrola nepotvrzuje bezpečnost nasazení. Nezkouší dostupnost portů, spojení, certifikáty, platnost klíčů, zápis dat ani obnovu záloh. Dokončete [zkoušku před předáním pracovišti](SPUSTENI.md#zkouška-před-předáním-pracovišti) se smyšlenými údaji.
