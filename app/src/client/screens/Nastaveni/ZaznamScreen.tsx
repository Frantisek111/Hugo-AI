import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, ScrollText } from 'lucide-react';
import type { AkceCinnosti, UzivatelVerejny, ZaznamCinnosti } from '@shared/ucty';
import { api, ApiChyba, type FiltrZaznamu } from '../../api';
import { SpravceBrana } from '../../components/SpravceBrana';
import { datumCas } from '../../lib/format';
import { Badge, Banner, Button, EmptyState, Field, Select, SkeletonRows, Table, TextInput, cn, type Column, type Tone } from '../../ui';
import { BUTTON_SIZE, BUTTON_VARIANT } from '../../ui/Button';

const AKCE_POPIS: Record<AkceCinnosti, { text: string; tone: Tone }> = {
  prihlaseni: { text: 'Přihlášení', tone: 'neutral' },
  prihlaseni_neuspesne: { text: 'Neúspěšné přihlášení', tone: 'warn' },
  odhlaseni: { text: 'Odhlášení', tone: 'neutral' },
  zamceni: { text: 'Zamčení obrazovky', tone: 'neutral' },
  odemceni: { text: 'Odemčení obrazovky', tone: 'neutral' },
  vydat: { text: 'Vydání medvídka', tone: 'accent' },
  vratit: { text: 'Odepnutí pacienta', tone: 'accent' },
  jdu_tam: { text: 'Jdu tam', tone: 'info' },
  vyreseno: { text: 'Vyřešeno', tone: 'ok' },
  uzivatel_vytvoren: { text: 'Uživatel vytvořen', tone: 'neutral' },
  uzivatel_upraven: { text: 'Uživatel upraven', tone: 'neutral' },
  heslo_reset: { text: 'Reset hesla', tone: 'warn' },
  heslo_zmeneno: { text: 'Změna hesla', tone: 'neutral' },
  pin_zmenen: { text: 'Změna PIN', tone: 'neutral' },
  uzivatel_deaktivovan: { text: 'Uživatel deaktivován', tone: 'warn' },
  uzivatel_aktivovan: { text: 'Uživatel aktivován', tone: 'neutral' },
  nastaveni_zmeneno: { text: 'Změna nastavení', tone: 'neutral' },
  parovani: { text: 'Spárování', tone: 'neutral' },
  odparovani: { text: 'Odpárování', tone: 'neutral' },
  ota: { text: 'Aktualizace firmwaru', tone: 'neutral' },
  zobrazeni_prepisu: { text: 'Zobrazení rozhovoru', tone: 'neutral' },
  faze: { text: 'Krok vyšetření', tone: 'neutral' },
  souhrn_vyzadan: { text: 'Souhrn vyžádán', tone: 'neutral' },
  zprava_diteti: { text: 'Zpráva dítěti', tone: 'neutral' },
  jazyk: { text: 'Jazyk dítěte', tone: 'neutral' },
  export_vysledku: { text: 'Export výsledků', tone: 'neutral' },
  iris_test: { text: 'Test spojení s IRIS', tone: 'neutral' },
  iris_seed: { text: 'Demo data do IRIS', tone: 'warn' },
  fhir_znovu: { text: 'Znovu odesláno do FHIR', tone: 'neutral' },
  profil_odeslan: { text: 'Profil pro HUGO odeslán', tone: 'neutral' },
  hlas_zmenen: { text: 'Hlas Huga změněn', tone: 'neutral' },
  hlas_zkouska: { text: 'Zkouška hlasu na medvídkovi', tone: 'neutral' },
  lekce_schvaleny: { text: 'Lekce Huga schváleny', tone: 'warn' },
  lekce_upraveny: { text: 'Lekce Huga upraveny', tone: 'neutral' },
  rodic_ucet: { text: 'Účet rodiče', tone: 'neutral' },
  zapujcka: { text: 'Hugo domů', tone: 'neutral' },
};

const NA_STRANU = 100;

/** Řádek s klíčem z pořadí: dvě stejné akce ve stejné chvíli nesmí mít stejný klíč. */
type Radek = ZaznamCinnosti & { klic: string };

const nazevAkce = (a: AkceCinnosti) => AKCE_POPIS[a] ?? { text: a, tone: 'neutral' as Tone };

