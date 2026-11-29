import { useEffect, useState } from 'react';
import { CalendarClock, Plus } from 'lucide-react';
import { PROCEDURA_POPIS } from '@shared/schema';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { useRole } from '../../hooks/useRole';
import { datumCas } from '../../lib/format';
import { Banner, Button, ConfirmDialog, EmptyState, PageHeader, SkeletonRows, TabPanel, Tabs, useToast } from '../../ui';
import { PripravaDitete } from '../../vysetreni/PripravaDitete';
import { NovaNavstevaDialog } from './NovaNavstevaDialog';
import { PozvatRodice } from './PozvankaDialog';
import type { StavNavstevy } from '@shared/rodic';

type StavZalozky = Exclude<StavNavstevy, 'uzavreno'>;

const ZALOZKY: { id: StavZalozky; label: string }[] = [
  { id: 'ceka', label: 'Čeká' },
  { id: 'probiha', label: 'Probíhá' },
  { id: 'hotovo', label: 'Hotovo' },
];

const PRAZDNO: Record<StavZalozky, { title: string; text: string }> = {
  ceka: { title: 'Žádná čekající návštěva', text: 'Návštěvu můžete založit předem a poslat rodiči kód pro domácí přípravu.' },
  probiha: { title: 'Teď neprobíhá žádná návštěva', text: 'Návštěva se tu objeví, jakmile dítěti vydáte medvídka.' },
  hotovo: { title: 'Žádná hotová návštěva', text: 'Po dokončení vyšetření tu návštěva počká, dokud ji neuzavřete.' },
};

const jeZalozka = (id: string): id is StavZalozky => ZALOZKY.some((z) => z.id === id);

const vysetreni = ['odber', 'ekg', 'uzv', 'jine'] as const;

function popisVysetreni(hodnota: string) {
  return vysetreni.find((typ) => typ === hodnota) ?? 'odber';
}

