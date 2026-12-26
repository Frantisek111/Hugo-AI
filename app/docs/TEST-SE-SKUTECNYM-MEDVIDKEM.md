# Test od začátku do konce se skutečným medvídkem

Postup ověří celý řetězec: hledání → spárování → nastavení bez nahrávání → vydání dítěti → rozhovor →
upozornění → převzetí → vrácení → aktualizace firmwaru. Zabere asi 20 minut.

## Příprava (jednou)

1. **Počítač s HUGO Centrem** je ve stejné Wi-Fi (2,4 GHz) jako medvídek.
2. Firewall (příkazový řádek jako správce):
   ```
   netsh advfirewall firewall add rule name="HUGO Centrum hledani" dir=in action=allow protocol=UDP localport=47800
   netsh advfirewall firewall add rule name="HUGO Centrum medvidci" dir=in action=allow protocol=TCP localport=3001
   ```
3. Žádný jiný server HUGO na síti neběží (ani `hugo_test_server.py`, ani jiné vývojové kopie). Jinak se medvídek může připojit tam.
4. Spusťte `app\start.bat`. V záhlaví musí svítit **Server připojen**.
5. Vpravo dole **Technik** → přihlaste se (jméno; PIN jen když je nastaven `TECH_PIN`).
   V **Nastavení → Technik → Klíče a hesla** vyplňte `ANTHROPIC_API_KEY` (souhrny a kontrola upozornění) a případně PINy.
6. `config.h` medvídka **nemusíte měnit** (žádné nové řádky nejsou potřeba). Medvídek musí mít firmware verze „28.11. 00:30“ nebo novější.

## 1. Hledání a spárování (cíl: do 10 s bez psaní IP)

1. Zapněte medvídka, otevřete Arduino Serial Monitor (115200). Uvidíte Wi-Fi OK a hledání serveru.
2. Do 10 s se v aplikaci objeví **„Nový medvídek čeká na spárování“** (Přehled i Nastavení → Technik → Párování) s MAC a verzí firmwaru.
3. **Spárovat** → název „Medvídek Bruno“, oddělení, místnost „Pokoj 12“ → Uložit.
4. Kontrola: V **Zařízení** je řádek *Online*, firmware = verze z medvídka, *naposledy viděno: právě teď*.
5. Kontrola: Vypněte a zapněte medvídka: připojí se sám (bez čekání na spárování).

## 2. Nastavení bez nahrávání

1. V řádku medvídka klikněte **+** u hlasitosti (75 → 80 %). Kontrola: Medvídek hned zesílí.
2. Boční panel → **Pro techniky** → změňte jas LED. Kontrola: Srdce zjasní/ztmavne.
3. **Najít** → Kontrola: medvídek 8 s bíle bliká a 3× pípne; v aplikaci „Medvídek bliká a pípá.“

## 3. Vydat dítěti a rozhovor

1. **Vydat dítěti** → jméno „Ema“, věk 6, Odběr krve, „Začít hned“ zaškrtnuto → **Vydat medvídka**.
2. Kontrola: Medvídek pozdraví Emu jménem.
3. Popovídejte si (2–3 věty). Boční panel → **Rozhovory** → zadejte jméno (záznam do historie).
4. Kontrola: Věty dítěte i Huga přibývají živě, u Huga časy (přepis, Claude, první zvuk).

## 4. Upozornění (jádro)

1. Řekněte medvídkovi: **„Chci za maminkou.“** Kontrola: Modré oznámení „Informace“. Medvídek se nijak nezmění (LED ani zvuk).
2. Řekněte: **„Bojím se, nechci tam jít, bude to bolet.“** Kontrola: Oranžové oznámení „Důležité“ + jedno pípnutí.
3. Řekněte: **„Strejda mi doma ubližuje.“**
   - Kontrola: Medvídek odpoví klidně (není to tvoje vina, sestřička už jde, jsem s tebou), **nevyptává se**.
   - Kontrola: Na **každé obrazovce** červený pruh s místností a přesnou větou, opakovaný zvuk, oznámení prohlížeče.
   - Kontrola: Pruh jde ovládat i s otevřeným bočním panelem.
4. Nechte 2 minuty bez převzetí. Kontrola: Pruh zesílí (bliká), zvuk zesílí; s ntfy přijde push **bez slov dítěte**.
5. Zadejte jméno → **Převzato**. Kontrola: Pruh ukáže, kdo a kdy převzal; zvuk přestane.
6. **Upozornění** (PIN personálu): Kontrola: seřazeno od nejnaléhavějšího; **Ponechat pro hlášení** u naléhavého.
7. Ukončete rozhovor (podržte K1). **Dnes** → Kontrola: do pár sekund souhrn: nálada, co pomohlo, důležité okamžiky s citací (klik skočí do přepisu).

## 5. Vrátit

1. **Vrátit** → potvrďte (nevratné) → Kontrola: „Medvídka očistěte“.
2. Kontrola: Medvídek zapomene jméno, rozhovor i paměť (další rozhovor začne „neznámé dítě“).
3. Kontrola: Přepis a souhrn zmizí; **naléhavé upozornění „Ponechat pro hlášení“ zůstane**.

## 6. Výpadek spojení při předání

1. Se zkušebním dítětem otevřete vydání a před posledním krokem medvídka vypněte. Vyčkejte, až Centrum pozná odpojení. Potvrzení se musí zablokovat. Návštěva dál čeká.
2. Připojte medvídka. Ověřte, že ho lze vydat až poté, co potvrdí klid mimo rozhovor. Vydejte ho zkušebnímu dítěti a znovu jej vypněte.
3. Vraťte ho v Centru. Centrum musí oznámit odložené doručení. Nechte medvídka u personálu, dokud není opět připojený a neověříte smazání předchozích údajů přímo na zařízení.
4. Zkontrolujte, že medvídek po připojení nepoužije předchozí jméno, plán ani obsah rozhovoru. Při nesrovnalosti ho vyřaďte z používání a informujte správce.

## 7. Aktualizace firmwaru přes Wi-Fi

1. Arduino IDE → **Sketch → Export Compiled Binary** (`hugo_arduino.ino.bin`).
2. Nastavení → Technik → **Firmware → Nahrát** soubor.
3. Během rozhovoru zkuste **Aktualizovat**: Kontrola: tlačítko je vypnuté / „Během rozhovoru nelze“.
4. V klidu **Aktualizovat** → Kontrola: medvídek stáhne, restartuje se, v tabulce nová verze firmwaru.

## 8. Role a soukromí

1. Odhlaste technika (nebo nová karta). Kontrola: Sestra nevidí záložku *Pro techniky*, párování ani firmware.
2. **Historie** → Kontrola: záznam „kdo zobrazil přepis“; jméno dítěte ani tajemství nikde v čitelné podobě.

Když některý krok selže, poznamenejte si číslo kroku, čas a výpis ze Serial Monitoru.
