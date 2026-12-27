import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Plus } from 'lucide-react';
import type { Navsteva } from '@shared/vysetreni';
import type { StavNavstevy } from '@shared/rodic';
import { api, ApiChyba } from '../../api';
import { VydatDialog } from '../../components/VydatDialog';
import { useCekarna } from '../../hooks/useCekajiciNavstevy';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { usePohledy } from '../../hooks/usePohledy';
import { useRole } from '../../hooks/useRole';
import { Banner, Button, ConfirmDialog, Dialog, EmptyState, PageHeader, SkeletonRows, TabPanel, Tabs, useToast } from '../../ui';
import { rozdelit } from '../Medvidci/model';
import { Hledat } from './Hledat';
import { hledani, seraditCekajici } from './model';
import { NovaNavstevaDialog } from './NovaNavstevaDialog';
import { PrehledNavstev } from './PrehledNavstev';

type StavZalozky = Exclude<StavNavstevy, 'uzavreno'>;

const ZALOZKY: { id: StavZalozky; label: string }[] = [
  { id: 'ceka', label: 'Čeká' },
  { id: 'probiha', label: 'Probíhá' },
  { id: 'hotovo', label: 'Hotovo' },
];

const PRAZDNO: Record<StavZalozky, { title: string; text: string }> = {
  ceka: { title: 'Žádná čekající návštěva', text: 'Návštěvu můžete založit předem a předat rodiči kód pro domácí přípravu.' },
  probiha: { title: 'Teď neprobíhá žádná návštěva', text: 'Návštěva se tu objeví, jakmile dítěti vydáte medvídka.' },
  hotovo: { title: 'Žádné dokončené vyšetření', text: 'Po dokončení tu návštěva zůstane až do vrácení medvídka.' },
};

export default function NavstevyScreen() {
  const { oddeleni } = useOddeleni();
  return <NavstevyOddeleni key={oddeleni} />;
}

