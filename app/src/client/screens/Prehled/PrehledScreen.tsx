import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { ChevronRight, Link2, UserRoundPlus, WifiOff } from 'lucide-react';
import { UROVEN_POPIS, type CekajiciMedvidek, type Uroven } from '@shared/udalosti';
import type { Navsteva } from '@shared/vysetreni';
import { useAlerts } from '../../alerts/AlertsProvider';
import { jenVSeznamu, mimoNavstevu, popisMedvidka } from '../../alerts/privolani';
import { ikonaKomponenta, textUpozorneni } from '../../alerts/text';
import { PanelZarizeni } from '../../components/PanelZarizeni';
import { ParovaniDialog } from '../../components/ParovaniDialog';
import { sloupceZarizeni } from '../../components/sloupceZarizeni';
import { VydatDialog } from '../../components/VydatDialog';
import { useOddeleni } from '../../hooks/useOddeleni';
import { usePohledy } from '../../hooks/usePohledy';
import { useRole } from '../../hooks/useRole';
import { detiText, duvodNedostupnosti, lzeVydat, videnoText, vysetreniText, type PohledZarizeni } from '../../lib/zarizeni';
import { datumCas, jenCas, relativniCas } from '../../lib/format';
import { Badge, Banner, Button, EmptyState, PageHeader, SkeletonRows, StatusDot, Table, seraditRadky, type SortState, type Tone } from '../../ui';
import { PripravaDitete, TichaInformace } from '../../vysetreni/PripravaDitete';
import { useVydani } from '../Zarizeni/useVydani';

const TON: Record<Uroven, Tone> = { nalehave: 'danger', dulezite: 'warn', info: 'info' };
const PORADI: Record<Uroven, number> = { nalehave: 0, dulezite: 1, info: 2 };

function Sekce({ id, nadpis, pocet, children }: { id: string; nadpis: string; pocet: number; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-base">
        {nadpis} <span className="num font-normal text-text-muted">({pocet})</span>
      </h2>
      {children}
    </section>
  );
}

