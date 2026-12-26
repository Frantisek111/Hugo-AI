# Zkouška Centra bez fyzického medvídka

Používejte výhradně zkušební Centrum a smyšlené údaje. Simulátor posílá do Centra i ukázková upozornění. Třetí medvídek může vyvolat naléhavé přivolání. Pro první zkoušku stačí jeden.

## První připojení

1. Spusťte zkušební Centrum s oddělenými daty. Ve druhém terminálu ve složce `app` spusťte `npm run sim -- --pocet 1`.
2. V Nastavení otevřete **Párování medvídků**. Porovnejte adresu MAC s výpisem simulátoru, vyberte oddělení a potvrďte spárování.
3. Na obrazovce **Medvídci** vydejte medvídka smyšlenému dítěti. Rozhovor spustíte volbou **Vydat a začít**.
4. V terminálu simulátoru napište `k2` a stiskněte Enter. Tím posunete prvnímu vydanému medvídkovi vyšetření o jeden krok. Pro konkrétní záznam použijte například `k2 hugo-02`. Při volbě **Bez vyšetření** nebo neznámém kódu zůstane návštěva bez kroků.
5. V Centru ukončete návštěvu a počkejte na potvrzení vrácení. Potom ukončete simulátor pomocí Ctrl+C.

## Kam se připojí

Výchozí adresa je `ws://127.0.0.1:3001/ws/zarizeni`. Simulátor nevyhledává servery přes UDP. Po přerušení zkouší znovu jen vybranou adresu. Jiný port nastavíte například takto.

```sh
npm run sim -- --pocet 1 --rychlost 4 --url ws://127.0.0.1:3021/ws/zarizeni
```

Volba `--url` vyžaduje `ws` nebo `wss`, adresu `127.0.0.1`, `[::1]` nebo soukromou IPv4 adresu, číslo portu a cestu `/ws/zarizeni`. Na oddělené testovací síti lze výslovně zadat adresu z rozsahů `10.0.0.0/8`, `172.16.0.0/12` a `192.168.0.0/16`. Přes `ws` se údaje přenášejí nešifrovaně. Nevkládejte do adresy hesla ani další parametry.

Párování se ukládá do `.sim-tokeny.json` ve složce určené proměnnou `HUGO_DATA_DIR`, jinak ve složce `app`. Soubor obsahuje přístupové údaje. Nesdílejte ho. Po změně adresy, portu či protokolu potřebujete párování pro daný server. Staré záznamy bez adresy nelze převzít. Opakujte párování v Centru.

Aktualizace smí stáhnout soubor `.bin` z cesty `/ota/` na témže serveru a portu. Přesměrování simulátor odmítne. Firmware neinstaluje.

## Další volby

| Volba | Účinek |
| --- | --- |
| `--pocet 1` | Spustí jednoho medvídka. Lze zvolit 1 až 3, výchozí počet je 3. |
| `--rychlost 2` | Zrychlí rozhovor dvakrát. Rozsah je 0,1 až 100. Desetinné číslo zadejte s tečkou. |
| `--hned` | Zahájí rozhovor po připojení spárovaného medvídka. |
| `--dokola` | Po dokončení zahájí další rozhovor. |
| `--chyba` | Nasimuluje chybu rozpoznávání řeči. |
| `--zapomen` | Zapomene místní přístupové údaje všech simulovaných medvídků jen pro vybraný server. |

Výpis ukazuje stav simulace. Jména dětí, přepisy, vzkazy ani přístupové údaje nevypisuje. Automatické zkoušky spustíte ze složky `app` příkazem `node --import tsx --test scripts/simulator.test.ts`.