export default function NavstevyScreen() {
  const { snapshot } = useLive();
  const { oddeleni } = useOddeleni();
  const role = useRole();
  const toast = useToast();
  const [seznam, setSeznam] = useState<Navsteva[] | null>(null);
  const [chyba, setChyba] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [nova, setNova] = useState(false);
  const [uzavrit, setUzavrit] = useState<Navsteva | null>(null);
  const [busy, setBusy] = useState(false);
  const [stav, setStav] = useState<StavZalozky>('ceka');
  const moznostiOddeleni = role.spravce ? snapshot?.nastaveni.oddeleni ?? [] : role.oddeleni;
  const vychozi = oddeleni && moznostiOddeleni.includes(oddeleni) ? oddeleni : moznostiOddeleni.length === 1 ? moznostiOddeleni[0] : '';
  const obnovit = () => setRefresh((v) => v + 1);

  function zmenitZalozku(id: string) {
    if (!jeZalozka(id) || id === stav) return;
    // seznam jiné záložky se nesmí ukázat ani na okamžik
    setSeznam(null);
    setChyba('');
    setStav(id);
  }

  useEffect(() => {
    let ziva = true;
    let bezi = false;
    async function nacti() {
      if (bezi) return;
      bezi = true;
      try {
        const data = await api.navstevy.seznam(stav);
        if (!ziva) return;
        setSeznam(data.filter((n) => n.stav === stav));
        setChyba('');
      } catch (error) {
        if (ziva) setChyba(error instanceof ApiChyba ? error.message : 'Návštěvy se nepodařilo načíst.');
      } finally { bezi = false; }
    }
    void nacti();
    const casovac = window.setInterval(() => { if (!document.hidden) void nacti(); }, 5000);
    return () => { ziva = false; window.clearInterval(casovac); };
  }, [refresh, stav]);

  async function potvrditUzavreni() {
    if (!uzavrit || busy) return;
    setBusy(true);
    try {
      await api.navstevy.uzavrit(uzavrit.id);
      setSeznam((prev) => prev?.filter((n) => n.id !== uzavrit.id) ?? null);
      setUzavrit(null);
      obnovit();
      toast.show({ tone: 'ok', text: 'Návštěva byla uzavřena.' });
    } catch (error) {
      toast.show({ tone: 'danger', text: error instanceof ApiChyba ? error.message : 'Návštěvu se nepodařilo uzavřít.' });
    } finally { setBusy(false); }
  }

  function obnovitPozvanku(id: string, vyprsi: string | null) {
    setSeznam((prev) => prev?.map((n) => n.id === id
      ? { ...n, rodic: { pozvan: Boolean(vyprsi), pripojen: false, vyprsi } }
      : n) ?? null);
    obnovit();
  }

  const viditelne = seznam?.filter((n) => !oddeleni || n.oddeleni === oddeleni) ?? [];
  const novaAkce = <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} disabled={!moznostiOddeleni.length} onClick={() => setNova(true)}>Nová návštěva</Button>;

  return (
    <div className="space-y-5">
      <PageHeader title="Návštěvy" description="Návštěvy dětí: čekající, probíhající a hotové." actions={novaAkce} />
      <Tabs ariaLabel="Stav návštěvy" tabs={ZALOZKY} value={stav} onChange={zmenitZalozku} />
      <TabPanel id={stav} value={stav} className="space-y-5 !pt-0">
      {chyba && <Banner tone="danger" action={<Button onClick={obnovit}>Zkusit znovu</Button>}>{chyba}</Banner>}
      {seznam === null && !chyba && <SkeletonRows rows={3} columns={3} />}
      {seznam !== null && viditelne.length === 0 && <EmptyState icon={<CalendarClock className="h-5 w-5" aria-hidden />} title={PRAZDNO[stav].title} text={PRAZDNO[stav].text} />}
      {viditelne.length > 0 && <ul className="divide-y divide-border rounded-lg border border-border bg-surface-1">
        {viditelne.map((n) => {
          const cas = stav === 'ceka' ? n.planovano : n.zacatek || n.planovano;
          return <li key={n.id} className="grid min-w-0 gap-3 px-4 py-4 lg:grid-cols-[minmax(10rem,1fr)_minmax(10rem,1.5fr)_auto] lg:items-start">
          <div className="min-w-0 break-words">
            <h2 className="text-lg font-semibold">{n.dite_jmeno}{n.dite_vek && <span className="ms-2 text-sm font-normal text-text-muted">{n.dite_vek} let</span>}</h2>
            <p>{[PROCEDURA_POPIS[popisVysetreni(n.vysetreni)], n.oddeleni, stav !== 'ceka' ? n.nazev_zarizeni : ''].filter(Boolean).join(' · ')}</p>
            {cas && <time dateTime={cas} className="num text-sm text-text-muted">{stav === 'ceka' ? '' : 'Začátek '}{datumCas(cas)}</time>}
          </div>
          <PripravaDitete navsteva={n} kompaktni />
          <div className="flex flex-wrap gap-2">
            {n.stav !== 'uzavreno' && <PozvatRodice navsteva={n} onZmena={(vyprsi) => obnovitPozvanku(n.id, vyprsi)} />}
            <Button variant="ghost" onClick={() => setUzavrit(n)}>Uzavřít</Button>
          </div>
        </li>;
        })}
      </ul>}
      </TabPanel>
      {nova && <NovaNavstevaDialog oddeleni={moznostiOddeleni} vychoziOddeleni={vychozi} onClose={() => setNova(false)} onHotovo={(n) => {
        // nová návštěva čeká: ukáže se na záložce Čeká
        if (stav === 'ceka') setSeznam((prev) => [n, ...(prev ?? []).filter((x) => x.id !== n.id)]);
        else zmenitZalozku('ceka');
        setNova(false);
        obnovit();
        toast.show({ tone: 'ok', text: 'Návštěva byla založena.' });
      }} />}
      <ConfirmDialog open={Boolean(uzavrit)} title="Uzavřít návštěvu?" text="Uzavřením se ukončí přístup rodiče a návštěvu už nepůjde vybrat při vydání medvídka." confirmLabel="Uzavřít návštěvu" danger busy={busy} onCancel={() => { if (!busy) setUzavrit(null); }} onConfirm={() => void potvrditUzavreni()} />
    </div>
  );
}
