# Příprava medvídka pro další návštěvu

Export připraví soubor `config.h` pro sestavení firmwaru. Samotné stažení ani zápis souboru nic v medvídkovi nezmění. Postup provádí přihlášený správce na chráněném počítači. Před prvním použitím projděte [kontrolu Centra](KONTROLA.md).

## Před stažením

1. Spusťte Centrum v produkčním režimu (`npm start`). Vývojový režim umí zachovat obsah místní šablony i profil dítěte. Používejte v něm jen smyšlené údaje.
2. Ověřte ID medvídka, profil Wi-Fi, typ vyšetření, hlas, hlasitost a adresu brány. Změny nejdřív uložte. Do názvů, cest, ID, modelů ani dalších nastavení nepište údaje o pacientech.
3. V detailu medvídka zkontrolujte náhled. Řádky `CHILD_NAME` a `CHILD_AGE` musí mít každý jen jednu definici s hodnotou `""` bez komentáře. Stejně prázdné jsou tyto dvě položky v exportu JSON, i když má medvídka právě přidělené dítě. Export návštěvu neukončuje.
4. Zkontrolujte chybějící hodnoty. Bez `HUGO_AI_ALLOWED=1` zůstanou v produkčním exportu klíče pro Anthropic, Soniox a ElevenLabs prázdné. Povolení vyžaduje souhlas pracoviště. U medvídka, který tyto služby používá přímo, ověřte jeho chování také bez nich.

## Stažení nebo zápis

- **Zkopírovat** vloží do schránky maskovaný náhled. Pro sestavení použijte **Stáhnout config.h** nebo **Zapsat do firmware**. Obě možnosti mohou obsahovat skutečné heslo Wi-Fi, token brány a povolené klíče služeb. Zkontrolujte také složku pro stahování prohlížeče.
- **Zapsat do firmware** vytvoří soubor na počítači Centra ve složce projektu pro Arduino. Cestu určuje `FIRMWARE_DIR`, případně `firmware_slozka` v nastavení. Relativní cesta začíná ve složce `app`. Vyberte soukromou složku mimo web a synchronizovaná úložiště. Omezte přístup ke složce i souborům na pověřené osoby.
- Produkční export vychází z dodané předlohy a uložených nastavení. Ručně přidaná makra a komentáře ze starého souboru nepřenáší. Zkontrolujte, zda váš konkrétní projekt potřebuje vlastní úpravy pro zapojení desky. Před sestavením je nechte samostatně ověřit.
- Při přepisu ověřitelného souboru vznikne přesná záloha `config.h.bak-…`. Pokud Centrum nedokáže obsah bezpečně zálohovat, zápis odmítne. **Přesuňte původní soubor do chráněného úložiště**, ověřte uchovanou kopii a zápis opakujte. U symbolického odkazu nejprve ověřte skutečnou cestu se správcem. Starší zálohy mohou obsahovat původní údaje i klíče.

## Ověření před vydáním

Zkontrolujte výsledný soubor včetně komentářů. Se schválenou verzí projektu sestavte firmware a nahrajte ho podle pokynů výrobce. Na vyhrazeném testovacím zařízení bez skutečného pacienta ověřte po restartu správnou identitu medvídka, připojení k zamýšlenému Centru a prázdný profil před vydáním. Projděte vydání a vrácení se smyšlenými údaji a po dalším restartu ověřte, že medvídek předchozí dítě neosloví.

Zdrojový soubor, zálohy i sestavený obraz chraňte jako přístupové údaje. Nepřikládejte je k hlášení chyby ani je neukládejte do Gitu. Změna nastavení Centra sama neodvolá klíče v dříve sestavených obrazech. Při úniku klíče zneplatněte, připravte nový obraz a ověřte jeho nasazení na všech dotčených zařízeních.
