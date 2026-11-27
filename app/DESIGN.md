# HUGO Centrum – design

Zdroj pravdy pro vzhled. Barvy a písma jsou jen v `src/client/styles/tokens.css`; komponenty používají třídy Tailwindu, které na tokeny odkazují (`bg-accent`, `text-text-muted`, `border-border`…). Žádná surová barva (`#fff`, `bg-red-500`, `rgb(...)`) mimo `tokens.css`.

## Charakter

Klidné, teplé, čitelné z metru na tabletu v ambulanci. Papírová plocha místo bílé, jedna korálová barva z HUGO srdce, serifové nadpisy dodají lidskost, text je neutrální bezpatkový. Žádné gradienty, sklo, záře ani emoji. Důležité se pozná velikostí a mezerami, ne efekty.

- Hustota: přehledy dýchají (karty, mezery 16–24 px), formuláře jsou pevné řádky se stejnou výškou.
- Jeden akcent: koral je primární akce, fokus, vybraná záložka. Ne dekorace.
- Stav = barva + slovo. Barva LED sama nikdy nestačí.

## Písma

| Token | Použití | Zásobník |
|---|---|---|
| `--font-display` | h1–h3, názvy karet | Fraunces Variable, Iowan Old Style, Palatino Linotype, Georgia |
| `--font-body` | vše ostatní | Figtree Variable, Segoe UI Variable, Segoe UI, system-ui |

Fraunces a Figtree se použijí, když jsou nainstalované (`@fontsource-variable/*`); jinak aplikace spadne na systémová písma a funguje stejně. Základ 16 px, popisky a nápověda 14 px, nikdy menší. Štítky jsou běžné písmo, ne verzálky.

## Barvy (světlý / tmavý režim)

Přepínač nastavuje `data-theme="dark"` na `<html>`; výchozí je podle systému, uživatelská volba se pamatuje.

| Token | Světlý | Použití |
|---|---|---|
| `bg` / `surface-1` / `surface-2` / `surface-3` | papír, karta, vsazená plocha, stopa posuvníku | kroky ploch místo stínů |
| `border` / `border-strong` | rámečky karet / hrany vstupů | |
| `text` / `text-muted` | 15:1 / 5,4:1 na `bg` | muted jen pro nápovědu |
| `accent`, `accent-hover`, `accent-fg`, `accent-soft`, `accent-ink` | koral 5:1 s bílým textem | primární tlačítko, odkazy, fokus |
| `led-klid` růžová, `led-posloucha` modrá, `led-premysli` oranžová, `led-mluvi` zelená, `led-chyba` červená, `led-offline` šedá | shodné s LED kruhem | `StatusDot`, okraj karty |
| `ok`, `warn`, `danger`, `info` + `*-ink` | tón / text na světlém podkladu tónu | `Badge`, `Banner`, `Toast` |

Kontrast textu AA (4,5:1) i v tmavém režimu; bod LED je grafika (3:1) a vždy má slovo vedle sebe.

## Tvar a pohyb

- Rádius: `sm` 6 (štítky, vstupy v řádku), `DEFAULT` 10 (tlačítka, vstupy), `lg` 16 (karty), `xl` 22 (dialogy). Žádný jiný.
- Stín jen u plovoucích vrstev (`shadow-float`: dialog, toast).
- Pohyb 160 ms `ease-out`, jen `opacity` a `transform`; `prefers-reduced-motion` vše vypne. Jediná opakující se animace je tep loga (`anim-heartbeat`).
- Dotykové cíle ≥ 44 px (`min-h-11`), fokus `2px` v barvě `ring` s odsazením 2 px.

## Komponenty (`@client/ui`)

Stabilní rozhraní, nepřejmenovávat bez domluvy.

| Komponenta | Props |
|---|---|
| `Button` | `variant: primary \| secondary \| ghost \| danger`, `size: md \| lg`, `icon`, `loading` |
| `IconButton` | `label` (povinný), `icon`, `variant` |
| `Card` | `as`, `padding: none \| md \| lg`, `interactive` |
| `Badge` | `tone: neutral \| accent \| ok \| warn \| danger \| info`, `icon` |
| `StatusDot` | `barva: LedBarva`, `size`, `popisek` (připojí slovo) |
| `Tabs` + `TabPanel` | `tabs[{id,label,badge}]`, `value`, `onChange`, `ariaLabel`; šipky/Home/End |
| `Dialog`, `ConfirmDialog` | `open`, `onClose`, `title`, `description`, `footer`, `size`; Confirm: `text`, `confirmLabel`, `danger`, `busy`, `onConfirm`, `onCancel` |
| `ToastProvider`, `useToast()` | `show({ tone, text, durationMs })` |
| `Field` | `label`, `help`, `error`, `htmlFor`, `action`; vstupy si id/aria vezmou z kontextu |
| `TextInput`, `NumberInput`, `Slider`, `Switch`, `Select` | `value`/`onChange`; `NumberInput` ukládá `number \| null`, čárka ok |
| `EmptyState` | `icon`, `title`, `text`, `action` |
| `Banner` | `tone`, `title`, `action`, `onDismiss` |
| `PageHeader` | `title`, `description`, `actions` |

Příklad pole:

```tsx
<Field label="Hlasitost" help="Hlasitost po zapnutí." error={chyby.DEFAULT_VOLUME} action={<Button variant="ghost" onClick={reset}>Výchozí</Button>}>
  <Slider value={v} min={0} max={100} onChange={setV} valueText={`${v} %`} />
</Field>
```

## Texty

Vše česky s diakritikou, věta začíná velkým písmenem, žádné vykřičníky ani „Začněme!". Prázdný stav = krátké vysvětlení + jedna užitečná akce. Chyby říkají, co je špatně a jak to opravit.
