# Obsah aplikace (texty o vyšetřeních)

Všechny texty o výkonech jsou v jednom souboru: [`procedures.ts`](procedures.ts).

- `dite`: co řekne Hugo dítěti (stejné znění jako na medvídkovi, viz `PROTOCOL.md`, oddíl 7 a 8),
- `rodic`: totéž pro dospělé, tipy „Jak pomoct“,
- `otazka`: kvízová otázka na konci lekce (jedna správná odpověď).

**Zdravotnické formulace musí před skutečným použitím zkontrolovat sestry FN Brno (Dětská nemocnice).**
Aplikace záměrně neuvádí žádné časy v minutách, dávky, lačnění, léky ani znecitlivující masti. Na tyto věci
odkazuje rámeček „Řiďte se pokyny od lékaře / FN Brno“.

Po úpravě textů pro dítě znovu vygenerujte hlas: `npm run audio` (přegeneruje jen chybějící soubory,
změněné texty smažte z `assets/audio/` ručně, nebo spusťte `npm run audio -- --vse`).