/** „12 s“ nebo „2 min 5 s“ */
function reakce(s: number | undefined): string {
  if (s == null) return '';
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** Server bere `od` a `do` jako RRRR-MM-DD (včetně celého dne), přesně jak je dává <input type="date">. */
const zDatumu = (d: string) => d || undefined;

function ZaznamObsah() {
  const [od, setOd] = useState('');
  const [doD, setDoD] = useState('');
  const [uzivatel, setUzivatel] = useState('');
  const [lide, setLide] = useState<UzivatelVerejny[]>([]);
  const [zaznamy, setZaznamy] = useState<ZaznamCinnosti[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [stranka, setStranka] = useState(1);

  useEffect(() => {
    api.uzivatele.seznam().then(setLide, () => setLide([]));
  }, []);

  const filtr = useMemo<FiltrZaznamu>(() => ({ od: zDatumu(od), do: zDatumu(doD), uzivatel: uzivatel || undefined }), [od, doD, uzivatel]);

  const nacist = useCallback(async () => {
    try {
      setZaznamy(await api.zaznamCinnosti(filtr));
      setChyba(null);
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Záznam se nepodařilo načíst.');
    }
  }, [filtr]);

  useEffect(() => {
    setStranka(1);
    setZaznamy(null);
    void nacist();
  }, [nacist]);

  const sloupce: Column<Radek>[] = [
    { id: 'cas', header: 'Čas', cell: (z) => <time className="num whitespace-nowrap" dateTime={z.cas}>{datumCas(z.cas)}</time> },
    { id: 'uzivatel', header: 'Uživatel', cell: (z) => z.uzivatel?.jmeno ?? <span className="text-text-muted">systém</span> },
    { id: 'akce', header: 'Akce', cell: (z) => <Badge tone={nazevAkce(z.akce).tone}>{nazevAkce(z.akce).text}</Badge> },
    { id: 'popis', header: 'Popis', cell: (z) => z.popis },
    { id: 'zarizeni', header: 'Medvídek', hideBelow: 'lg', cell: (z) => z.zarizeni ?? <span className="text-text-muted">—</span> },
    { id: 'reakce', header: 'Reakce', hideBelow: 'md', align: 'right', cell: (z) => <span className="num">{reakce(z.reakce_s) || '—'}</span> },
  ];

  const celkem = zaznamy?.length ?? 0;
  const strankovano: Radek[] = (zaznamy ?? []).slice(0, stranka * NA_STRANU).map((z, i) => ({ ...z, klic: `${i}|${z.cas}` }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Od data" className="w-44">
          <TextInput type="date" value={od} max={doD || undefined} onChange={(e) => setOd(e.target.value)} />
        </Field>
        <Field label="Do data" className="w-44">
          <TextInput type="date" value={doD} min={od || undefined} onChange={(e) => setDoD(e.target.value)} />
        </Field>
        <Field label="Uživatel" className="w-64 max-w-full">
          <Select value={uzivatel} onChange={setUzivatel} options={lide.map((u) => ({ value: u.id, label: `${u.jmeno} (${u.osobni_cislo})` }))} placeholder="Všichni uživatelé" />
        </Field>
        {od || doD || uzivatel ? (
          <Button
            onClick={() => {
              setOd('');
              setDoD('');
              setUzivatel('');
            }}
          >
            Zrušit filtry
          </Button>
        ) : null}
        {/* odkaz místo fetch: prohlížeč si soubor stáhne sám a pošle cookie relace */}
        <a
          href={api.zaznamCsvUrl(filtr)}
          download="zaznam-cinnosti.csv"
          className={cn('ml-auto inline-flex items-center justify-center gap-2 rounded font-medium', BUTTON_VARIANT.secondary, BUTTON_SIZE.md)}
        >
          <Download className="h-4 w-4" aria-hidden />
          Export CSV
        </a>
      </div>

      {chyba ? (
        <Banner tone="danger" title="Záznam se nenačetl" action={<Button onClick={() => void nacist()}>Zkusit znovu</Button>}>{chyba}</Banner>
      ) : !zaznamy ? (
        <SkeletonRows rows={6} columns={5} />
      ) : celkem === 0 ? (
        <EmptyState icon={<ScrollText className="h-5 w-5" />} title="Žádné záznamy" text={od || doD || uzivatel ? 'V tomto období nebo pro tohoto uživatele nic není.' : 'Až se někdo přihlásí nebo vydá medvídka, objeví se to tady.'} />
      ) : (
        <>
          <p className="text-sm text-text-muted md:hidden">Podrobnosti včetně popisu najdete posunutím tabulky doprava.</p>
          <Table columns={sloupce} rows={strankovano} rowKey={(z) => z.klic} caption="Záznam činností, nejnovější nahoře" />
          <div className="flex flex-wrap items-center gap-3 text-text-muted">
            <p aria-live="polite">Zobrazeno {strankovano.length} z {celkem}, nejnovější nahoře.</p>
            {strankovano.length < celkem ? <Button onClick={() => setStranka((s) => s + 1)}>Zobrazit dalších {Math.min(NA_STRANU, celkem - strankovano.length)}</Button> : null}
          </div>
        </>
      )}
    </div>
  );
}

export default function ZaznamScreen() {
  return (
    <SpravceBrana titulek="Záznam činností vidí správce">
      <ZaznamObsah />
    </SpravceBrana>
  );
}
