import { useCallback, useLayoutEffect, useMemo, useState, type FormEvent } from 'react';
import { ScrollText } from 'lucide-react';
import { z } from 'zod';
import { LIMIT_ZAZNAMU, ZaznamCinnosti, type AkceCinnosti } from '@shared/ucty';
import { api, ApiChyba, type FiltrZaznamu } from '../../api';
import { SpravceBrana } from '../../components/SpravceBrana';
import { StazeniCsv } from '../../components/StazeniCsv';
import { useLive } from '../../hooks/useLive';
import { datumCas } from '../../lib/format';
import { useUcet } from '../../ucty/ucet';
import { Badge, Banner, Button, EmptyState, Field, Select, SkeletonRows, Table, TextInput, type Column, type Tone } from '../../ui';

const AKCE_POPIS: Record<AkceCinnosti, { text: string; tone: Tone }> = {
  prihlaseni: { text: 'Přihlášení', tone: 'neutral' },
  prihlaseni_neuspesne: { text: 'Neúspěšné přihlášení', tone: 'warn' },
  odhlaseni: { text: 'Odhlášení', tone: 'neutral' },
  zamceni: { text: 'Zamčení obrazovky', tone: 'neutral' },
  odemceni: { text: 'Odemčení obrazovky', tone: 'neutral' },
  vydat: { text: 'Vydání medvídka', tone: 'accent' },
  vratit: { text: 'Vrácení medvídka', tone: 'accent' },
  jdu_tam: { text: 'Převzetí', tone: 'info' },
  vyreseno: { text: 'Vyřešeno', tone: 'ok' },
  uzivatel_vytvoren: { text: 'Uživatel vytvořen', tone: 'neutral' },
  uzivatel_upraven: { text: 'Uživatel upraven', tone: 'neutral' },
  heslo_reset: { text: 'Obnovení hesla', tone: 'warn' },
  heslo_zmeneno: { text: 'Změna hesla', tone: 'neutral' },
  pin_zmenen: { text: 'Změna PINu', tone: 'neutral' },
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
  export_zaznamu: { text: 'Export záznamu činností', tone: 'neutral' },
  iris_test: { text: 'Test spojení s IRIS', tone: 'neutral' },
  iris_hledani: { text: 'Hledání v IRIS', tone: 'neutral' },
  iris_historie: { text: 'Předchozí návštěvy v IRIS', tone: 'neutral' },
  iris_profil: { text: 'Načtení profilu z IRIS', tone: 'neutral' },
  iris_seed: { text: 'Ukázková data v IRIS', tone: 'warn' },
  fhir_znovu: { text: 'Znovu odesláno do FHIR', tone: 'neutral' },
  profil_odeslan: { text: 'Profil pro Huga', tone: 'neutral' },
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

function odznakAkce({ akce, zarizeni, popis }: Radek) {
  // Naplánování i uzavření návštěvy bez medvídka má stejný kód jako vydání a odepnutí.
  if (!zarizeni && akce === 'vydat' && popis.startsWith('Naplánovaná návštěva')) return <Badge tone="accent">Plánování návštěvy</Badge>;
  if (!zarizeni && akce === 'vratit' && popis === 'Návštěva uzavřena') return <Badge tone="accent">Uzavření návštěvy</Badge>;
  const akcePopis = AKCE_POPIS[akce];
  return <Badge tone={akcePopis?.tone ?? 'neutral'}>{akcePopis?.text ?? 'Jiná činnost'}</Badge>;
}

/** „12 s“ nebo „2 min 5 s“ */
function reakce(s: number | undefined): string {
  if (s == null) return '';
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

const Radky = z.array(ZaznamCinnosti).max(LIMIT_ZAZNAMU);
const Lide = z.array(z.object({
  id: z.string().min(1).max(60).refine((id) => id === id.trim()),
  jmeno: z.string(), osobni_cislo: z.string().min(1),
})).refine((lide) => new Set(lide.map((u) => u.id)).size === lide.length);
const oznaceni = (u: { jmeno: string; osobni_cislo: string }) => `${u.jmeno} (${u.osobni_cislo})`;
const Datum = z.string().date();
const den = (datum: string) => new Date(datum + 'T12:00:00').toLocaleDateString('cs-CZ');
const limit = LIMIT_ZAZNAMU.toLocaleString('cs-CZ');
type Vyber = { od: string | null; do: string | null; uzivatel: string };
const VSE: Vyber = { od: '', do: '', uzivatel: '' };

function obdobi({ od, do: doD }: FiltrZaznamu) {
  if (od && doD) return od === doD ? den(od) : `${den(od)} až ${den(doD)} včetně`;
  return od ? `Od ${den(od)}` : doD ? `Do ${den(doD)} včetně` : 'Celé období';
}

function useNacteni<T>(nacist: (signal: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [chyba, setChyba] = useState('');
  const [pokus, setPokus] = useState(0);
  useLayoutEffect(() => {
    const rizeni = new AbortController();
    const casovac = window.setTimeout(() => {
      rizeni.abort();
      setChyba('Centrum do 10 sekund neodpovědělo. Zkontrolujte připojení.');
    }, 10_000);
    nacist(rizeni.signal).then((odpoved) => {
      if (!rizeni.signal.aborted && !document.hidden) setData(odpoved);
    }).catch((e) => {
      if (rizeni.signal.aborted || document.hidden) return;
      setChyba(e instanceof ApiChyba && e.status === 403 ? 'Záznam činností je dostupný jen správci na počítači Centra.'
        : e instanceof ApiChyba && e.status === 400 ? 'Zkontrolujte období a výběr uživatele.'
        : e instanceof z.ZodError ? 'Centrum vrátilo neúplný seznam. Načtěte ho znovu.'
        : 'Zkontrolujte připojení k Centru a zkuste to znovu.');
    }).finally(() => window.clearTimeout(casovac));
    return () => {
      window.clearTimeout(casovac);
      rizeni.abort();
    };
  }, [nacist, pokus]);
  const znovu = () => { setData(null); setChyba(''); setPokus((p) => p + 1); };
  return { data, chyba, znovu };
}

function Nacitani({ co, chyba, znovu }: { co: string; chyba: string; znovu: () => void }) {
  if (chyba) return (
    <Banner tone="danger" title={`Nepodařilo se načíst ${co}`} action={<Button onClick={znovu}>Zkusit znovu</Button>}>
      {chyba}
    </Banner>
  );
  return <><p role="status">Načítám {co}…</p><SkeletonRows rows={4} columns={4} /></>;
}

const sloupce: Column<Radek>[] = [
  { id: 'prehled', header: 'Činnost', className: 'md:hidden [overflow-wrap:anywhere]', cell: (z) => (
    <div className="flex flex-col items-start gap-1">
      <time className="num text-sm text-text-muted" dateTime={z.cas}>{datumCas(z.cas)}</time>
      <strong className="font-semibold">{z.uzivatel?.jmeno ?? 'Systém'}</strong>
      {odznakAkce(z)}
      <span>{z.popis}</span>
      {z.zarizeni && <span className="text-sm text-text-muted">Medvídek {z.zarizeni}</span>}
      {z.reakce_s != null && <span className="num text-sm text-text-muted">Reakce za {reakce(z.reakce_s)}</span>}
    </div>
  ) },
  { id: 'cas', header: 'Čas', hideBelow: 'md', cell: (z) => <time className="num whitespace-nowrap" dateTime={z.cas}>{datumCas(z.cas)}</time> },
  { id: 'uzivatel', header: 'Uživatel', hideBelow: 'md', className: '[overflow-wrap:anywhere]', cell: (z) => z.uzivatel?.jmeno ?? 'Systém' },
  { id: 'akce', header: 'Akce', hideBelow: 'md', cell: odznakAkce },
  { id: 'popis', header: 'Popis', hideBelow: 'md', className: '[overflow-wrap:anywhere]', cell: (z) => z.popis },
  { id: 'zarizeni', header: 'Medvídek', hideBelow: 'md', cell: (z) => z.zarizeni ?? '—' },
  { id: 'reakce', header: 'Reakce', hideBelow: 'md', align: 'right', cell: (z) => <span className="num whitespace-nowrap">{reakce(z.reakce_s) || '—'}</span> },
];

/** Změna klíče vyřadí najednou seznam, stránkování i otevřené potvrzení. */
function Seznam({ filtr, vyber }: { filtr: FiltrZaznamu; vyber: string }) {
  const [stranka, setStranka] = useState(1);
  const nacist = useCallback(async (signal: AbortSignal) => {
    const zaznamy = await api.zaznamCinnosti(filtr, signal);
    return Radky.refine((radky) => !filtr.uzivatel || radky.every((r) => r.uzivatel?.id === filtr.uzivatel)).parse(zaznamy);
  }, [filtr]);
  const { data, chyba, znovu } = useNacteni(nacist);
  if (!data) return <Nacitani co="záznam činností" chyba={chyba} znovu={znovu} />;
  if (!data.length) return (
    <EmptyState icon={<ScrollText className="h-5 w-5" />} title="Žádné záznamy"
      text="Pro tento výběr nejsou žádné činnosti. Změňte výběr nebo načtěte záznam znovu."
      action={<Button onClick={znovu}>Načíst znovu</Button>} />
  );

  const radky = data.slice(0, stranka * NA_STRANU).map((z, i) => ({ ...z, klic: `${i}|${z.cas}` }));
  const pocet = data.length.toLocaleString('cs-CZ');
  const omezeni = data.length === LIMIT_ZAZNAMU ? `Seznam i CSV obsahují nejvýše ${limit} nejnovějších záznamů. Pro starší záznamy zúžte období.` : '';
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="num text-text-muted">Zobrazeno {radky.length.toLocaleString('cs-CZ')} z {pocet}, nejnovější nahoře.</p>
        <StazeniCsv url={api.zaznamCsvUrl(filtr)} soubor="zaznam-cinnosti.csv" titulek="Stáhnout záznam činností"
          popis="Soubor může obsahovat jména zaměstnanců, časy a označení medvídků. Uložte ho jen na místo určené pro tyto údaje.">
          <p className="font-medium [overflow-wrap:anywhere]">{vyber}</p>
          <p className="num">Počet načtených záznamů je {pocet}. CSV použije stejný výběr. Při stažení se počet může změnit.</p>
          {omezeni && <p>{omezeni}</p>}
        </StazeniCsv>
      </div>
      {omezeni && <Banner tone="info">{omezeni}</Banner>}
      <Table columns={sloupce} rows={radky} rowKey={(z) => z.klic} caption="Záznam činností, nejnovější nahoře" />
      {radky.length < data.length && (
        <Button className="self-start" onClick={() => setStranka((s) => s + 1)}>
          Zobrazit dalších {Math.min(NA_STRANU, data.length - radky.length)}
        </Button>
      )}
    </>
  );
}

async function nacistLidi(signal: AbortSignal) {
  return Lide.parse(await api.uzivatele.seznam(signal));
}

function Filtry({ vyber, zmenit }: { vyber: Vyber; zmenit: (v: Vyber) => void }) {
  const { data: lide, chyba, znovu } = useNacteni(nacistLidi);
  const { od, do: doD, uzivatel } = vyber;
  const filtr = useMemo(() => ({ od: od || undefined, do: doD || undefined, uzivatel: uzivatel || undefined }), [od, doD, uzivatel]);
  if (!lide) return <Nacitani co="seznam uživatelů" chyba={chyba} znovu={znovu} />;
  const vybrany = lide.find((u) => u.id === uzivatel);
  const chybi = !!uzivatel && !vybrany;
  const obracene = !!(od && doD && od > doD);
  const popis = `${obdobi(filtr)} · ${vybrany ? oznaceni(vybrany) : 'Všichni uživatelé'}`;
  const datum = (pole: 'od' | 'do') => (e: FormEvent<HTMLInputElement>) => {
    const { validity, value } = e.currentTarget;
    // Rozpracované datum dává stejně jako prázdné pole hodnotu ''. Nesmí odstranit hranici výběru.
    zmenit({ ...vyber, [pole]: validity.badInput || (value && !Datum.safeParse(value).success) ? null : value });
  };
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <Field label="Od data" className="w-full min-w-0 sm:w-44" error={od === null ? 'Doplňte platné datum.' : undefined}>
          <TextInput type="date" value={od ?? ''} onInput={datum('od')} onChange={datum('od')} />
        </Field>
        <Field label="Do data" className="w-full min-w-0 sm:w-44" error={doD === null ? 'Doplňte platné datum.' : obracene ? 'Konec období nesmí být před začátkem.' : undefined}>
          <TextInput type="date" value={doD ?? ''} onInput={datum('do')} onChange={datum('do')} />
        </Field>
        <Field label="Uživatel" className="w-full min-w-0 sm:w-64" error={chybi ? 'Uživatel už není v seznamu. Vyberte jiného.' : undefined}>
          <Select value={uzivatel} onChange={(id) => zmenit({ ...vyber, uzivatel: id })} placeholder="Všichni uživatelé"
            options={[...(chybi ? [{ value: uzivatel, label: 'Nedostupný uživatel', disabled: true }] : []),
              ...lide.map((u) => ({ value: u.id, label: oznaceni(u) }))]} />
        </Field>
        {(od !== '' || doD !== '' || uzivatel) && <Button className="sm:mt-[1.875rem]" onClick={() => zmenit(VSE)}>Zrušit filtry</Button>}
      </div>
      {!chybi && od !== null && doD !== null && !obracene && (
        <>
          <p className="font-medium [overflow-wrap:anywhere]">{popis}</p>
          <Seznam key={JSON.stringify(filtr)} filtr={filtr} vyber={popis} />
        </>
      )}
    </>
  );
}

function ZaznamObsah() {
  const { snapshot, spojeni } = useLive();
  const { zamceno, revizePohledu } = useUcet();
  const [vyber, zmenit] = useState(VSE);
  const [okno, setOkno] = useState(() => ({ skryto: document.hidden, poradi: 0 }));
  useLayoutEffect(() => {
    const skryt = () => setOkno((s) => ({ skryto: true, poradi: s.poradi + 1 }));
    const zobrazit = () => setOkno((s) => ({ ...s, skryto: document.hidden }));
    const zmena = () => document.hidden ? skryt() : zobrazit();
    document.addEventListener('visibilitychange', zmena);
    window.addEventListener('pagehide', skryt);
    window.addEventListener('pageshow', zobrazit);
    return () => {
      document.removeEventListener('visibilitychange', zmena);
      window.removeEventListener('pagehide', skryt);
      window.removeEventListener('pageshow', zobrazit);
    };
  }, []);
  if (okno.skryto || zamceno || snapshot?.zamceno) return null;
  if (!snapshot || spojeni !== 'pripojeno' || !revizePohledu || snapshot.revize_pohledu !== revizePohledu) {
    return <p role="status">Čekám na ověření spojení s Centrem. Záznam se potom načte automaticky.</p>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Filtry key={okno.poradi} vyber={vyber} zmenit={zmenit} />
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
