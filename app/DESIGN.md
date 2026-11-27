# HUGO Centrum, návrh v2

Zdroj pravdy pro vzhled. Barvy a písma jsou jen v `src/client/styles/tokens.css`; komponenty používají třídy Tailwindu, které na tokeny odkazují (`bg-accent`, `text-text-muted`, `border-border`…). Žádná surová barva (`#fff`, `bg-red-500`, `rgb(...)`) mimo `tokens.css`.

## Charakter

Klidný klinický software, ne vstupní stránka. Neutrální plochy, břidlicový text, **jeden** zdrženlivý akcent (sytá tyrkysová). Hustota jako u dobrých EHR a monitorovacích systémů: informace vedle sebe, ale s vzduchem. Žádné přechody, záře, sklo, velké hrdinské bloky, ilustrace, ikony „AI“, vykřičníky ani emoji. Korálová HUGO je **jen ve znaku**.

- Barva nese jen význam: stav zařízení (online zelená, offline šedá, chyba červená) a závažnost upozornění (informace modrá, důležité jantarová, naléhavé červená). Nikdy dekorace.
- Stav = malý čtvereček + slovo (`StatusDot`), ne pilulka. Barva sama nikdy nestačí.
- Neznámá hodnota je „—“, nikdy vymyšlená. U zařízení „naposledy viděno před 12 min“.
- Text je krátký a věcný: „Medvídek je offline 12 min“, ne „Jejda, něco se pokazilo“.

## Písmo a velikosti

`--font-body` a `--font-display`: **Inter**, záloha Segoe UI a systémová písma. Inter se načítá z balíčku `@fontsource/inter` (offline, žádný web); dokud není nainstalovaný, aplikace použije systémová písma a je stejně použitelná.

- Základ **14 px** na počítači, **16 px** na dotykovém zařízení (`@media (pointer: coarse)`). Vše je v `rem`, takže se celé rozhraní zvětší samo.
- Časy, procenta a počty mají tabulkové číslice (`time`, třída `num`, `tabular-nums`).
- Věty začínají velkým písmenem, jinak malá; žádné verzálky ani rozšířené řádkování popisků.
- Nadpisy: Inter 600. `h1` stránky `text-2xl`, sekce `text-lg`, panely `text-base`.

## Barvy (světlý a tmavý vzhled)

Přepínač nastavuje `data-theme="dark"` na `<html>`; výchozí podle systému, volba se pamatuje. Tmavý vzhled je pro noční služby a řídí se stejnými pravidly.

| Token | Použití |
|---|---|
| `bg`, `surface-1`, `surface-2`, `surface-3` | pozadí, panely a karty, vsazená plocha a hlavičky tabulek, stopy a oddělovače |
| `border`, `border-strong` | rámečky panelů, hrany vstupů |
| `text`, `text-muted` | 14:1 a 5,9:1 na `bg` |
| `accent`, `accent-hover`, `accent-fg`, `accent-soft`, `accent-ink` | primární akce, odkazy, vybraný řádek, fokus; 5,9:1 s bílým textem |
| `coral` | pouze znak HUGO |
| `ok`, `warn`, `danger`, `info` a `*-ink` | stav a závažnost; `*-ink` je text na světlém podkladu tónu |
| `led-*` | barvy stavu: aktivní zelená, `led-chyba` červená, `led-offline` šedá |

Kontrast textu je AA (4,5:1) ve světlém i tmavém vzhledu. Čtvereček stavu je grafika (3:1) a vždy má slovo.

## Tvar, rámečky, pohyb

- Rádius: `rounded` 4 px (vstupy, tlačítka), `rounded-lg` 6 px (panely, dialogy, tabulky), `rounded-sm` 2 px (štítky). Nic kulatějšího.
- Struktura = rámeček 1 px a mezery. Stín mají jen plovoucí vrstvy (`shadow-float`: dialog, boční panel, oznámení).
- Pohyb 140 až 180 ms, jen `opacity` a `transform`; `prefers-reduced-motion` vše vypne. Nic nepulzuje ani neskáče, kromě blikání pruhu naléhavého upozornění po eskalaci (při omezeném pohybu zůstane silný rámeček).
- Velikost cílů: na počítači 36 px, na dotyku **44 px a víc** (varianta `coarse:` v Tailwindu: `min-h-9 coarse:min-h-11`).
- Fokus: 2 px v barvě `ring`, odsazení 2 px.

## Rozvržení aplikace

Levé menu (Přehled, Zařízení, Upozornění, Dnes, Historie, Nastavení), horní lišta (výběr oddělení, spojení se serverem, počet upozornění), obsah do 1600 px. Seznam zařízení je **tabulka** (`Table`) a klik na řádek otevře **boční panel** (`SidePanel`), aby sestra neztratila kontext. Adresa nese stav panelu (`?zarizeni=hugo-02`).

Zkratky na počítači: `/` hledání, `N` vydat medvídka, `Esc` zavře panel nebo dialog (`useShortcuts`).

## Komponenty (`@client/ui`)

Stabilní rozhraní, nepřejmenovávat bez domluvy.

| Komponenta | Props |
|---|---|
| `Button` | `variant: primary \| secondary \| ghost \| danger`, `size: md \| lg`, `icon`, `loading` |
| `IconButton` | `label` (povinný), `icon`, `variant` |
| `Card` | `as`, `padding: none \| md \| lg`, `interactive` |
| `Badge` | `tone: neutral \| accent \| ok \| warn \| danger \| info`, `icon` |
| `StatusDot` | `tone: ok \| offline \| danger \| warn \| info` nebo `barva: LedBarva`, `text`, `popisek` |
| `Table` + `seraditRadky` | `columns[{id, header, cell, sort?, align?, hideBelow?}]`, `rows`, `rowKey`, `caption`, `sort`, `onSortChange`, `onRowClick`, `selectedKey`, `empty`; šipky + Enter |
| `SidePanel` | `open`, `onClose`, `title`, `subtitle`, `footer`, `size: md \| lg`; Esc, fokus uvnitř |
| `Tabs` + `TabPanel` | `tabs[{id,label,badge}]`, `value`, `onChange`, `ariaLabel` |
| `Dialog`, `ConfirmDialog` | jen pro nevratné akce (smazání údajů dítěte, aktualizace firmwaru) |
| `ToastProvider`, `useToast()` | `show({ tone, text, action? })`, **`undo(text, vratit)`**: akce se provede hned a 10 s nabízí „Vrátit zpět“ |
| `Field` | `label`, `help`, `error`, `htmlFor`, `action`; vstupy si id/aria vezmou z kontextu |
| `TextInput` (`icon`, `suffix`), `NumberInput`, `Slider`, `Switch`, `Select` | `value`/`onChange` |
| `Skeleton`, `SkeletonRows` | zástupné pruhy při načítání, drží výšku |
| `EmptyState` | `icon`, `title`, `text`, `action`: vždy s konkrétním dalším krokem |
| `Banner` | `tone`, `title`, `action`, `onDismiss` |
| `PageHeader` | `title`, `description`, `actions` |
| `PinGate`, `PinForm`, `usePinGate` | jméno + PIN personálu |
| `useShortcuts` | `{ '/': fn, n: fn, Escape: fn }`, nereaguje při psaní do pole |

Každý stav je navržen: načítání (`Skeleton`), prázdný stav s dalším krokem, medvídek offline, server se znovu připojuje, chyby u pole inline (`Field error`).

## Texty

Vše česky s diakritikou, krátce a věcně, věcný tón personálu. Uvozovky `„…“` (zavírací `“` je U+201C, ne ASCII `"`). Chyby říkají, co je špatně a jak to opravit.
