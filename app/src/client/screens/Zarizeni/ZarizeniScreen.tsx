import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LayoutGrid, Link2, Rows3, Search, SearchX, ServerOff, WifiOff } from 'lucide-react';
import { PanelZarizeni } from '../../components/PanelZarizeni';
import { sloupceZarizeni } from '../../components/sloupceZarizeni';
import { VydatDialog } from '../../components/VydatDialog';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { usePohledy } from '../../hooks/usePohledy';
import { useRole } from '../../hooks/useRole';
import { sklonuj } from '../../lib/format';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { Banner, Button, EmptyState, IconButton, PageHeader, Select, SkeletonRows, Table, TextInput, cn, seraditRadky, useShortcuts, useToast, type SortState } from '../../ui';
import { FirmwareDialog } from './FirmwareDialog';
import { Mrizka } from './Mrizka';
import { FILTRY_STAVU, odpovidaHledani, odpovidaStavu } from './model';
import { RadkoveAkce } from './RadkoveAkce';
import { VratitDialog } from './VratitDialog';

const KLIC_ZOBRAZENI = 'hugo-zarizeni-zobrazeni';
const NIKDO_PRIPOJENY = 'Žádný medvídek není připojený';
const ZAPNETE = 'Zapněte ho ve stejné Wi-Fi síti jako tento počítač.';

function ulozenaMrizka(): boolean {
  try {
    return localStorage.getItem(KLIC_ZOBRAZENI) === 'mrizka';
  } catch {
    return false;
  }
}

/** id medvídka v řádku nebo dlaždici, ve které je právě fokus */
function idPodFokusem(): string | null {
  const obal = document.activeElement?.closest('tr, [data-karta]');
  return obal?.querySelector('[data-zarizeni]')?.getAttribute('data-zarizeni') ?? null;
}

