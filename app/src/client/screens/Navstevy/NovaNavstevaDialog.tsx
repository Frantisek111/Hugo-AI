import { useId, useState, type ReactNode } from 'react';
import { jednotkaVeku, popisPacienta } from '../../iris/pacient';
import { usePacienti } from '../../iris/usePacienti';
import { VyhledatDite } from '../../iris/VyhledatDite';
import { useLive } from '../../hooks/useLive';
import { PROCEDURA_POPIS } from '@shared/schema';
import type { PacientFhir } from '@shared/iris';
import type { NovaNavsteva } from '@shared/rodic';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../../api';
import { Button, Dialog, Field, Select, TextInput } from '../../ui';

const VYSETRENI = ['odber', 'ekg', 'uzv', 'jine'] as const;
const typVysetreni = (hodnota: string | undefined): NovaNavsteva['vysetreni'] | undefined => VYSETRENI.find((t) => t === hodnota);
export function NovaNavstevaDialog({ oddeleni, vychoziOddeleni, onClose, onHotovo }: {
  oddeleni: string[];
  vychoziOddeleni: string;
  onClose: () => void;
  onHotovo: (navsteva: Navsteva) => void;
}) {
  const formId = useId();
  const [pacient, setPacient] = useState<PacientFhir>();
  const { spojeni } = useLive();
  const [jmeno, setJmeno] = useState('');
  const [vek, setVek] = useState('');
  const [typ, setTyp] = useState<NovaNavsteva['vysetreni']>('odber');
  const [odd, setOdd] = useState(vychoziOddeleni);
  const [cas, setCas] = useState('');
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const [chyby, setChyby] = useState<Partial<Record<keyof NovaNavsteva, string>>>({});

  const dostupne = spojeni === 'pripojeno';
  const hledani = usePacienti(dostupne && oddeleni.includes(odd) ? odd : undefined);
  const hledaSe = !pacient && hledani.otevreno;
  const plati = !pacient || hledani.pacienti.includes(pacient);

  function vybrat(p: PacientFhir) {
    if (p.oddeleni) setOdd(p.oddeleni);
    setPacient(p);
    setChyba('');
    setJmeno(p.jmeno);
    setVek(p.vek != null ? String(p.vek) : '');
    const dnes = typVysetreni(p.vysetreni_dnes);
    setTyp(dnes ?? 'odber');
    setChyby({});
  }

  function rucne() {
    setPacient(undefined);
    setChyba('');
    setTyp('odber');
    setJmeno('');
    setVek('');
    setChyby({});
  }

  async function zalozit() {
    if (busy || hledaSe || !plati || !dostupne) return;
    setChyba('');
    const pole: typeof chyby = {};
    const datum = cas ? new Date(cas) : null;
    if (!jmeno.trim()) pole.jmeno = 'Zadejte křestní jméno dítěte.';
    if (vek.trim() && (!/^\d{1,2}$/.test(vek.trim()) || Number(vek) > 18)) pole.vek = 'Zadejte věk od 0 do 18 let.';
    if (!oddeleni.includes(odd)) pole.oddeleni = 'Vyberte oddělení.';
    if (pacient?.oddeleni && pacient.oddeleni !== odd) {
      pole.oddeleni = 'Vyberte dítě ze správného oddělení.';
    }
    if (datum && !Number.isFinite(datum.getTime())) pole.cas = 'Zadejte platné datum a čas.';
    setChyby(pole);
    if (Object.keys(pole).length) return;
    setBusy(true);
    try {
      onHotovo(await api.navstevy.nova({
        jmeno: jmeno.trim(), vek: vek.trim(), vysetreni: typ, oddeleni: odd,
        ...(datum ? { cas: datum.toISOString() } : {}),
        ...(pacient ? { fhir_patient: pacient.id } : {}),
      }));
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
      footer={<><Button onClick={onClose} disabled={busy}>Zrušit</Button><Button variant="primary" type="submit" form={formId} loading={busy} disabled={hledaSe || !plati || !dostupne}>Založit návštěvu</Button></>}
    >
      <form id={formId} className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void zalozit(); }}>
        {oddeleni.length > 1 && <Field label="Oddělení" error={chyby.oddeleni}><Select value={odd} onChange={setOdd}
          disabled={busy || Boolean(pacient)}
          placeholder="Vyberte oddělení" options={oddeleni.map((v) => ({ value: v, label: v }))} /></Field>}
        {pacient ? (
          <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface-2 px-3 py-2">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{pacient.jmeno}</span>
              <span className="num block text-sm text-text-muted">{[popisPacienta(pacient), 'z nemocničního systému'].filter(Boolean).join(' · ')}</span>
            </span>
            <Button disabled={busy} onClick={() => { rucne(); hledani.otevrit(); }}>Změnit dítě</Button>
          </div>
        ) : (
          <>
            <VyhledatDite hledani={hledani} disabled={busy} />
            {hledani.otevreno && hledani.pacienti.length > 0 && (
              <ul aria-label="Děti z nemocničního systému" className="m-0 max-h-64 list-none divide-y divide-border overflow-y-auto rounded-lg border border-border p-0">
                {hledani.pacienti.map((p) => (
                  <li key={p.id}>
                    <Radek onClick={() => vybrat(p)}>
                      <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{p.jmeno}</span>
                      <span className="num min-w-0 text-sm text-text-muted">{popisPacienta(p)}</span>
                    </Radek>
                  </li>
                ))}
              </ul>
            )}
            {!hledani.otevreno && (
              <>
                {odd && !hledani.zapnuto && !hledani.bezi && <p className="text-sm text-text-muted">Nemocniční systém teď děti nenabízí. Zadejte dítě ručně.</p>}
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
                  <Field label="Křestní jméno dítěte" error={chyby.jmeno}><TextInput value={jmeno} onChange={(e) => setJmeno(e.target.value)} maxLength={40} autoFocus autoComplete="off" disabled={busy} /></Field>
                  <Field label="Věk" error={chyby.vek}><TextInput value={vek} onChange={(e) => setVek(e.target.value)} inputMode="numeric" maxLength={2} suffix={jednotkaVeku(Number(vek))} autoComplete="off" disabled={busy} /></Field>
                </div>
              </>
            )}
          </>
        )}

        {!hledaSe && <>
          <Field label="Vyšetření" error={chyby.vysetreni}><Select value={typ} disabled={busy} onChange={(v) => setTyp(typVysetreni(v) ?? 'odber')} options={VYSETRENI.map((v) => ({ value: v, label: PROCEDURA_POPIS[v] }))} /></Field>
          {oddeleni.length <= 1 && <Field label="Oddělení" error={chyby.oddeleni}><Select value={odd} onChange={setOdd}
            disabled={busy || Boolean(pacient)} placeholder="Vyberte oddělení" options={oddeleni.map((v) => ({ value: v, label: v }))} /></Field>}
          <Field label="Datum a čas (nepovinné)" error={chyby.cas}><TextInput type="datetime-local" value={cas} disabled={busy} onChange={(e) => setCas(e.target.value)} /></Field>
        </>}
        {pacient && !plati && <p role="alert" className="text-danger-ink">Výběr už neplatí. Zvolte „Změnit dítě“ a ověřte údaje znovu.</p>}
        {pacient && chyby.jmeno && <p role="alert" className="text-danger-ink">{chyby.jmeno}</p>}
        {!dostupne && <p role="status" className="text-warn-ink">Čekám na obnovení spojení s Centrem.</p>}
        {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
      </form>
    </Dialog>
  );
}

/** řádek seznamu = tlačítko (výběr hned přepne na vybrané dítě, proto ne radio: šipky by vybíraly) */
function Radek({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2 text-start hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[rgb(var(--accent))] coarse:min-h-14"
    >
      {children}
    </button>
  );
}
