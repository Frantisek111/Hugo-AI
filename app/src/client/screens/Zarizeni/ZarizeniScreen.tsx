import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LayoutGrid, Rows3, Search, SearchX, WifiOff } from 'lucide-react';
import { PanelZarizeni } from '../../components/PanelZarizeni';
import { sloupceZarizeni } from '../../components/sloupceZarizeni';
import { VydatDialog } from '../../components/VydatDialog';
import { usePohledy } from '../../hooks/usePohledy';
import { detiText, stavVeVete, videnoText, vysetreniText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, Card, EmptyState, IconButton, PageHeader, Select, SkeletonRows, StatusDot, Table, TextInput, seraditRadky, useShortcuts, type SortState } from '../../ui';

const STAV_MOZNOSTI = [
  { value: 'online', label: 'Online' },
  { value: 'offline', label: 'Offline' },
  { value: 'chyba', label: 'Chyba' },
  { value: 'volny', label: 'Volní, bez dítěte' },
  { value: 'vydany', label: 'U dítěte' },
];

function bezDiakritiky(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Zařízení: řaditelná tabulka všech medvídků (nebo kompaktní mřížka). Klik na řádek otevře boční panel. */
export default function ZarizeniScreen() {
  const { nacteno, pohledy, now } = usePohledy();
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState<SortState | null>({ id: 'stav', dir: 'asc' });
  const [mrizka, setMrizka] = useState(false);
  const [vydat, setVydat] = useState(false);
  const hledatRef = useRef<HTMLInputElement>(null);

  const hledat = params.get('q') ?? '';
  const stavF = params.get('stav') ?? '';
  const otevreneId = params.get('zarizeni');

  function nastav(klic: string, hodnota: string, nahradit = true) {
    const next = new URLSearchParams(params);
    if (hodnota) next.set(klic, hodnota);
    else next.delete(klic);
    setParams(next, { replace: nahradit });
  }

  useShortcuts({
    '/': (e) => {
      e.preventDefault();
      hledatRef.current?.focus();
    },
    n: (e) => {
      e.preventDefault();
      setVydat(true);
    },
  });

  const viditelne = useMemo(() => {
    const q = bezDiakritiky(hledat.trim());
    return pohledy.filter((p) => {
      if (stavF === 'volny' && !(p.stav === 'online' && !p.vydan)) return false;
      if (stavF === 'vydany' && !p.vydan) return false;
      if ((stavF === 'online' || stavF === 'offline' || stavF === 'chyba') && p.stav !== stavF) return false;
      if (!q) return true;
      return bezDiakritiky([p.device.nazev, p.device.id, p.device.umisteni, p.device.oddeleni, p.device.CHILD_NAME].join(' ')).includes(q);
    });
  }, [pohledy, hledat, stavF]);

  const sloupce = useMemo(
    () => sloupceZarizeni({ now, sloupce: ['nazev', 'umisteni', 'dite', 'vysetreni', 'stav', 'baterie', 'videno', 'firmware'] }),
    [now],
  );
  const radky = useMemo(() => seraditRadky(viditelne, sloupce, sort), [viditelne, sloupce, sort]);

  const otevreny = pohledy.find((p) => p.device.id === otevreneId) ?? null;
  const otevritPanel = (p: PohledZarizeni) => nastav('zarizeni', p.device.id, false);
  const volni = pohledy.filter((p) => p.stav === 'online' && !p.vydan);
  const filtrAktivni = Boolean(hledat || stavF);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Zařízení"
        description="Všichni medvídci vybraného oddělení. Kliknutím na řádek otevřete podrobnosti a akce."
        actions={
          <Button variant="primary" onClick={() => setVydat(true)} title="Zkratka: N">
            Vydat dítěti
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_13rem_auto]">
        <TextInput
          ref={hledatRef}
          type="search"
          aria-label="Hledat medvídka (zkratka /)"
          placeholder="Hledat podle názvu, místnosti nebo dítěte"
          value={hledat}
          onChange={(e) => nastav('q', e.target.value)}
          icon={<Search className="h-4 w-4" />}
        />
        <Select ariaLabel="Filtrovat podle stavu" value={stavF} onChange={(v) => nastav('stav', v)} options={STAV_MOZNOSTI} placeholder="Všechny stavy" />
        <div role="group" aria-label="Zobrazení" className="flex gap-1">
          <IconButton label="Tabulka" icon={<Rows3 className="h-4 w-4" />} variant={mrizka ? 'ghost' : 'secondary'} aria-pressed={!mrizka} onClick={() => setMrizka(false)} />
          <IconButton label="Kompaktní mřížka" icon={<LayoutGrid className="h-4 w-4" />} variant={mrizka ? 'secondary' : 'ghost'} aria-pressed={mrizka} onClick={() => setMrizka(true)} />
        </div>
      </div>

      {!nacteno ? (
        <SkeletonRows rows={6} columns={7} />
      ) : pohledy.length === 0 ? (
        <EmptyState
          icon={<WifiOff className="h-5 w-5" />}
          title="Žádný medvídek není připojený"
          text="Zapněte medvídka ve stejné Wi-Fi síti jako tento počítač. Do deseti sekund se objeví na Přehledu a technik ho spáruje."
        />
      ) : viditelne.length === 0 ? (
        <EmptyState
          icon={<SearchX className="h-5 w-5" />}
          title="Nic nenalezeno"
          text="Žádný medvídek neodpovídá hledání nebo filtru."
          action={<Button onClick={() => setParams(otevreneId ? { zarizeni: otevreneId } : {}, { replace: true })}>Zrušit filtry</Button>}
        />
      ) : mrizka ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {radky.map((p) => (
            <li key={p.device.id}>
              <Card as="button" padding="md" interactive onClick={() => otevritPanel(p)} className="flex w-full flex-col gap-1 text-left" aria-label={`${p.device.nazev}, ${p.stavText}`}>
                <span className="font-medium">{p.device.nazev}</span>
                <span className="text-text-muted">{p.device.umisteni || '—'}</span>
                <StatusDot tone={p.tone} text={stavVeVete(p, now)} />
                <span className="text-text-muted">{detiText(p.device)}{p.vydan ? `, ${vysetreniText(p.device)}` : ''}</span>
                <span className="text-text-muted">Naposledy viděn: <time>{videnoText(p, now)}</time></span>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <Table
          columns={sloupce}
          rows={radky}
          rowKey={(p) => p.device.id}
          caption="Seznam medvídků"
          sort={sort}
          onSortChange={setSort}
          onRowClick={otevritPanel}
          selectedKey={otevreneId}
        />
      )}
      {filtrAktivni && viditelne.length > 0 ? (
        <p className="text-text-muted" aria-live="polite">Zobrazeno {viditelne.length} z {pohledy.length}.</p>
      ) : null}

      <PanelZarizeni pohled={otevreny} now={now} onClose={() => nastav('zarizeni', '')} volni={volni} />
      <VydatDialog open={vydat} onClose={() => setVydat(false)} zarizeni={null} volni={volni} />
    </div>
  );
}