/** Zařízení: řaditelná tabulka všech medvídků (nebo kompaktní mřížka). Klik na řádek otevře boční panel. */
export default function ZarizeniScreen() {
  const { nacteno, pohledy, vse, now, snapshot } = usePohledy();
  const { spojeni } = useLive();
  const { oddeleni, nastavit: nastavitOddeleni } = useOddeleni();
  const { technik } = useRole();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState<SortState | null>({ id: 'stav', dir: 'asc' });
  const [mrizka, setMrizka] = useState(ulozenaMrizka);
  // dialogy drží id, ne objekt: stav medvídka se v nich musí měnit živě
  const [vydat, setVydat] = useState<{ id: string | null } | null>(null);
  const [vratitId, setVratitId] = useState<string | null>(null);
  const [firmwareId, setFirmwareId] = useState<string | null>(null);
  const hledatRef = useRef<HTMLInputElement>(null);

  const hledat = params.get('q') ?? '';
  const stavF = params.get('stav') ?? '';
  const otevreneId = params.get('zarizeni');

  const podleId = (id: string | null | undefined) => (id ? (vse.find((p) => p.device.id === id) ?? null) : null);
  // otevřený panel nezávisí na filtru oddělení, aby se s rozdělanými úpravami sám nezavřel
  const otevreny = podleId(otevreneId);
  const volni = pohledy.filter((p) => p.stav === 'online' && !p.vydan);

  function upravitAdresu(zmeny: Record<string, string>, nahradit: boolean) {
    const next = new URLSearchParams(params);
    for (const [klic, hodnota] of Object.entries(zmeny)) {
      if (hodnota) next.set(klic, hodnota);
      else next.delete(klic);
    }
    setParams(next, { replace: nahradit });
  }

  const otevritPanel = (p: PohledZarizeni) => upravitAdresu({ zarizeni: p.device.id, tab: '' }, false);
  const zavritPanel = () => upravitAdresu({ zarizeni: '', tab: '' }, false);

  function prepnoutZobrazeni(naMrizku: boolean) {
    setMrizka(naMrizku);
    try {
      localStorage.setItem(KLIC_ZOBRAZENI, naMrizku ? 'mrizka' : 'tabulka');
    } catch {
      /* soukromé okno: volba platí jen do zavření */
    }
  }

  useShortcuts({
    '/': (e) => {
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      hledatRef.current?.focus();
    },
    n: (e) => {
      // nad otevřeným panelem smí N otevřít Vydat; nad jiným oknem nedělá nic
      if (document.querySelectorAll('dialog[open]').length > (otevreny ? 1 : 0)) return;
      e.preventDefault();
      const cil = otevreny ?? podleId(idPodFokusem());
      if (cil?.vydan) {
        toast.show({ tone: 'info', text: `${cil.device.nazev} je u dítěte. Nejdřív ho vraťte.` });
        return;
      }
      setVydat({ id: cil?.device.id ?? null });
    },
  });

  const viditelne = useMemo(
    () => pohledy.filter((p) => odpovidaStavu(p, stavF) && odpovidaHledani(p, hledat)),
    [pohledy, hledat, stavF],
  );

  const akce = (p: PohledZarizeni, className?: string) => (
    <RadkoveAkce
      pohled={p}
      technik={technik}
      onVydat={(x) => setVydat({ id: x.device.id })}
      onVratit={(x) => setVratitId(x.device.id)}
      onFirmware={(x) => setFirmwareId(x.device.id)}
      onVysetreni={(x) => upravitAdresu({ zarizeni: x.device.id, tab: 'vysetreni' }, false)}
      className={className}
    />
  );

  const sloupce = sloupceZarizeni({
    now,
    sloupce: ['nazev', 'umisteni', 'dite', 'vysetreni', 'stav', 'baterie', 'videno', 'firmware', 'akce'],
    skladat: true,
    akce: (p) => akce(p, cn(technik ? 'min-w-[16.5rem]' : 'min-w-[14.5rem]', '2xl:min-w-[30rem]')),
  });
  const radky = seraditRadky(viditelne, sloupce, sort);

  const cekajici = snapshot?.cekajiciNaParovani ?? [];
  const zadnyPripojeny = vse.length > 0 && vse.every((p) => p.stav === 'offline' || p.stav === 'neznamy');
  const filtrAktivni = Boolean(hledat || stavF);

  const parovani = cekajici.length > 0 ? (
    <Banner
      tone="info"
      title={`${cekajici.length} ${sklonuj(cekajici.length, 'nový medvídek čeká', 'noví medvídci čekají', 'nových medvídků čeká')} na spárování`}
      action={
        <Link to="/nastaveni#s-parovani" className="inline-flex min-h-9 items-center gap-2 rounded border border-border-strong bg-surface-1 px-3.5 font-medium text-text hover:bg-surface-2 coarse:min-h-11">
          <Link2 className="h-4 w-4" aria-hidden />
          Nastavení → Párování
        </Link>
      }
    >
      Spárování potvrzuje správce.
    </Banner>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Zařízení"
        actions={
          <Button variant="primary" onClick={() => setVydat({ id: null })} title="Zkratka: N">
            Vydat dítěti
          </Button>
        }
      />

      {parovani}

      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_13rem_auto]">
        <TextInput
          ref={hledatRef}
          type="search"
          className="max-sm:col-span-2"
          aria-label="Hledat medvídka (zkratka /)"
          aria-keyshortcuts="/"
          placeholder="Hledat podle názvu, místnosti nebo dítěte"
          value={hledat}
          onChange={(e) => upravitAdresu({ q: e.target.value }, true)}
          icon={<Search className="h-4 w-4" />}
        />
        <Select ariaLabel="Filtrovat podle stavu" value={stavF} onChange={(v) => upravitAdresu({ stav: v }, true)} options={FILTRY_STAVU} placeholder="Všechny stavy" />
        <div role="group" aria-label="Zobrazení" className="flex gap-1">
          <IconButton label="Tabulka" icon={<Rows3 className="h-4 w-4" />} variant={mrizka ? 'ghost' : 'secondary'} aria-pressed={!mrizka} onClick={() => prepnoutZobrazeni(false)} />
          <IconButton label="Kompaktní mřížka" icon={<LayoutGrid className="h-4 w-4" />} variant={mrizka ? 'secondary' : 'ghost'} aria-pressed={mrizka} onClick={() => prepnoutZobrazeni(true)} />
        </div>
      </div>

      {!nacteno ? (
        spojeni === 'odpojeno' ? (
          <EmptyState icon={<ServerOff className="h-5 w-5" />} title="Server neodpovídá" text="Zkontrolujte, že na tomto počítači běží HUGO Centrum. Stránka se pak připojí sama." />
        ) : (
          <SkeletonRows rows={6} columns={7} />
        )
      ) : vse.length === 0 ? (
        <EmptyState icon={<WifiOff className="h-5 w-5" />} title={NIKDO_PRIPOJENY} text={ZAPNETE} />
      ) : (
        <>
          {zadnyPripojeny ? (
            <Banner tone="warn" title={NIKDO_PRIPOJENY}>{ZAPNETE}</Banner>
          ) : null}
          {pohledy.length === 0 ? (
            <EmptyState
              icon={<SearchX className="h-5 w-5" />}
              title="Na tomto oddělení není žádný medvídek"
              action={<Button onClick={() => nastavitOddeleni('')}>Zobrazit všechna oddělení</Button>}
            />
          ) : viditelne.length === 0 ? (
            <EmptyState
              icon={<SearchX className="h-5 w-5" />}
              title="Nic nenalezeno"
              text="Žádný medvídek neodpovídá hledání nebo filtru."
              action={<Button onClick={() => upravitAdresu({ q: '', stav: '' }, true)}>Zrušit filtry</Button>}
            />
          ) : mrizka ? (
            <Mrizka pohledy={radky} now={now} vybraneId={otevreneId} onOtevrit={otevritPanel} akce={akce} />
          ) : (
            <Table
              columns={sloupce}
              rows={radky}
              rowKey={(p) => p.device.id}
              caption={`Seznam medvídků${oddeleni ? `, ${oddeleni}` : ''}`}
              sort={sort}
              onSortChange={setSort}
              onRowClick={otevritPanel}
              selectedKey={otevreneId}
            />
          )}
        </>
      )}
      {filtrAktivni && viditelne.length > 0 ? (
        <p className="text-text-muted" aria-live="polite">Zobrazeno {viditelne.length} z {pohledy.length}.</p>
      ) : null}

      <PanelZarizeni pohled={otevreny} now={now} onClose={zavritPanel} volni={volni} />
      <VydatDialog open={vydat != null} onClose={() => setVydat(null)} zarizeni={podleId(vydat?.id)?.device ?? null} volni={volni} />
      <VratitDialog pohled={podleId(vratitId)} onClose={() => setVratitId(null)} />
      <FirmwareDialog pohled={podleId(firmwareId)} onClose={() => setFirmwareId(null)} />
    </div>
  );
}
