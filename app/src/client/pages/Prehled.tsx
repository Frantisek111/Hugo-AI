import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, SearchX, ServerOff, X } from 'lucide-react';
import { STAVY, type Device } from '@shared/schema';
import { useLive } from '../hooks/useLive';
import { useDeviceActions } from '../hooks/useDeviceActions';
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, Select, TextInput } from '../ui';
import { DeviceCard } from '../components/DeviceCard';
import { DeviceMenuDialog } from '../components/DeviceMenuDialog';
import { NewDeviceDialog } from '../components/NewDeviceDialog';
import { sklonuj } from '../lib/format';

const STAV_STITEK: Record<(typeof STAVY)[number], string> = {
  online: 'Online',
  offline: 'Offline',
  'nabíjí': 'Nabíjí se',
  chyba: 'Chyba',
  'údržba': 'V údržbě',
};

function bezDiakritiky(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function Souhrn({ label, value }: { label: string; value: number }) {
  return (
    <Card padding="none" className="px-5 py-4">
      <p className="text-sm text-text-muted">{label}</p>
      <p className="font-display text-4xl font-semibold tabular-nums leading-tight">{value}</p>
    </Card>
  );
}

export default function Prehled() {
  const { snapshot } = useLive();
  const [params, setParams] = useSearchParams();
  const akce = useDeviceActions();

  const hledat = params.get('q') ?? '';
  const oddeleniF = params.get('oddeleni') ?? '';
  const stavF = params.get('stav') ?? '';

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const [menu, setMenu] = useState<Device | null>(null);
  const [noveDite, setNoveDite] = useState<Device | null>(null);
  const [smazat, setSmazat] = useState<Device | null>(null);
  const [duplikovat, setDuplikovat] = useState<Device | undefined>();
  const [pridatOtevrene, setPridatOtevrene] = useState(false);
  const [busy, setBusy] = useState(false);

  const zarizeni = snapshot?.zarizeni;

  const souhrn = useMemo(() => {
    const l = zarizeni ?? [];
    return {
      online: l.filter((d) => d.stav === 'online').length,
      nabiji: l.filter((d) => d.stav === 'nabíjí').length,
      chyby: l.filter((d) => d.stav === 'chyba').length,
    };
  }, [zarizeni]);

  const viditelne = useMemo(() => {
    const q = bezDiakritiky(hledat.trim());
    return (zarizeni ?? []).filter((d) => {
      if (oddeleniF && d.oddeleni !== oddeleniF) return false;
      if (stavF && d.stav !== stavF) return false;
      if (!q) return true;
      return bezDiakritiky([d.nazev, d.id, d.oddeleni, d.umisteni, d.CHILD_NAME].join(' ')).includes(q);
    });
  }, [zarizeni, hledat, oddeleniF, stavF]);

  function nastavFiltr(klic: string, hodnota: string) {
    const next = new URLSearchParams(params);
    if (hodnota) next.set(klic, hodnota);
    else next.delete(klic);
    setParams(next, { replace: true });
  }

  const filtrAktivni = Boolean(hledat || oddeleniF || stavF);

  function otevritPridani(zdroj?: Device) {
    setDuplikovat(zdroj);
    setPridatOtevrene(true);
  }

  if (!snapshot || !zarizeni) {
    return <p role="status" className="py-20 text-center text-text-muted">Načítám přehled medvídků…</p>;
  }

  const oddeleniMoznosti = snapshot.nastaveni.oddeleni.map((o) => ({ value: o, label: o }));

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Přehled"
        description="Všichni medvídci na jednom místě. Barva značí, co právě dělají."
        actions={
          <Button variant="primary" size="lg" icon={<Plus className="h-5 w-5" />} onClick={() => otevritPridani()}>
            Přidat medvídka
          </Button>
        }
      />

      <section aria-label="Souhrn" className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Souhrn label="Medvídků celkem" value={zarizeni.length} />
        <Souhrn label="Online" value={souhrn.online} />
        <Souhrn label="Nabíjí se" value={souhrn.nabiji} />
        <Souhrn label="S chybou" value={souhrn.chyby} />
      </section>

      <section aria-label="Hledání a filtry" className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_12rem_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
          <TextInput
            type="search"
            aria-label="Hledat medvídka"
            placeholder="Hledat podle jména, oddělení nebo dítěte"
            value={hledat}
            onChange={(e) => nastavFiltr('q', e.target.value)}
            className="pl-10"
          />
        </div>
        <Select ariaLabel="Filtrovat podle oddělení" value={oddeleniF} onChange={(v) => nastavFiltr('oddeleni', v)} options={oddeleniMoznosti} placeholder="Všechna oddělení" />
        <Select
          ariaLabel="Filtrovat podle stavu"
          value={stavF}
          onChange={(v) => nastavFiltr('stav', v)}
          options={STAVY.map((s) => ({ value: s, label: STAV_STITEK[s] }))}
          placeholder="Všechny stavy"
        />
        {filtrAktivni ? (
          <Button variant="ghost" icon={<X className="h-4 w-4" />} onClick={() => setParams({}, { replace: true })}>
            Zrušit filtry
          </Button>
        ) : null}
      </section>

      {zarizeni.length === 0 ? (
        <EmptyState
          icon={<ServerOff className="h-6 w-6" />}
          title="Zatím tu není žádný medvídek"
          text="Přidejte prvního medvídka. Dostane výchozí nastavení a vy ho pak jen doladíte."
          action={
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => otevritPridani()}>
              Přidat medvídka
            </Button>
          }
        />
      ) : viditelne.length === 0 ? (
        <EmptyState
          icon={<SearchX className="h-6 w-6" />}
          title="Nic nenalezeno"
          text="Žádný medvídek neodpovídá hledání nebo filtrům."
          action={<Button onClick={() => setParams({}, { replace: true })}>Zrušit filtry</Button>}
        />
      ) : (
        <>
          <p className="-mb-4 text-sm text-text-muted" aria-live="polite">
            {filtrAktivni
              ? `Zobrazeno ${viditelne.length} z ${zarizeni.length}`
              : `${zarizeni.length} ${sklonuj(zarizeni.length, 'medvídek', 'medvídci', 'medvídků')}`}
          </p>
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {viditelne.map((d) => (
              <li key={d.id} className="flex flex-col">
                <DeviceCard device={d} now={now} onNoveDite={setNoveDite} onHlasitost={akce.hlasitost} onVice={setMenu} />
              </li>
            ))}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={noveDite != null}
        title="Začít s novým dítětem?"
        text={`Smaže se jméno a věk dítěte i všechno, co si ${noveDite?.nazev ?? 'medvídek'} o dítěti pamatuje. Vyšetření zůstane nastavené. Tuto akci nelze vrátit.`}
        confirmLabel="Smazat údaje o dítěti"
        danger
        busy={busy}
        onCancel={() => setNoveDite(null)}
        onConfirm={async () => {
          if (!noveDite) return;
          setBusy(true);
          await akce.noveDite(noveDite);
          setBusy(false);
          setNoveDite(null);
        }}
      />

      <ConfirmDialog
        open={smazat != null}
        title="Smazat medvídka?"
        text={`„${smazat?.nazev ?? ''}" zmizí ze seznamu včetně nastavení a vzpomínek. Soubor config.h v počítači se nemění. Tuto akci nelze vrátit.`}
        confirmLabel="Smazat medvídka"
        danger
        busy={busy}
        onCancel={() => setSmazat(null)}
        onConfirm={async () => {
          if (!smazat) return;
          setBusy(true);
          await akce.smazat(smazat);
          setBusy(false);
          setSmazat(null);
        }}
      />

      <DeviceMenuDialog
        device={menu}
        onClose={() => setMenu(null)}
        onDuplikovat={(d) => {
          setMenu(null);
          otevritPridani(d);
        }}
        onSmazat={(d) => {
          setMenu(null);
          setSmazat(d);
        }}
      />

      <NewDeviceDialog open={pridatOtevrene} zdroj={duplikovat} onClose={() => setPridatOtevrene(false)} />
    </div>
  );
}
