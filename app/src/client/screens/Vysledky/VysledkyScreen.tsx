/**
 * Výsledky měření před a po vyšetření. Výběr se sdílí v adrese a platí i pro soubor CSV.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { JAZYK_POPIS } from '@shared/protokol';
import { PROCEDURA_POPIS } from '@shared/schema';
import type { Vysledky, VysledkyRadek } from '@shared/vysetreni';
import { api, ApiChyba, type FiltrVysledku } from '../../api';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { useRole } from '../../hooks/useRole';
import { Banner, Button, Card, EmptyState, PageHeader, Select, SkeletonRows, Table, cn, type Column } from '../../ui';
import { BUTTON_SIZE, BUTTON_VARIANT } from '../../ui/Button';
import { useUcet } from '../../ucty/ucet';
import { UcinekHuga } from './UcinekHuga';
import { ExportVysledku } from './ExportVysledku';
import { Graf, Legenda, nazevVysetreni } from './Graf';
import { cislo, dataGrafu, jeObdobi, kdy, OBDOBI, overitVysledky, platnyOdkazVysledku, podpisNavstev, rozdeleni, snizeni, strankaVysledku, zmenaText, type Obdobi } from './model';

const VYCHOZI_OBDOBI: Obdobi = 'tyden';
const VYSETRENI = Object.entries(PROCEDURA_POPIS).filter(([k]) => k !== '').map(([value, label]) => ({ value, label }));

/** Načte výsledky pro filtr; výsledky předchozího filtru se nesmí ukázat pod novým výběrem. */
function useVysledky({ obdobi, oddeleni, vysetreni }: FiltrVysledku, platnyVyber: boolean) {
  const { snapshot, spojeni } = useLive();
  const { zamceno, revizePohledu, uzivatel } = useUcet();
  const [pokus, setPokus] = useState(0);
  const [skryto, setSkryto] = useState(() => document.hidden);
  const podpis = podpisNavstev(snapshot?.navstevy);
  const pristup = !!uzivatel && !skryto && !!snapshot && !snapshot.zamceno && !zamceno && spojeni === 'pripojeno'
    && !!revizePohledu && snapshot.revize_pohledu === revizePohledu;
  // I návrat A → B → A je nové načtení. Dřívější odpověď ani otevřený export už neplatí.
  const rozsah = JSON.stringify([revizePohledu, uzivatel?.id, uzivatel?.role, uzivatel?.oddeleni]);
  const dotaz = useMemo(() => pristup && platnyVyber && uzivatel ? {
    filtr: { obdobi, oddeleni, vysetreni },
    povolena: uzivatel.role === 'spravce' ? null : uzivatel.oddeleni,
  } : null, [pristup, platnyVyber, rozsah, obdobi, oddeleni, vysetreni, podpis, pokus]);
  const [vysledek, setVysledek] = useState<{ dotaz: typeof dotaz; v: Vysledky | null; chyba: string } | null>(null);

  useEffect(() => {
    setVysledek(null);
    if (!dotaz) return;
    const rizeni = new AbortController();
    const lhuta = window.setTimeout(() => {
      rizeni.abort();
      setVysledek({ dotaz, v: null, chyba: 'Centrum neodpovědělo včas. Načtěte výsledky znovu.' });
    }, 15_000);
    api.vysledky(dotaz.filtr, rizeni.signal).then((data) => {
      if (rizeni.signal.aborted) return;
      const v = overitVysledky(data, dotaz.filtr, dotaz.povolena);
      if (!v) {
        setVysledek({ dotaz, v: null, chyba: 'Odpověď Centra neodpovídá výběru. Načtěte výsledky znovu.' });
        return;
      }
      setVysledek({ dotaz, v, chyba: '' });
    }).catch((e) => {
      if (rizeni.signal.aborted) return;
      const chyba = e instanceof ApiChyba && e.status === 403
        ? 'K výsledkům tohoto oddělení nemáte přístup.' : 'Zkontrolujte připojení k Centru a zkuste to znovu.';
      setVysledek({ dotaz, v: null, chyba });
    }).finally(() => window.clearTimeout(lhuta));
    return () => {
      window.clearTimeout(lhuta);
      rizeni.abort();
    };
  }, [dotaz]);

  const obnovit = useCallback(() => setPokus((p) => p + 1), []);
  // Uzavřené návštěvy ve snapshotu nejsou.
  useLayoutEffect(() => {
    const skryt = () => {
      setSkryto(true);
      obnovit();
    };
    const viditelnost = () => document.hidden ? skryt() : setSkryto(false);
    document.addEventListener('visibilitychange', viditelnost);
    window.addEventListener('pagehide', skryt);
    window.addEventListener('pageshow', viditelnost);
    window.addEventListener('focus', obnovit);
    return () => {
      document.removeEventListener('visibilitychange', viditelnost);
      window.removeEventListener('pagehide', skryt);
      window.removeEventListener('pageshow', viditelnost);
      window.removeEventListener('focus', obnovit);
    };
  }, [obnovit]);

  const aktualni = dotaz && vysledek?.dotaz === dotaz ? vysledek : null;
  const chyba = spojeni === 'odpojeno' ? 'Připojení k Centru se přerušilo. Po obnovení načteme aktuální výsledky.' : aktualni?.chyba ?? '';
  return { v: aktualni?.v ?? null, chyba, obnovit, pristup };
}