function NavstevyOddeleni() {
  const { snapshot, pohledy, now } = usePohledy();
  const { spojeni } = useLive();
  const { oddeleni, nastavit } = useOddeleni();
  const { cekajici, chyba, obnovit, pridat, vyradit } = useCekarna();
  const role = useRole();
  const prejit = useNavigate();
  const toast = useToast();
  const [dotaz, setDotaz] = useState('');
  const [nova, setNova] = useState(false);
  const [uzavrit, setUzavrit] = useState<Navsteva | null>(null);
  const [vydat, setVydat] = useState<Navsteva | null>(null);
  const [busy, setBusy] = useState(false);
  const odesilani = useRef<AbortController>();
  useEffect(() => () => {
    odesilani.current?.abort();
    odesilani.current = undefined;
  }, []);
  const [stav, setStav] = useState<StavZalozky>('ceka');
  const moznostiOddeleni = role.spravce ? snapshot?.nastaveni.oddeleni ?? [] : role.oddeleni;
  const vychozi = oddeleni && moznostiOddeleni.includes(oddeleni) ? oddeleni : moznostiOddeleni.length === 1 ? moznostiOddeleni[0] : '';
  const spojeno = spojeni === 'pripojeno';

  const { volni } = useMemo(() => rozdelit(pohledy), [pohledy]);
  const seznamy = useMemo(() => {
    const aktivni = Object.values(snapshot?.navstevy ?? {})
      .filter((n) => !oddeleni || n.oddeleni === oddeleni)
      .sort((a, b) => b.zacatek.localeCompare(a.zacatek));
    return {
      ceka: cekajici && seraditCekajici(cekajici, now),
      probiha: snapshot && aktivni.filter((n) => n.stav === 'probiha'),
      hotovo: snapshot && aktivni.filter((n) => n.stav === 'hotovo'),
    };
  }, [cekajici, snapshot, oddeleni, now]);
  const filtr = hledani(dotaz);
  const viditelne = seznamy[stav]?.filter(filtr.navsteva);
  const tabs = ZALOZKY.map((z) => ({ ...z, badge: seznamy[z.id]?.length }));

  function kMedvidkovi(id: string) {
    prejit({ pathname: '/', search: oddeleni ? '?oddeleni=' + encodeURIComponent(oddeleni) : '', hash: '#medvidek-' + encodeURIComponent(id) });
  }

  function zkontrolovatCekarnu(cilove: string) {
    setNova(false);
    setUzavrit(null);
    setDotaz('');
    setStav('ceka');
    if (oddeleni !== cilove) nastavit(cilove);
    obnovit();
  }

  const platiUzavreni = uzavrit && spojeno && !chyba && cekajici?.some((n) =>
    n.id === uzavrit.id && n.oddeleni === uzavrit.oddeleni && n.dite_jmeno === uzavrit.dite_jmeno
    && n.dite_vek === uzavrit.dite_vek && n.vysetreni === uzavrit.vysetreni && n.fhir_patient === uzavrit.fhir_patient
    && n.planovano === uzavrit.planovano && n.rodic?.revize === uzavrit.rodic?.revize);

  async function potvrditUzavreni() {
    if (!uzavrit || !platiUzavreni || busy || odesilani.current) return;
    const dotaz = new AbortController();
    odesilani.current = dotaz;
    setBusy(true);
    try {
      await api.navstevy.uzavrit(uzavrit.id, uzavrit.rodic?.revize ?? null, dotaz.signal);
      if (dotaz.signal.aborted) return;
      vyradit(uzavrit.id);
      toast.show({ tone: 'ok', text: 'Návštěva byla uzavřena.' });
    } catch (error) {
      if (dotaz.signal.aborted) return;
      obnovit();
      toast.show({
        tone: 'danger', durationMs: error instanceof ApiChyba && error.status !== 0 ? undefined : 0,
        text: error instanceof ApiChyba ? error.message : 'Uzavření návštěvy se nepodařilo ověřit. Zkontrolujte čekárnu.',
      });
    } finally {
      if (odesilani.current === dotaz) {
        odesilani.current = undefined;
        setUzavrit(null);
        setBusy(false);
      }
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Návštěvy" actions={
        <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} disabled={!spojeno || !moznostiOddeleni.length} onClick={() => setNova(true)}>Nová návštěva</Button>
      } />
      <div className="flex flex-col-reverse gap-3 lg:flex-row lg:items-end lg:justify-between">
        <Tabs ariaLabel="Stav návštěvy" tabs={tabs} value={stav} onChange={(id) => {
          const vybrana = ZALOZKY.find((z) => z.id === id);
          if (vybrana) setStav(vybrana.id);
        }} />
        <Hledat hodnota={dotaz} zmenit={setDotaz} popis="Dítě, medvídek nebo vyšetření" />
      </div>
      <TabPanel id={stav} value={stav} className="space-y-4 !pt-0">
        {!spojeno && snapshot && <Banner tone="warn">Čekáme na spojení s Centrem. Údaje se od posledního připojení mohly změnit.</Banner>}
        {stav === 'ceka' && chyba && <Banner tone="danger" action={<Button onClick={obnovit}>Zkusit znovu</Button>}>{chyba}</Banner>}
        {spojeno && !moznostiOddeleni.length && <Banner tone="warn">Nejdřív je potřeba nastavit oddělení. {role.spravce ? 'Přidejte oddělení v nastavení Centra.' : 'Obraťte se na správce Centra.'}</Banner>}
        {!viditelne && !(stav === 'ceka' && chyba) && <SkeletonRows rows={3} columns={3} />}
        {filtr.aktivni && viditelne && <p role="status" className="text-sm text-text-muted">Počet nalezených návštěv na této záložce je {viditelne.length}.</p>}
        {viditelne?.length === 0 && (filtr.aktivni ? (
          <Button onClick={() => setDotaz('')}>Zrušit hledání</Button>
        ) : <EmptyState icon={<CalendarClock className="h-5 w-5" aria-hidden />} {...PRAZDNO[stav]} />)}
        {viditelne && viditelne.length > 0 && (
          <PrehledNavstev
            seznam={viditelne}
            ted={now}
            volni={volni}
            vydat={setVydat}
            sprava={{ otevrit: (n) => kMedvidkovi(n.zarizeni), uzavrit: setUzavrit }}
          />
        )}
      </TabPanel>
      {nova && <NovaNavstevaDialog oddeleni={moznostiOddeleni} vychoziOddeleni={vychozi} onClose={() => setNova(false)} onKontrola={zkontrolovatCekarnu} onHotovo={(n) => {
        if (oddeleni && n.oddeleni !== oddeleni) nastavit(n.oddeleni);
        pridat(n);
        setDotaz('');
        setStav('ceka');
        setNova(false);
        toast.show({ tone: 'ok', text: 'Návštěva byla založena.' });
      }} />}
      {vydat && <VydatDialog open zarizeni={null} navsteva={vydat} volni={volni} onClose={() => setVydat(null)} onHotovo={kMedvidkovi} />}
      {uzavrit && !platiUzavreni ? (
        <Dialog open title="Zkontrolujte návštěvu" size="sm"
          onClose={() => { if (!busy) setUzavrit(null); }}
          footer={!busy && <Button autoFocus onClick={() => zkontrolovatCekarnu(oddeleni)}>Zkontrolovat čekárnu</Button>}>
          {busy ? <p role="status">Ověřuji uzavření návštěvy…</p> : (
            <p role="alert">Návštěva se mezitím změnila nebo ji nelze ověřit. Zkontrolujte aktuální seznam.</p>
          )}
        </Dialog>
      ) : <ConfirmDialog
        open={Boolean(uzavrit)}
        title="Uzavřít čekající návštěvu?"
        text={`${uzavrit?.dite_jmeno ?? ''} · ${uzavrit?.oddeleni ?? ''}. Rodič ztratí přístup a medvídka už k této návštěvě nepůjde vydat.`}
        confirmLabel="Uzavřít návštěvu"
        danger
        busy={busy}
        onCancel={() => { if (!busy) setUzavrit(null); }}
        onConfirm={() => void potvrditUzavreni()}
      />}
    </div>
  );
}
