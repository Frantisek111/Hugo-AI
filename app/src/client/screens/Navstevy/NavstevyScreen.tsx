import { useEffect, useId, useState } from 'react';
import { CalendarClock, Plus } from 'lucide-react';
import { PROCEDURA_POPIS } from '@shared/schema';
import type { NovaNavsteva } from '@shared/rodic';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { useRole } from '../../hooks/useRole';
import { datumCas } from '../../lib/format';
import { Banner, Button, ConfirmDialog, Dialog, EmptyState, Field, PageHeader, Select, SkeletonRows, TextInput, useToast } from '../../ui';
import { PripravaDitete } from '../../vysetreni/PripravaDitete';
import { PozvatRodice } from './PozvankaDialog';

const vysetreni = ['odber', 'ekg', 'uzv', 'jine'] as const;

function popisVysetreni(hodnota: string) {
  return vysetreni.find((typ) => typ === hodnota) ?? 'odber';
}

function NovaNavstevaDialog({ oddeleni, vychoziOddeleni, onClose, onHotovo }: {
  oddeleni: string[];
  vychoziOddeleni: string;
  onClose: () => void;
  onHotovo: (navsteva: Navsteva) => void;
}) {
  const formId = useId();
  const [jmeno, setJmeno] = useState('');
  const [vek, setVek] = useState('');
  const [typ, setTyp] = useState<NovaNavsteva['vysetreni']>('odber');
  const [odd, setOdd] = useState(vychoziOddeleni);
  const [cas, setCas] = useState('');
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const [chyby, setChyby] = useState<Partial<Record<keyof NovaNavsteva, string>>>({});

  async function zalozit() {
    if (busy) return;
    setChyba('');
    const pole: typeof chyby = {};
    const datum = cas ? new Date(cas) : null;
    if (!jmeno.trim()) pole.jmeno = 'Zadejte křestní jméno dítěte.';
    if (vek.trim() && (!/^\d{1,2}$/.test(vek.trim()) || Number(vek) > 18)) pole.vek = 'Zadejte věk od 0 do 18 let.';
    if (!oddeleni.includes(odd)) pole.oddeleni = 'Vyberte oddělení.';
    if (datum && !Number.isFinite(datum.getTime())) pole.cas = 'Zadejte platné datum a čas.';
    setChyby(pole);
    if (Object.keys(pole).length) return;
    setBusy(true);
    try {
      onHotovo(await api.navstevy.nova({ jmeno: jmeno.trim(), vek: vek.trim(), vysetreni: typ, oddeleni: odd, ...(datum ? { cas: datum.toISOString() } : {}) }));
    } catch (error) {
      if (error instanceof ApiChyba) {
        setChyby(error.data.pole ?? {});
        setChyba(error.message);
      } else setChyba('Návštěvu se nepodařilo založit.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title="Nová návštěva"
      footer={<><Button onClick={onClose} disabled={busy}>Zrušit</Button><Button variant="primary" type="submit" form={formId} loading={busy}>Založit návštěvu</Button></>}
    >
      <form id={formId} className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void zalozit(); }}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Field label="Křestní jméno dítěte" error={chyby.jmeno}><TextInput value={jmeno} onChange={(e) => setJmeno(e.target.value)} maxLength={40} autoFocus /></Field>
          <Field label="Věk" error={chyby.vek}><TextInput value={vek} onChange={(e) => setVek(e.target.value)} inputMode="numeric" maxLength={2} suffix="let" /></Field>
        </div>
        <Field label="Vyšetření" error={chyby.vysetreni}><Select value={typ} onChange={(v) => setTyp(popisVysetreni(v))} options={vysetreni.map((v) => ({ value: v, label: PROCEDURA_POPIS[v] }))} /></Field>
        <Field label="Oddělení" error={chyby.oddeleni}><Select value={odd} onChange={setOdd} placeholder="Vyberte oddělení" options={oddeleni.map((v) => ({ value: v, label: v }))} /></Field>
        <Field label="Datum a čas (nepovinné)" error={chyby.cas}><TextInput type="datetime-local" value={cas} onChange={(e) => setCas(e.target.value)} /></Field>
        {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
      </form>
    </Dialog>
  );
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
  const moznostiOddeleni = role.spravce ? snapshot?.nastaveni.oddeleni ?? [] : role.oddeleni;
  const vychozi = oddeleni && moznostiOddeleni.includes(oddeleni) ? oddeleni : moznostiOddeleni.length === 1 ? moznostiOddeleni[0] : '';
  const obnovit = () => setRefresh((v) => v + 1);

  useEffect(() => {
    let ziva = true;
    let bezi = false;
    async function nacti() {
      if (bezi) return;
      bezi = true;
      try {
        const data = await api.navstevy.seznam('ceka');
        if (!ziva) return;
        setSeznam(data.filter((n) => n.stav === 'ceka'));
        setChyba('');
      } catch (error) {
        if (ziva) setChyba(error instanceof ApiChyba ? error.message : 'Návštěvy se nepodařilo načíst.');
      } finally { bezi = false; }
    }
    void nacti();
    const casovac = window.setInterval(() => { if (!document.hidden) void nacti(); }, 5000);
    return () => { ziva = false; window.clearInterval(casovac); };
  }, [refresh]);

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
      <PageHeader title="Návštěvy" description="Naplánované návštěvy, které čekají na vydání medvídka." actions={novaAkce} />
      {chyba && <Banner tone="danger" action={<Button onClick={obnovit}>Zkusit znovu</Button>}>{chyba}</Banner>}
      {seznam === null && !chyba && <SkeletonRows rows={3} columns={3} />}
      {seznam !== null && viditelne.length === 0 && <EmptyState icon={<CalendarClock className="h-5 w-5" aria-hidden />} title="Žádná čekající návštěva" text="Návštěvu můžete založit předem a poslat rodiči kód pro domácí přípravu." />}
      {viditelne.length > 0 && <ul className="divide-y divide-border rounded-lg border border-border bg-surface-1">
        {viditelne.map((n) => <li key={n.id} className="grid min-w-0 gap-3 px-4 py-4 lg:grid-cols-[minmax(10rem,1fr)_minmax(10rem,1.5fr)_auto] lg:items-start">
          <div className="min-w-0 break-words">
            <h2 className="text-lg font-semibold">{n.dite_jmeno}{n.dite_vek && <span className="ms-2 text-sm font-normal text-text-muted">{n.dite_vek} let</span>}</h2>
            <p>{PROCEDURA_POPIS[popisVysetreni(n.vysetreni)]} · {n.oddeleni}</p>
            {n.planovano && <time dateTime={n.planovano} className="num text-sm text-text-muted">{datumCas(n.planovano)}</time>}
          </div>
          <PripravaDitete navsteva={n} kompaktni />
          <div className="flex flex-wrap gap-2">
            <PozvatRodice navsteva={n} onZmena={(vyprsi) => obnovitPozvanku(n.id, vyprsi)} />
            <Button variant="ghost" onClick={() => setUzavrit(n)}>Uzavřít</Button>
          </div>
        </li>)}
      </ul>}
      {nova && <NovaNavstevaDialog oddeleni={moznostiOddeleni} vychoziOddeleni={vychozi} onClose={() => setNova(false)} onHotovo={(n) => {
        setSeznam((prev) => [n, ...(prev ?? []).filter((x) => x.id !== n.id)]);
        setNova(false);
        obnovit();
        toast.show({ tone: 'ok', text: 'Návštěva byla založena.' });
      }} />}
      <ConfirmDialog open={Boolean(uzavrit)} title="Uzavřít návštěvu?" text="Uzavřením se ukončí přístup rodiče a návštěvu už nepůjde vybrat při vydání medvídka." confirmLabel="Uzavřít návštěvu" danger busy={busy} onCancel={() => { if (!busy) setUzavrit(null); }} onConfirm={() => void potvrditUzavreni()} />
    </div>
  );
}