function MobilniMedvidci({ rows, now, otevrit, vydat, navstevy, tiche }: {
  rows: PohledZarizeni[];
  now: number;
  otevrit: (row: PohledZarizeni) => void;
  vydat?: (row: PohledZarizeni) => void;
  navstevy?: Record<string, Navsteva>;
  tiche: ReadonlySet<string>;
}) {
  return (
    <ul className="grid gap-2.5 md:hidden">
      {rows.map((p) => (
        <li key={p.device.id} data-karta className="rounded-lg border border-border bg-surface-1">
          <button type="button" data-zarizeni={p.device.id} onClick={() => otevrit(p)}
            className="flex min-h-16 w-full items-start justify-between gap-3 rounded-lg px-3.5 py-3 text-left hover:bg-surface-2">
            <span className="min-w-0">
              <span className="flex items-center gap-2 break-words text-base font-semibold">{p.device.nazev}{tiche.has(p.device.id) && <TichaInformace />}</span>
              {p.device.umisteni && <span className="mt-0.5 block break-words text-sm text-text-muted">{p.device.umisteni}</span>}
              <span className="mt-2 block text-sm text-text-muted"><StatusDot tone={p.tone} text={p.stavText} /></span>
            </span>
            <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-text-muted" aria-hidden />
          </button>
          {p.vydan && (
            <div className="border-t border-border px-3.5 py-2.5 text-sm">
              <span className="break-words font-medium">{detiText(p.device)}</span>
              {p.device.PROCEDURE && <span className="block text-text-muted">{vysetreniText(p.device)}</span>}
              <div className="mt-2"><PripravaDitete navsteva={navstevy?.[p.device.id]} kompaktni /></div>
            </div>
          )}
          {p.stav === 'offline' && p.videnoNaposled && (
            <div className="border-t border-border px-3.5 py-2.5 text-sm text-text-muted">Naposledy připojen {videnoText(p, now)}</div>
          )}
          {vydat && (
            <div className="border-t border-border p-2">
              <Button variant="secondary" className="min-h-11 w-full" icon={<UserRoundPlus className="h-4 w-4" />} onClick={() => vydat(p)}>Vydat dítěti</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Přehled = nástěnka oddělení: nejdřív nepřevzatá upozornění, pak medvídci v používání, volní, odpojení a nespárovaní.
 * Při prvním otevření aplikace s nepřevzatým upozorněním se místo toho otevře Dnes.
 */
export default function PrehledScreen() {
  const { nacteno, pohledy, now, snapshot } = usePohledy();
  const { nova, vsechna } = useAlerts();
  const { oddeleni } = useOddeleni();
  const { technik } = useRole();
  const { key } = useLocation();
  const [params, setParams] = useSearchParams();
  const [cil, setCil] = useState<'dnes' | 'prehled' | null>(null);
  const [sortV, setSortV] = useState<SortState | null>(null);
  const [parovat, setParovat] = useState<CekajiciMedvidek | null>(null);

  // Rozhodnutí jednou po prvním snapshotu: key 'default' = první načtení stránky, ne proklik z aplikace.
  const prvniNacteni = key === 'default';
  const jsouNova = nova.length > 0;
  useEffect(() => {
    if (cil != null || !nacteno) return;
    setCil(prvniNacteni && jsouNova ? 'dnes' : 'prehled');
  }, [cil, nacteno, prvniNacteni, jsouNova]);

  const otevreneId = params.get('zarizeni');
  const otevreny = pohledy.find((p) => p.device.id === otevreneId) ?? null;
  const { pripojeno, volni, duvod, vydat, dialog } = useVydani(pohledy, otevreny);
  const otevritPanel = (p: PohledZarizeni) => {
    const next = new URLSearchParams(params);
    next.set('zarizeni', p.device.id);
    setParams(next);
  };
  const zavritPanel = () => {
    const next = new URLSearchParams(params);
    next.delete('zarizeni');
    next.delete('tab');
    setParams(next, { replace: true });
  };

  const skupiny = useMemo(() => {
    const v = pohledy.filter((p) => p.stav !== 'offline' && p.stav !== 'neznamy' && p.vydan);
    const nedostupni = pohledy
      .filter((p) => p.stav === 'online' && !p.vydan && (!pripojeno || !lzeVydat(p)))
      .map((p) => ({ ...p, stavText: duvodNedostupnosti(p, pripojeno), tone: pripojeno ? p.tone : 'offline' as const }));
    const chyba = pohledy.filter((p) => p.stav === 'chyba' && !p.vydan);
    const offline = pohledy.filter((p) => p.stav === 'offline' || p.stav === 'neznamy');
    return { vPouziti: v, nedostupni, chyba, offline };
  }, [pohledy, pripojeno]);

  const nepreverzata = useMemo(() => {
    const ids = new Set(pohledy.map((p) => p.device.id));
    return nova.filter((u) => !oddeleni || (u.oddeleni ? u.oddeleni === oddeleni : !mimoNavstevu(u) && ids.has(u.zarizeni))).sort((a, b) => PORADI[a.uroven] - PORADI[b.uroven] || b.cas.localeCompare(a.cas));
  }, [nova, pohledy, oddeleni]);
  const tiche = useMemo(() => new Set(vsechna.filter((u) => !mimoNavstevu(u) && u.stav === 'nove' && u.uroven === 'info' && jenVSeznamu(u)).map((u) => u.zarizeni)), [vsechna]);

  if (cil === 'dnes') return <Navigate to="/dnes" replace />;

  if (!nacteno || cil == null) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Přehled" />
        <SkeletonRows rows={4} columns={6} />
      </div>
    );
  }

  const cekajici = snapshot?.cekajiciNaParovani ?? [];
  const sloupceVse = sloupceZarizeni({ now, sloupce: ['nazev', 'umisteni', 'dite', 'vysetreni', 'stav', 'videno'] });
  const sloupceVolni = sloupceZarizeni({
    now,
    sloupce: ['nazev', 'umisteni', 'stav', 'videno', 'akce'],
    onVydat: vydat,
  });
  const sloupceOffline = sloupceZarizeni({ now, sloupce: ['nazev', 'umisteni', 'dite', 'stav'] });
  const razeni = (rows: PohledZarizeni[], sl: typeof sloupceVse) => seraditRadky(rows, sl, sortV);
  const stranka = (rows: PohledZarizeni[], sl: typeof sloupceVse, caption: string, nabidnoutVydani = false) => {
    const sorted = razeni(rows, sl);
    const doplnene = sl.map((s) => {
      if (s.id === 'nazev') return { ...s, cell: (p: PohledZarizeni) => <div className="flex items-center gap-2">{s.cell(p)}{tiche.has(p.device.id) && <TichaInformace />}</div> };
      if (s.id === 'dite') return { ...s, cell: (p: PohledZarizeni) => <div className="min-w-[10rem] space-y-2">{s.cell(p)}<PripravaDitete navsteva={snapshot?.navstevy?.[p.device.id]} kompaktni /></div> };
      return s;
    });
    return (
      <>
        <MobilniMedvidci rows={sorted} now={now} otevrit={otevritPanel} vydat={nabidnoutVydani ? vydat : undefined} navstevy={snapshot?.navstevy} tiche={tiche} />
        <div className="hidden md:block">
          <Table columns={doplnene} rows={sorted} rowKey={(p) => p.device.id} caption={caption} sort={sortV} onSortChange={setSortV} onRowClick={otevritPanel} selectedKey={otevreneId} />
        </div>
      </>
    );
  };

  const prazdno = pohledy.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="hidden md:block"><PageHeader
        title="Přehled"
        description={duvod ?? 'Co se právě děje na oddělení.'}
        actions={
          <Button variant="primary" disabled={!!duvod} onClick={() => vydat(null)} title={duvod ?? 'Zkratka: N'}>
            Vydat dítěti
          </Button>
        }
      /></div>
      <section className="grid gap-3.5 md:hidden" aria-labelledby="mobilni-prehled">
        <h1 id="mobilni-prehled" className="text-2xl font-semibold tracking-tight">Přehled oddělení</h1>
        <dl className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-surface-1">
          {[
            ['Volní', volni.length],
            ['U dítěte', pohledy.filter((p) => p.vydan).length],
            ['Upozornění', nepreverzata.length],
          ].map(([label, amount]) => (
            <div key={label} className="flex min-w-0 flex-col-reverse gap-0.5 px-2.5 py-3 sm:px-4">
              <dt className="text-xs text-text-muted">{label}</dt>
              <dd className="num text-2xl font-semibold leading-none">{amount}</dd>
            </div>
          ))}
        </dl>
        <Button variant="primary" size="lg" className="min-h-12 w-full" icon={<UserRoundPlus className="h-5 w-5" />} disabled={!!duvod} onClick={() => vydat(null)}>
          Vydat dítěti
        </Button>
        {duvod && <p className="text-sm text-text-muted" role="status">{duvod}</p>}
      </section>

      {nepreverzata.length > 0 ? (
        <Sekce id="p-upozorneni" nadpis="Nepřevzatá upozornění" pocet={nepreverzata.length}>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface-1">
            {nepreverzata.map((u) => {
              const Ikona = ikonaKomponenta(u);
              const cas = jenCas(u.cas);
              return (
              <li key={u.id}>
                <Link to="/upozorneni" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-surface-2 coarse:py-3">
                  <Badge tone={TON[u.uroven]}>{UROVEN_POPIS[u.uroven]}</Badge>
                  <span className="font-medium">{mimoNavstevu(u) ? popisMedvidka(u) : [u.nazev_zarizeni, u.umisteni].filter(Boolean).join(', ')}</span>
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    {Ikona ? <Ikona aria-hidden className="h-4 w-4 shrink-0 text-text-muted" /> : null}
                    <span className="truncate">{textUpozorneni(u)}</span>
                  </span>
                  {cas ? (
                    <time dateTime={u.cas} className="text-text-muted" title={datumCas(u.cas)}>
                      {cas} ({relativniCas(u.cas, now)})
                    </time>
                  ) : <span className="text-text-muted">{datumCas(u.cas)}</span>}
                </Link>
              </li>
              );
            })}
          </ul>
        </Sekce>
      ) : null}

      {cekajici.length > 0 ? (
        <Banner
          tone="info"
          title="Nový medvídek čeká na spárování"
          action={
            <Button variant="secondary" icon={<Link2 className="h-4 w-4" />} onClick={() => setParovat(cekajici[0])}>
              {technik ? 'Spárovat' : 'Spárovat (správce)'}
            </Button>
          }
        >
          {cekajici.length === 1
            ? `MAC ${cekajici[0].mac}, firmware ${cekajici[0].fw || '—'}. Zatím se nemůže hlásit, dokud ho správce nespáruje.`
            : `${cekajici.length} nových medvídků čeká na spárování. Prvním je ${cekajici[0].mac}.`}
        </Banner>
      ) : null}

      {prazdno ? (
        <EmptyState
          icon={<WifiOff className="h-5 w-5" />}
          title="Žádný medvídek není připojený"
          text={
            cekajici.length > 0
              ? 'Spárujte medvídka, který se právě přihlásil.'
              : 'Zapněte medvídka ve stejné Wi-Fi síti jako tento počítač. Do deseti sekund se tu objeví a správce ho spáruje.'
          }
        />
      ) : (
        <>
          {skupiny.chyba.length > 0 ? (
            <Sekce id="p-chyba" nadpis="S chybou" pocet={skupiny.chyba.length}>
              {stranka(skupiny.chyba, sloupceVse, 'Medvídci s chybou')}
            </Sekce>
          ) : null}
          <Sekce id="p-pouziti" nadpis="V používání" pocet={skupiny.vPouziti.length}>
            {skupiny.vPouziti.length > 0 ? (
              stranka(skupiny.vPouziti, sloupceVse, 'Medvídci vydaní dětem')
            ) : (
              <p className="text-text-muted">Žádný připojený medvídek teď není u dítěte.{!duvod && <span className="hidden md:inline"> Vydáte ho tlačítkem „Vydat dítěti“ nebo klávesou N.</span>}</p>
            )}
          </Sekce>
          <Sekce id="p-volni" nadpis="Volní" pocet={volni.length}>
            {volni.length > 0 ? (
              stranka(volni, sloupceVolni, 'Volní medvídci', true)
            ) : (
              <p className="text-text-muted">{duvod}</p>
            )}
          </Sekce>
          {skupiny.nedostupni.length > 0 ? (
            <Sekce id="p-nedostupni" nadpis="Teď nelze vydat" pocet={skupiny.nedostupni.length}>
              {stranka(skupiny.nedostupni, sloupceOffline, 'Dočasně nedostupní medvídci')}
            </Sekce>
          ) : null}
          {skupiny.offline.length > 0 ? (
            <Sekce id="p-offline" nadpis="Odpojení a nespárovaní" pocet={skupiny.offline.length}>
              {stranka(skupiny.offline, sloupceOffline, 'Odpojení a nespárovaní medvídci')}
            </Sekce>
          ) : null}
        </>
      )}

      <PanelZarizeni pohled={otevreny} now={now} onClose={zavritPanel} volni={volni} />
      <VydatDialog {...dialog} />
      <ParovaniDialog open={parovat != null} onClose={() => setParovat(null)} medvidek={parovat} />
    </div>
  );
}