function VyberObdobi({ hodnota, onChange }: { hodnota: Obdobi; onChange: (o: Obdobi) => void }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0 max-sm:w-full">
      <legend className="sr-only">Období</legend>
      <div className="grid grid-cols-4 rounded border border-border-strong bg-surface-1 p-0.5">
        {OBDOBI.map((o) => (
          <label key={o.id} className="cursor-pointer">
            <input type="radio" name="obdobi" value={o.id} checked={hodnota === o.id} onChange={() => onChange(o.id)} className="peer sr-only" />
            <span className="flex min-h-9 items-center justify-center rounded-sm px-2 sm:min-w-16 font-medium text-text-muted hover:text-text peer-checked:bg-accent peer-checked:text-accent-fg peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring coarse:min-h-10">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Udaj({ nadpis, hodnota, hlavni }: { nadpis: string; hodnota: ReactNode; hlavni?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-1 p-3 sm:p-4', hlavni ? 'bg-accent-soft text-accent-ink' : 'bg-surface-1')}>
      <dt className={cn('font-medium', !hlavni && 'text-text-muted')}>{nadpis}</dt>
      <dd className="num m-0 mt-auto text-xl font-semibold leading-tight sm:text-2xl xl:text-3xl">{hodnota}</dd>
    </div>
  );
}

function Souhrny({ v }: { v: Vysledky }) {
  const s = snizeni(v);
  const pocty = useMemo(() => rozdeleni(v.radky), [v.radky]);
  const zPeti = (n: number | null) => (n == null ? <span className="text-base">Nelze určit</span> : <>{cislo(n)} <span className="text-base font-medium text-text-muted">z 5</span></>);
  return (
    <section aria-label="Souhrn období" className="overflow-hidden rounded-lg border border-border bg-surface-1">
      <h2 className="border-b border-border p-3 font-medium sm:px-4">Souhrn za celý výběr</h2>
      <dl className="m-0 grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
        <Udaj nadpis="Obě hodnocení" hodnota={<>{v.pocet_s_merenim} <span className="text-base font-medium text-text-muted">z {v.pocet_vysetreni} vyšetření</span></>} />
        <Udaj nadpis="Průměr před" hodnota={zPeti(v.prumer_pred)} />
        <Udaj nadpis="Průměr po" hodnota={zPeti(v.prumer_po)} />
        <Udaj nadpis={s.nadpis} hodnota={v.pocet_s_merenim ? s.hodnota : <span className="text-base">Nelze porovnat</span>} hlavni />
      </dl>
      <div className="flex flex-col gap-2 border-t border-border p-3 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
          <h2 id="zmena-nadpis" className="font-medium">Změna hodnocení po vyšetření</h2>
          <dl aria-labelledby="zmena-nadpis" className="grid grid-cols-2 gap-x-4 gap-y-1 sm:flex sm:flex-wrap sm:gap-x-6">
            {([['Nižší', pocty.nizsi], ['Stejné', pocty.stejne], ['Vyšší', pocty.vyssi], ['Chybí údaje', pocty.neuplne]] as const).map(([text, pocet]) => (
              <div key={text} className="flex items-baseline gap-2"><dt>{text}</dt><dd className="num font-semibold">{pocet}</dd></div>
            ))}
          </dl>
        </div>
        <p className="text-sm text-text-muted">
          {v.pocet_s_merenim
            ? 'Oba průměry počítáme jen z vyšetření, u kterých dítě uvedlo míru strachu před vyšetřením i po něm.'
            : 'U každého vyšetření chybí jedno nebo obě hodnocení. Průměry proto nelze porovnat.'}
          {v.pocet_s_merenim > 0 && (v.snizeni_body === 0 || !!v.snizeni_procent) ? ' ' + s.doplnek : ''}
        </p>
      </div>
    </section>
  );
}

const hodnota = (n: number | null) => n == null
  ? <span className="text-text-muted"><span aria-hidden>—</span><span className="sr-only">Chybí hodnocení</span></span>
  : <span className="num">{n}</span>;

const SLOUPCE: Column<VysledkyRadek>[] = [
  { id: 'dite', header: 'Dítě', cell: (r) => <span className="font-medium">{r.popisek}</span> },
  { id: 'cas', header: 'Kdy', cell: (r) => <time dateTime={r.cas} className="whitespace-nowrap print:whitespace-normal">{kdy(r.cas)}</time> },
  { id: 'vysetreni', header: 'Vyšetření', cell: (r) => nazevVysetreni(r.vysetreni) },
  { id: 'oddeleni', header: 'Oddělení', cell: (r) => r.oddeleni || '—', hideBelow: 'xl' },
  { id: 'jazyk', header: 'Jazyk', cell: (r) => JAZYK_POPIS[r.jazyk] ?? 'Neuveden', hideBelow: '2xl' },
  { id: 'pred', header: 'Před', cell: (r) => hodnota(r.pred), align: 'right' },
  { id: 'po', header: 'Po', cell: (r) => hodnota(r.po), align: 'right' },
  { id: 'zmena', header: 'Změna', cell: (r) => <span className="num whitespace-nowrap print:whitespace-normal">{r.pred == null || r.po == null ? 'Nelze porovnat' : zmenaText(r.pred, r.po)}</span> },
  {
    id: 'souhrn',
    header: 'Předání pro sestru',
    cell: (r) => (r.souhrn ? <p className="min-w-64 whitespace-pre-line break-words text-sm print:min-w-0 print:text-xs">{r.souhrn}</p> : <span className="text-text-muted">—</span>),
    className: 'w-2/5',
  },
];

/** Při novém dotazu se celý přehled odpojí včetně stránky, posunu a detailu grafu. */
function JednotlivaVysetreni({ radky }: { radky: VysledkyRadek[] }) {
  const [strana, setStrana] = useState(0);
  const vyber = strankaVysledku(radky, strana);
  const graf = dataGrafu(vyber.radky);
  const rozsah = `Vyšetření ${vyber.od}–${vyber.do} z ${radky.length}`;
  const predchozi = useRef<HTMLButtonElement>(null);
  const dalsi = useRef<HTMLButtonElement>(null);
  const posledniStrana = useRef(0);

  // Po přechodu na krajní stránku nenecháme zaměření na vypnutém tlačítku.
  useLayoutEffect(() => {
    if (strana !== posledniStrana.current) {
      if (!vyber.dalsi) predchozi.current?.focus();
      if (!vyber.predchozi) dalsi.current?.focus();
      posledniStrana.current = strana;
    }
  }, [strana, vyber.dalsi, vyber.predchozi]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" aria-atomic="true" className="num font-medium">
          {rozsah}<span className="hidden print:inline">. Výtisk obsahuje jen tuto stránku přehledu.</span>
        </p>
        {vyber.predchozi || vyber.dalsi ? (
          <nav aria-label="Stránky vyšetření" className="flex gap-2 print:hidden">
            <Button ref={predchozi} aria-label="Předchozí stránka vyšetření" disabled={!vyber.predchozi} onClick={() => setStrana(strana - 1)}>Předchozí</Button>
            <Button ref={dalsi} aria-label="Další stránka vyšetření" disabled={!vyber.dalsi} onClick={() => setStrana(strana + 1)}>Další</Button>
          </nav>
        ) : null}
      </div>

      <Card as="section" aria-labelledby="graf-nadpis" className="min-w-0 print:hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id="graf-nadpis" className="text-lg">Hodnocení při jednotlivých vyšetřeních</h2>
          {graf.length > 0 ? <Legenda /> : null}
        </div>
        {graf.length > 0 ? (
          <div className="mt-3">
            <Graf key={strana} radky={graf} />
            <p className="mt-1 text-center text-sm text-text-muted">
              Vyšetření na této stránce s alespoň jedním hodnocením, od nejstaršího.
              {graf.some((r) => r.pred == null || r.po == null) ? ' Otazník znamená chybějící hodnocení. Nula je platná odpověď.' : ''}
            </p>
          </div>
        ) : (
          <p className="mt-3 text-text-muted">Na této stránce chybí údaje o míře strachu. Přehled vyšetření najdete v tabulce.</p>
        )}
      </Card>

      <section aria-labelledby="tabulka-nadpis" className="flex min-w-0 flex-col gap-2">
        <h2 id="tabulka-nadpis" className="text-lg">Vyšetření a předání pro sestru</h2>
        <p className="text-sm text-text-muted lg:hidden print:hidden">Posunutím tabulky doprava zobrazíte obě hodnocení i předání.</p>
        <Table
          key={strana}
          className="relative print:max-h-none print:overflow-visible print:[&_table]:table-fixed print:[&_table]:text-xs print:[&_table]:[overflow-wrap:anywhere] print:[&_td]:px-1 print:[&_th]:px-1"
          columns={SLOUPCE}
          rows={vyber.radky}
          rowKey={(r) => r.navsteva}
          caption={rozsah + ', nejnovější nahoře'}
        />
      </section>
    </>
  );
}

export default function VysledkyScreen() {
  const [params, setParams] = useSearchParams();
  const { oddeleni, nedostupneProVysledky, nastavit } = useOddeleni();
  const { spravce, oddeleni: svoje } = useRole();
  const { snapshot } = useLive();
  const platnyVyber = !nedostupneProVysledky && platnyOdkazVysledku(params);
  const zAdresy = params.get('obdobi');
  const obdobi: Obdobi = jeObdobi(zAdresy) ? zAdresy : VYCHOZI_OBDOBI;
  const vysetreni = VYSETRENI.some((x) => x.value === params.get('vysetreni')) ? params.get('vysetreni')! : '';
  const filtr: FiltrVysledku = { obdobi, oddeleni, vysetreni };
  const { v, chyba, obnovit, pristup } = useVysledky(filtr, platnyVyber);

  const filtry = useRef<HTMLDivElement>(null);
  const vratitFokus = useRef(false);
  const obnovitFiltry = () => {
    vratitFokus.current = true;
    nastavit('', new URLSearchParams());
  };
  useLayoutEffect(() => {
    if (platnyVyber && vratitFokus.current) {
      vratitFokus.current = false;
      filtry.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
    }
  }, [platnyVyber]);

  const nastavitParam = (klic: string, hodnota: string) => {
    const next = new URLSearchParams(params);
    if (hodnota) next.set(klic, hodnota);
    else next.delete(klic);
    setParams(next, { replace: true });
  };

  const jedineOddeleni = !spravce && svoje.length === 1;
  const oddeleniMoznosti = (snapshot?.nastaveni.oddeleni ?? []).filter((o) => spravce || svoje.includes(o)).map((o) => ({ value: o, label: o }));
  const zuzeno = obdobi !== 'vse' || vysetreni !== '' || (oddeleni !== '' && !jedineOddeleni);

  /** jedna změna adresy: období, vyšetření i oddělení najednou (dvě po sobě by se přepsaly) */
  const zobrazitVse = () => {
    const next = new URLSearchParams(params);
    next.set('obdobi', 'vse');
    next.delete('vysetreni');
    if (oddeleni && !jedineOddeleni) nastavit('', next);
    else setParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Výsledky"
        description="Jak děti hodnotily svůj strach před vyšetřením a po něm na stupnici od 0 do 5. Z výsledků nelze určit příčinu změny."
        actions={v && v.radky.length > 0 ? <ExportVysledku filtr={filtr} pocet={v.pocet_vysetreni} /> : null}
      />

      {!platnyVyber ? (
        <Banner tone="warn" title="Výběr výsledků není platný"
          action={<Button onClick={obnovitFiltry}>Obnovit výchozí filtry</Button>}>
          Zkontrolujte odkaz. Po obnovení filtrů uvidíte výsledky za posledních 7 dní ze všech dostupných oddělení.
        </Banner>
      ) : (
        <div ref={filtry} className="flex flex-wrap items-center gap-3">
          <VyberObdobi hodnota={obdobi} onChange={(o) => nastavitParam('obdobi', o)} />
          <div className="w-56 max-sm:w-full">
            <Select
              ariaLabel="Filtr oddělení"
              value={jedineOddeleni ? svoje[0] : oddeleni}
              onChange={nastavit}
              options={oddeleniMoznosti}
              placeholder={jedineOddeleni ? undefined : spravce ? 'Všechna oddělení' : 'Všechna moje oddělení'}
              disabled={jedineOddeleni}
            />
          </div>
          <div className="w-52 max-sm:w-full">
            <Select ariaLabel="Filtr typu vyšetření" value={vysetreni} onChange={(x) => nastavitParam('vysetreni', x)} options={VYSETRENI} placeholder="Všechna vyšetření" />
          </div>
          <span role="status" className="sr-only">
            {v ? `Obě hodnocení u ${v.pocet_s_merenim} z ${v.pocet_vysetreni} vyšetření.` : chyba ? '' : 'Načítám výsledky.'}
          </span>
        </div>
      )}

      {platnyVyber && chyba ? (
        <Banner tone="danger" title="Výsledky se nenačetly" action={<Button onClick={obnovit}>Zkusit znovu</Button>}>
          {chyba}
        </Banner>
      ) : null}

      {!v ? (
        chyba || !platnyVyber ? null : <SkeletonRows rows={5} columns={4} />
      ) : (
        <div className="flex flex-col gap-5">
          {v.pocet_vysetreni === 0 ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title={zuzeno ? 'Tomuto výběru neodpovídá žádné vyšetření' : 'Zatím žádné vyšetření s medvídkem'}
              text="Výsledky vzniknou, když medvídka vydáte dítěti a projdete s ním vyšetření. Medvídek se dítěte zeptá na strach před začátkem a po skončení."
              action={
                zuzeno ? (
                  <Button onClick={zobrazitVse}>Zobrazit všechna vyšetření</Button>
                ) : (
                  <Link to="/" className={cn('inline-flex items-center rounded font-medium', BUTTON_VARIANT.secondary, BUTTON_SIZE.md)}>Přejít na medvídky</Link>
                )
              }
            />
          ) : (
            <>
              <Souhrny v={v} />

              <JednotlivaVysetreni radky={v.radky} />
            </>
          )}
        </div>
      )}
      {pristup ? <UcinekHuga /> : null}
    </div>
  );
}
