import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Link2, WifiOff } from 'lucide-react';
import { UROVEN_POPIS, type CekajiciMedvidek, type Uroven } from '@shared/udalosti';
import { useAlerts } from '../../alerts/AlertsProvider';
import { PanelZarizeni } from '../../components/PanelZarizeni';
import { ParovaniDialog } from '../../components/ParovaniDialog';
import { sloupceZarizeni } from '../../components/sloupceZarizeni';
import { VydatDialog } from '../../components/VydatDialog';
import { usePohledy } from '../../hooks/usePohledy';
import { useRole } from '../../hooks/useRole';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { jenCas, relativniCas } from '../../lib/format';
import { Badge, Banner, Button, EmptyState, PageHeader, SkeletonRows, Table, seraditRadky, useShortcuts, type SortState, type Tone } from '../../ui';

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

/**
 * Přehled = nástěnka oddělení: nejdřív nepřevzatá upozornění, pak medvídci v používání, volní a offline.
 * Při prvním otevření aplikace s nepřevzatým upozorněním se místo toho otevře Dnes.
 */
export default function PrehledScreen() {
  const { nacteno, pohledy, now, snapshot } = usePohledy();
  const { nova } = useAlerts();
  const { technik } = useRole();
  const { key } = useLocation();
  const [params, setParams] = useSearchParams();
  const [cil, setCil] = useState<'dnes' | 'prehled' | null>(null);
  const [sortV, setSortV] = useState<SortState | null>(null);
  const [vydatPro, setVydatPro] = useState<PohledZarizeni | null>(null);
  const [vydatOtevreno, setVydatOtevreno] = useState(false);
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
    const volni = pohledy.filter((p) => p.stav === 'online' && !p.vydan);
    const chyba = pohledy.filter((p) => p.stav === 'chyba' && !p.vydan);
    const offline = pohledy.filter((p) => p.stav === 'offline' || p.stav === 'neznamy');
    return { vPouziti: v, volni, chyba, offline };
  }, [pohledy]);

  const nepreverzata = useMemo(() => {
    const ids = new Set(pohledy.map((p) => p.device.id));
    return nova.filter((u) => ids.size === 0 || ids.has(u.zarizeni)).sort((a, b) => PORADI[a.uroven] - PORADI[b.uroven] || b.cas.localeCompare(a.cas));
  }, [nova, pohledy]);

  useShortcuts({
    n: (e) => {
      e.preventDefault();
      setVydatPro(null);
      setVydatOtevreno(true);
    },
  });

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
    onVydat: (p) => {
      setVydatPro(p);
      setVydatOtevreno(true);
    },
  });
  const sloupceOffline = sloupceZarizeni({ now, sloupce: ['nazev', 'umisteni', 'dite', 'stav'] });
  const razeni = (rows: PohledZarizeni[], sl: typeof sloupceVse) => seraditRadky(rows, sl, sortV);
  const stranka = (rows: PohledZarizeni[], sl: typeof sloupceVse, caption: string) => (
    <Table columns={sl} rows={razeni(rows, sl)} rowKey={(p) => p.device.id} caption={caption} sort={sortV} onSortChange={setSortV} onRowClick={otevritPanel} selectedKey={otevreneId} />
  );

  const prazdno = pohledy.length === 0;
  const volniProVydani = skupiny.volni;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Přehled"
        description="Co se právě děje na oddělení."
        actions={
          <Button variant="primary" onClick={() => { setVydatPro(null); setVydatOtevreno(true); }} title="Zkratka: N">
            Vydat dítěti
          </Button>
        }
      />

      {nepreverzata.length > 0 ? (
        <Sekce id="p-upozorneni" nadpis="Nepřevzatá upozornění" pocet={nepreverzata.length}>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface-1">
            {nepreverzata.map((u) => (
              <li key={u.id}>
                <Link to="/upozorneni" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-surface-2 coarse:py-3">
                  <Badge tone={TON[u.uroven]}>{UROVEN_POPIS[u.uroven]}</Badge>
                  <span className="font-medium">{u.nazev_zarizeni}{u.umisteni ? `, ${u.umisteni}` : ''}</span>
                  <span className="min-w-0 flex-1 truncate text-text-muted">{u.popis.trim() ? u.popis : 'Podrobnosti najdete v Upozornění.'}</span>
                  <time dateTime={u.cas} className="text-text-muted" title={new Date(u.cas).toLocaleString('cs-CZ')}>
                    {jenCas(u.cas)} ({relativniCas(u.cas, now)})
                  </time>
                </Link>
              </li>
            ))}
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
              <p className="text-text-muted">Žádný medvídek teď není u dítěte. Vydáte ho tlačítkem „Vydat dítěti“ nebo klávesou N.</p>
            )}
          </Sekce>
          <Sekce id="p-volni" nadpis="Volní" pocet={skupiny.volni.length}>
            {skupiny.volni.length > 0 ? (
              stranka(skupiny.volni, sloupceVolni, 'Volní medvídci')
            ) : (
              <p className="text-text-muted">Žádný volný medvídek není online.</p>
            )}
          </Sekce>
          {skupiny.offline.length > 0 ? (
            <Sekce id="p-offline" nadpis="Offline" pocet={skupiny.offline.length}>
              {stranka(skupiny.offline, sloupceOffline, 'Medvídci offline')}
            </Sekce>
          ) : null}
        </>
      )}

      <PanelZarizeni pohled={otevreny} now={now} onClose={zavritPanel} volni={volniProVydani} />
      <VydatDialog open={vydatOtevreno} onClose={() => setVydatOtevreno(false)} zarizeni={vydatPro?.device ?? null} volni={volniProVydani} onHotovo={() => undefined} />
      <ParovaniDialog open={parovat != null} onClose={() => setParovat(null)} medvidek={parovat} />
    </div>
  );
}
