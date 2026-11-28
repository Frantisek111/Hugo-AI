/**
 * Výsledky: o kolik klesl strach dětí při vyšetření s medvídkem. Jeden řádek filtrů platí pro čísla, graf,
 * tabulku i export. Adresa: /vysledky?obdobi=tyden&vysetreni=odber (+ ?oddeleni= z horní lišty).
 */
import { UcinekHuga } from './UcinekHuga';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BarChart3, Download } from 'lucide-react';
import { JAZYK_POPIS } from '@shared/protokol';
import { PROCEDURA_POPIS } from '@shared/schema';
import type { Vysledky, VysledkyRadek } from '@shared/vysetreni';
import { api, ApiChyba, type FiltrVysledku } from '../../api';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { useRole } from '../../hooks/useRole';
import { Banner, Button, Card, EmptyState, PageHeader, Select, SkeletonRows, Table, cn, type Column } from '../../ui';
import { BUTTON_SIZE, BUTTON_VARIANT } from '../../ui/Button';
import { Graf, Legenda, nazevVysetreni } from './Graf';
import { cislo, dataGrafu, jeObdobi, kdy, OBDOBI, podpisNavstev, snizeni, zmenaText, type Obdobi } from './model';

const VYCHOZI_OBDOBI: Obdobi = 'tyden';
const VYSETRENI = Object.entries(PROCEDURA_POPIS).filter(([k]) => k !== '').map(([value, label]) => ({ value, label }));

/** Načte výsledky pro filtr; při změně drží předchozí data (jen zesvětlí), ať stránka neposkakuje. */
function useVysledky({ obdobi, oddeleni, vysetreni }: FiltrVysledku) {
  const { snapshot } = useLive();
  const [data, setData] = useState<{ klic: string; v: Vysledky } | null>(null);
  const [chyba, setChyba] = useState('');
  const [pokus, setPokus] = useState(0);
  const klic = `${obdobi}|${oddeleni}|${vysetreni}`;
  const podpis = podpisNavstev(snapshot?.navstevy);
  const poradi = useRef(0);

  useEffect(() => {
    const moje = ++poradi.current;
    setChyba('');
    api
      .vysledky({ obdobi, oddeleni, vysetreni })
      .then((v) => {
        if (moje === poradi.current) setData({ klic: `${obdobi}|${oddeleni}|${vysetreni}`, v });
      })
      .catch((e) => {
        if (moje === poradi.current) setChyba(e instanceof ApiChyba ? e.message : 'Výsledky se nepodařilo načíst.');
      });
  }, [obdobi, oddeleni, vysetreni, podpis, pokus]);

  const obnovit = useCallback(() => setPokus((p) => p + 1), []);
  // po návratu na kartu prohlížeče se výsledky obnoví (uzavřené návštěvy ve snapshotu nejsou)
  useEffect(() => {
    window.addEventListener('focus', obnovit);
    return () => window.removeEventListener('focus', obnovit);
  }, [obnovit]);

  return { v: data?.v ?? null, zastarale: data != null && data.klic !== klic, chyba, obnovit };
}

