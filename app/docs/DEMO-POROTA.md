# Tříminutová ukázka na oddělení

Sestřička převezme připravenou návštěvu, vydá medvídka, vyřídí prosbu o deku a vrátí přístroj. Použijte smyšlené údaje a jednoho medvídka v [simulátoru](SIMULATOR.md). Předem řekněte, že rozhovor i hodnocení strachu jsou součástí připraveného scénáře.

## Před příchodem účastníků

1. Na samostatném počítači připravte [zkušební Centrum](SPUSTENI.md) s vlastní prázdnou datovou složkou. Použijte výchozí místní porty. Ponechte vypnuté síťové připojení medvídků, telefony, nemocniční systém, rodičovský tunel, externí služby, bezdrátové aktualizace i režim `HUGO_DEMO`. Pro tuto ukázku ho nepotřebujete.
2. Ve složce `app` spusťte `npm start`. Otevřete [Centrum](http://127.0.0.1:8787/) a založte správce. Zkontrolujte zkušební oddělení a vytvořte osobní účet s rolí **Sestra** pouze pro toto oddělení.
3. Ve druhém okně ve stejné složce spusťte `npm run sim -- --pocet 1`. V **Nastavení → Obecné → Párování medvídků** porovnejte adresu MAC s výpisem. Zvolte **Spárovat**. Nastavte název „Bruno“, zkušební oddělení a místnost „Pokoj 1“.
4. Odhlaste se a přihlaste se jako sestra. Změňte dočasné heslo. Zvolte **Návštěvy → Nová návštěva**. Zadejte „Ema“, 6 let, **Odběr krve** a zvolte **Založit návštěvu**. Otevřete obrazovku **Medvídci**. Ověřte čekající návštěvu a volného Bruna. Sdílejte pouze toto okno.

## Během ukázky

| Čas | Co ukázat | Co si ověřit |
| --- | --- | --- |
| 0:00 | U Emy zvolte **Vydat medvídka**. Zkontrolujte vyšetření a místnost. Pomocí **Další** přejděte k profilu a potvrďte **Vydat a začít**. | Ema zmizí z čekajících návštěv. Na kartě Bruna najdete její jméno a vyšetření. |
| 0:40 | Počkejte na prosbu o deku. Převezměte ji tlačítkem **Vyřizuji** a po předvedení vyřízení zvolte **Vyřešeno**. | Na kartě je vidět, kdo se prosby ujal. |
| 1:10 | Začněte přípravou. Procházejte kroky na kartě až k **Hotovo**. Jeden krok můžete posunout zadáním `k2` a Enter v okně simulátoru. | Po každém kroku vyčkejte na potvrzení. Ukažte hodnocení před a po, jen pokud obě skutečně dorazila. |
| 2:10 | Otevřete **Výsledky**. Zkontrolujte oddělení, časové období a počet srovnatelných návštěv. | Hodnoty ze simulátoru pouze ukazují, jak se odpovědi zobrazí. Z této ukázky nelze hodnotit účinnost Huga. |
| 2:35 | Na obrazovce **Medvídci** zvolte **Vrátit medvídka**. Zkontrolujte dítě, označení přístroje a místo. Potvrďte **Vrátit a smazat údaje**. | Teprve po potvrzení smazání a novém hlášení klidu se Bruno opět nabídne k vydání. |

Pokud se spojení přeruší, nepokračujte podle časového plánu. Ověřte aktuální návštěvu a stav po obnovení. Chybějící odpověď ponechte bez hodnoty. Po potvrzeném vrácení ukončete simulátor pomocí Ctrl+C, odhlaste se a stejným způsobem zastavte Centrum.

Pro ověření fyzického zařízení použijte [samostatný postup](TEST-SE-SKUTECNYM-MEDVIDKEM.md). Přípravu dítěte můžete předvést zvlášť v [aplikaci Nebojím se](../nebojim-se/README.md) bez připojení ke skutečné návštěvě.
