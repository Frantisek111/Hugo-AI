# Jak předvést HUGO porotě za 3 minuty

Cíl: ukázat, že medvídek je **pomocník sestry u vyšetření s měřitelným výsledkem**: vede dítě krok za krokem, dýchá s ním, zeptá se na strach před a po, sestře předá souhrn a mluví i s dítětem, které neumí česky.

## Příprava (10 minut předem, porota nevidí)

1. Spusťte aplikaci (`start.bat`) a přihlaste se jako správce.
2. Připojte medvídka:
   - **skutečný medvídek:** zapněte ho ve stejné Wi-Fi. V Nastavení → Párování klikněte **Spárovat** a vyplňte název, oddělení a pokoj;
   - **bez medvídka:** v druhém okně spusťte `npm run sim -- --pocet 1`. Do tohoto okna se pak píše „k2“ a Enter, což je jako stisk tlačítka K2 na medvídkovi.
3. Ve Výsledcích už má být aspoň jedno dokončené vyšetření. Jinak předem jednou projděte celý odběr (kroky 2–5 níže), aby graf nebyl prázdný.
4. Klikněte jednou kamkoli do aplikace (na počítači i na projektoru): prohlížeč pustí zvuk upozornění až po prvním kliknutí.
5. Druhý monitor nebo projektor: otevřete **Prezentace**, vyberte medvídka a klikněte **Spustit prezentaci**. Notebook nechte na Přehledu.

## Scénář (3 minuty)

| Čas | Co udělat | Co říct |
|---|---|---|
| 0:00 | Přehled: karta medvídka → **Vydat dítěti**. Jméno „Olena“, věk 7, vyšetření **Odběr krve**, jazyk **Ukrajinština**, zaškrtnout *začít hned*. | „Sestra vydá medvídka dítěti. Olena je z Ukrajiny a česky nemluví.“ |
| 0:20 | Ukázat projektor: vlevo běží rozhovor ukrajinsky a pod každou větou je šedě „Česky: …“. | „Hugo mluví s dítětem jeho jazykem, sestra všemu rozumí.“ |
| 0:40 | Karta medvídka → **Zahájit vyšetření**. Krok **Příprava**: Hugo se zeptá, jak moc se dítě bojí (0–5 na prstech). Na projektoru se objeví **Strach před 4**. | „Strach hlásí dítě samo, medvídek se ho zeptá. To je naše měření.“ |
| 1:00 | **Mezerník** → Gumička → Dezinfekce. Další krok můžete posunout i tlačítkem K2 na medvídkovi (nebo „k2“ v simulátoru) a aplikace se sama srovná. | „Sestra má ruce u dítěte. Krok posune jedním tlačítkem na medvídkovi nebo mezerníkem.“ |
| 1:20 | **Vpich**: na projektoru se objeví dýchací kruh (4 s nádech, 4 s výdech) a nápis „Hugo vede dýchání“. | „V nejhorší chvíli Hugo dýchá s dítětem.“ |
| 1:40 | Na kartě **Vyšetření** do pole **Zpráva pro dítě** napište „Jsi moc statečná, už to bude.“ a klikněte **Odeslat**. Pod polem je poznámka „Medvídek zprávu přeloží do ukrajinštiny.“ | „Sestra napíše česky, medvídek to dítěti řekne ukrajinsky.“ |
| 2:00 | **Mezerník** → Hotovo. Hugo se zeptá znovu. Na projektoru se objeví velké **4 → 1**, zeleně, „Strach klesl o 3 body (o 75 %)“. | „Hotovo. Strach klesl ze 4 na 1.“ |
| 2:15 | V detailu se nahoře objeví karta **Předání**: tři řádky pro další sestru, tlačítka Kopírovat a Vytisknout. | „Další sestra hned ví, co dítěti pomohlo a na co si dát pozor.“ |
| 2:30 | Menu → **Výsledky**: průměr před a po, snížení v bodech a procentech, graf před a po u každého dítěte, filtr oddělení, Export CSV. | „Tohle nemocnice potřebuje: měřitelný účinek, ne pocit.“ |
| 2:50 | Volitelně: Nastavení → Záznam činností. Každý krok, zpráva dítěti (bez textu) i export jsou zapsané. Sestra vidí jen svá oddělení. | „Všechno zůstává v nemocnici a každá akce je dohledatelná.“ |

## Když se něco pokazí

- **Kroky se neposouvají:** medvídek musí být online (zelená tečka) a vydaný dítěti.
- **Strach se neobjeví:** dítě odpovídá na otázku medvídka. V simulátoru přijde „před“ po kroku Příprava a „po“ asi 3 s po kroku Hotovo.
- **Přivolání sestry během ukázky:** obrazovka krátce zčervená a ozve se zvuk. Klikněte **Jdu tam**. Zvuk přivolání nejde ztlumit, to je záměr.
- **Prezentace ukončíte** klávesou Esc nebo tlačítkem **Ukončit prezentaci**.