function VyberObdobi({ hodnota, onChange }: { hodnota: Obdobi; onChange: (o: Obdobi) => void }) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="sr-only">Období</legend>
      <div className="inline-flex rounded border border-border-strong bg-surface-1 p-0.5">
        {OBDOBI.map((o) => (
          <label key={o.id} className="cursor-pointer">
            <input type="radio" name="obdobi" value={o.id} checked={hodnota === o.id} onChange={() => onChange(o.id)} className="peer sr-only" />
            <span className="inline-flex min-h-8 min-w-16 items-center justify-center rounded-sm px-3 font-medium text-text-muted hover:text-text peer-checked:bg-accent peer-checked:text-accent-fg peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring coarse:min-h-10">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Udaj({ nadpis, hodnota, doplnek, hlavni }: { nadpis: string; hodnota: ReactNode; doplnek: string; hlavni?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-1 bg-surface-1 p-4', hlavni && 'bg-accent-soft')}>
      <dt className={cn('font-medium', hlavni ? 'text-accent-ink' : 'text-text-muted')}>{nadpis}</dt>
      <dd className={cn('m-0 font-semibold leading-tight', hlavni ? 'text-[3.4rem] text-accent-ink max-xl:text-5xl' : 'text-4xl')}>{hodnota}</dd>
      <dd className={cn('m-0 mt-auto text-sm', hlavni ? 'text-accent-ink' : 'text-text-muted')}>{doplnek}</dd>
    </div>
  );
}

function Souhrny({ v }: { v: Vysledky }) {
  const s = snizeni(v);
  const zPeti = (n: number | null) => (n == null ? '—' : <>{cislo(n)} <span className="text-lg font-medium text-text-muted">z 5</span></>);
  return (
    // mezery 1 px nad barvou okraje tvoří dělicí čáry v každém rozložení
    <dl aria-label="Souhrn období" className="m-0 grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.35fr)] gap-px overflow-hidden rounded-lg border border-border bg-border max-lg:grid-cols-2 max-sm:grid-cols-1">
      <Udaj
        nadpis="Vyšetření s medvídkem"
        hodnota={v.pocet_vysetreni}
        doplnek={`Z toho ${v.pocet_s_merenim} se strachem před i po. Jen z nich se počítají průměry.`}
      />
      <Udaj nadpis="Průměrný strach před" hodnota={zPeti(v.prumer_pred)} doplnek="Než vyšetření začalo." />
      <Udaj nadpis="Průměrný strach po" hodnota={zPeti(v.prumer_po)} doplnek="Po skončení vyšetření." />
      <Udaj nadpis={s.nadpis} hodnota={s.hodnota} doplnek={s.doplnek} hlavni />
    </dl>
  );
}

const SLOUPCE: Column<VysledkyRadek>[] = [
  { id: 'dite', header: 'Dítě', cell: (r) => <span className="font-medium">{r.popisek}</span> },
  { id: 'cas', header: 'Kdy', cell: (r) => <time dateTime={r.cas} className="whitespace-nowrap">{kdy(r.cas)}</time> },
  { id: 'vysetreni', header: 'Vyšetření', cell: (r) => nazevVysetreni(r.vysetreni) },
  { id: 'oddeleni', header: 'Oddělení', cell: (r) => r.oddeleni || '—', hideBelow: 'xl' },
  { id: 'jazyk', header: 'Jazyk', cell: (r) => JAZYK_POPIS[r.jazyk] ?? r.jazyk, hideBelow: '2xl' },
  { id: 'pred', header: 'Před', cell: (r) => <span className="num">{r.pred ?? '—'}</span>, align: 'right' },
  { id: 'po', header: 'Po', cell: (r) => <span className="num">{r.po ?? '—'}</span>, align: 'right' },
  { id: 'zmena', header: 'Změna', cell: (r) => <span className="num whitespace-nowrap">{zmenaText(r.pred, r.po)}</span> },
  {
    id: 'souhrn',
    header: 'Předání pro sestru',
    cell: (r) => (r.souhrn ? <p className="min-w-64 whitespace-pre-line break-words text-sm">{r.souhrn}</p> : <span className="text-text-muted">—</span>),
    className: 'w-2/5',
  },
];

export default function VysledkyScreen() {
  const [params, setParams] = useSearchParams();
  const { oddeleni, nastavit } = useOddeleni();
  const { spravce, oddeleni: svoje } = useRole();
  const { snapshot } = useLive();
  const zAdresy = params.get('obdobi');
  const obdobi: Obdobi = jeObdobi(zAdresy) ? zAdresy : VYCHOZI_OBDOBI;
  const vysetreni = VYSETRENI.some((x) => x.value === params.get('vysetreni')) ? params.get('vysetreni')! : '';
  const filtr: FiltrVysledku = { obdobi, oddeleni, vysetreni };
  const { v, zastarale, chyba, obnovit } = useVysledky(filtr);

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
    if (oddeleni && !jedineOddeleni) {
      nastavit('');
      next.delete('oddeleni');
    }
    setParams(next, { replace: true });
  };

  const graf = v ? dataGrafu(v.radky) : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Výsledky"
        description="Strach dětí před a po vyšetření s medvídkem."
        actions={
          v && !zastarale && v.radky.length > 0 ? (
            <a href={api.vysledkyCsvUrl(filtr)} download className={cn('inline-flex items-center justify-center gap-2 rounded font-medium', BUTTON_VARIANT.secondary, BUTTON_SIZE.md)}>
              <Download className="h-4 w-4" aria-hidden />
              Stáhnout CSV
            </a>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-3">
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
          {v && !zastarale ? `Zobrazeno vyšetření: ${v.radky.length}` : ''}
        </span>
      </div>

      {chyba ? (
        <Banner tone="danger" title="Výsledky se nenačetly" action={<Button onClick={obnovit}>Zkusit znovu</Button>}>
          {chyba}
        </Banner>
      ) : null}

      {!v ? (
        chyba ? null : <SkeletonRows rows={5} columns={4} />
      ) : (
        <div className={cn('flex flex-col gap-5 transition-opacity duration-150', zastarale && 'opacity-50')} aria-busy={zastarale || undefined}>
          {v.pocet_vysetreni === 0 ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title={zuzeno ? 'Tomuto výběru neodpovídá žádné vyšetření' : 'Zatím žádné vyšetření s medvídkem'}
              text="Výsledky vzniknou, když medvídka vydáte dítěti a projdete s ním vyšetření. Medvídek se dítěte zeptá na strach před začátkem a po skončení."
              action={
                zuzeno ? (
                  <Button onClick={zobrazitVse}>Zobrazit všechna vyšetření</Button>
                ) : (
                  <Link to="/zarizeni" className={cn('inline-flex items-center rounded font-medium', BUTTON_VARIANT.secondary, BUTTON_SIZE.md)}>Otevřít zařízení</Link>
                )
              }
            />
          ) : (
            <>
              <Souhrny v={v} />

              <Card as="section" aria-labelledby="graf-nadpis">
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                  <h2 id="graf-nadpis" className="text-lg">Před a po u jednotlivých dětí</h2>
                  {graf.length > 0 ? <Legenda /> : null}
                </div>
                {graf.length > 0 ? (
                  <div className="mt-3">
                    <Graf radky={graf} />
                    <p className="mt-1 text-center text-sm text-text-muted">
                      Dítě (od nejstaršího vyšetření)
                      {graf.some((r) => r.pred == null || r.po == null) ? '. Otazník znamená, že se hodnota nezměřila.' : ''}
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 text-text-muted">V tomto výběru zatím žádné dítě strach neukázalo, graf proto není co kreslit. Vyšetření jsou v tabulce níže.</p>
                )}
                <p className="mt-3 text-xs text-text-muted">Strach hlásí dítě samo na prstech 0–5, ptá se ho medvídek.</p>
              </Card>

              <UcinekHuga />

              <section aria-labelledby="tabulka-nadpis" className="flex flex-col gap-2">
                <h2 id="tabulka-nadpis" className="text-lg">Vyšetření a předání pro sestru</h2>
                <Table columns={SLOUPCE} rows={v.radky} rowKey={(r) => r.navsteva} caption="Vyšetření s medvídkem ve zvoleném období, nejnovější nahoře" />
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
