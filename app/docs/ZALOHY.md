# Záloha a obnova dat HUGO Centra

## Nejdřív nácvik

Ve složce `app` spusťte `node --test scripts/zaloha.test.mjs`. Zkouška vytvoří smyšlená data v dočasné složce, projde zálohu, kontrolu i obnovu a porovná soubory po bajtech. Nepoužívá živé Centrum. Ověřuje kopírování souborů. Správnost údajů pro provoz musí po obnově potvrdit pracoviště.

## Před zálohou i obnovou

- Postup provádí pověřený správce. Zajistěte náhradní postup pro přivolání a evidenci změn. Zastavte Centrum i všechny ostatní zápisy. Přepínačem `--offline` potvrzujete, že jste to udělali. Nástroj sám žádnou aplikaci nezastaví.
- Připravte šifrované úložiště s omezenými přístupovými právy (ACL) pro zálohu i obnovu. **Nástroj nešifruje.** Citlivé jsou také názvy souborů a jejich seznam. Omezte přístup k nadřazeným složkám ještě před spuštěním. Uchovávání, oddělené kopie a likvidaci řiďte pravidly pracoviště.
- Zkontrolujte skutečnou datovou složku (`HUGO_DATA_DIR`, jinak `app/data`). Zálohují se všechny její běžné soubory včetně podadresářů. Vynechávají se soubory začínající `.env`, soubor `.sim-tokeny.json` a přípony `.env`, `.pem`, `.key`, `.p12`, `.pfx`, `.tmp`, `.swp`, `.part`, `.lock`, `.pid` a `~`. Správce IT ukládá tajné hodnoty, klíče, certifikáty a nastavení mimo datovou složku zvlášť. Obsah souborů nástroj neanonymizuje.

## Když složku používá jiný proces

Příkazy `vytvor` a `obnov` si před kopírováním na stejném počítači rezervují obě datové složky. Při zálohování jde o původní data a budoucí podsložku `data` v záloze. Při obnově jde o podsložku `data` v záloze a novou cílovou složku. Příkaz `over` jen čte a žádnou složku nerezervuje.

Pokud se rezervace nezdaří, příkaz skončí ještě před vytvořením cíle. Zkontrolujte, zda neběží jiné Centrum, záloha nebo obnova. Počkejte na dokončení práce a ověřte odstávku. Příkaz spusťte znovu ručně. Nástroj cizí rezervaci neruší ani se sám nepokouší v práci pokračovat.

Rezervaci respektují jen verze Centra a nástroje se stejnou kontrolou na témže počítači. Starší verze, jiné programy, další počítače nebo jiné připojení téhož disku mohou stále zapisovat. Odstávku proto vždy ověřte i při použití `--offline`.

## Ruční postup

Použijte Node.js 22 nebo novější. Nahraďte ukázkové cesty úplnými místními cestami. Nadřazená složka musí existovat. Cíl musí být nový, mimo zdroj, bez odkazů a připojených podsložek. Záloha i obnova vyžadují vlastní cíl.

```text
node scripts/zaloha.mjs vytvor --offline "C:\HUGO\app\data" "E:\Zalohy\Centrum-01"
node scripts/zaloha.mjs over "E:\Zalohy\Centrum-01" OTISK
node scripts/zaloha.mjs obnov --offline "E:\Zalohy\Centrum-01" "D:\Obnova\Data-01" OTISK
```

Po prvním příkazu uložte vypsaný 64znakový otisk SHA-256 do oddělené chráněné evidence spolu s časem odstavení a verzí Centra. Ve druhém a třetím příkazu jím nahraďte `OTISK`. Kontrola ověřuje `manifest.json` a obsah složky `data` proti této hodnotě. Pokud někdo změní i uložený otisk, kontrola původ zálohy nezaručí.

Při chybě nebo přerušení nepoužívejte vzniklou složku. Zabezpečte ji, zjistěte příčinu a zvolte nový cíl. Nástroj nic nepřepisuje ani neodstraňuje. Původní data ponechte beze změny. Obnova sama Centrum nespustí ani nezmění `HUGO_DATA_DIR`.

## Před návratem do sítě

1. Obnovenou složku ověřujte s odpovídajícím vydáním Centra na izolovaném počítači bez síťových spojení a bez provozních klíčů. Zkontrolujte, že používá obnovená data. Nezapínejte přístup telefonů, bránu do sítě, tunel rodičů, odesílání upozornění ani synchronizaci s nemocničními systémy.
2. **Starší kopie může znovu povolit odvolaný přístup.** Porovnejte účty, role, oddělení a změny hesel v `uzivatele.json` s aktuální evidencí. Zkontrolujte přístupy rodin v `rodice.json` a `domov.json`. Před otevřením rozhraní znovu odvolejte neplatné přístupy a vyměňte dotčené přihlašovací údaje a tokeny.
3. Porovnejte `zarizeni.yaml`, `nastaveni.yaml`, `parovani.json`, zápůjčky a `navstevy.jsonl` se skutečnými medvídky, rodinami a odděleními. Ověřte změny od zálohy, vrácení medvídků, nevyřízená přivolání, frontu přenosů a návaznost `audit.jsonl`. Nejasnosti řešte s odpovědnou osobou ještě v izolaci.
4. Teprve po schválení pracovištěm obnovte potřebná spojení podle [postupu spuštění](SPUSTENI.md). Ověřte přihlášení, omezení podle oddělení, přivolání a odebrání přístupu. Zaznamenejte výsledek a dobu obnovy bez osobních údajů.
