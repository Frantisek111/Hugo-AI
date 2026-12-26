import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Search, UserRoundPlus } from 'lucide-react';
import { PROCEDURA_POPIS } from '@shared/schema';
import type { PacientFhir } from '@shared/iris';
import type { NovaNavsteva } from '@shared/rodic';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../../api';
import { Button, Dialog, Field, Select, TextInput } from '../../ui';

const VYSETRENI = ['odber', 'ekg', 'uzv', 'jine'] as const;
const typVysetreni = (hodnota: string | undefined): NovaNavsteva['vysetreni'] | undefined => VYSETRENI.find((t) => t === hodnota);
const formatNarozeni = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });

/** „6 let · nar. 29. 8. 2020“ */
export function popisPacienta(p: Pick<PacientFhir, 'vek' | 'narozeni'>): string {
  const narozeni = p.narozeni && Number.isFinite(Date.parse(p.narozeni)) ? `nar. ${formatNarozeni.format(new Date(p.narozeni))}` : '';
  return [p.vek != null ? `${p.vek} let` : '', narozeni].filter(Boolean).join(' · ');
}

type Rezim = { typ: 'hledat' } | { typ: 'pacient'; pacient: PacientFhir } | { typ: 'nove' };

/**
 * Seznam dětí z nemocničního systému (IRIS FHIR), hledání na serveru po 250 ms. null = ještě se načítá.
 * Výsledky platí jen pro dotaz, ke kterému patří: po změně textu se staré řádky schovají, aby sestra
 * nevybrala dítě, které hledání neodpovídá.
 */
export function vysledkyProDotaz<T>(posledni: { dotaz: string; pacienti: T[] } | null, hledat: string): T[] | null {
  return posledni && posledni.dotaz === hledat ? posledni.pacienti : null;
}

function usePacienti(hledat: string): { pacienti: PacientFhir[] | null; nedostupny: boolean } {
  const [posledni, setPosledni] = useState<{ dotaz: string; pacienti: PacientFhir[] } | null>(null);
  const [nedostupny, setNedostupny] = useState(false);
  const prvni = useRef(true);
  useEffect(() => {
    let ziva = true;
    const casovac = window.setTimeout(() => {
      api.iris.pacienti(hledat).then((l) => {
        if (!ziva) return;
        setPosledni({ dotaz: hledat, pacienti: l });
        // bez IRIS (vypnutý / nedostupný) vrátí server prázdný seznam: bez hledání to znamená „nic k výběru“
        if (prvni.current) { setNedostupny(l.length === 0); prvni.current = false; }
      }, () => {
        if (!ziva) return;
        setPosledni({ dotaz: hledat, pacienti: [] });
        if (prvni.current) { setNedostupny(true); prvni.current = false; }
      });
    }, prvni.current ? 0 : 250);
    return () => { ziva = false; window.clearTimeout(casovac); };
  }, [hledat]);
  return { pacienti: vysledkyProDotaz(posledni, hledat), nedostupny };
}

export function NovaNavstevaDialog({ oddeleni, vychoziOddeleni, onClose, onHotovo }: {
  oddeleni: string[];
  vychoziOddeleni: string;
  onClose: () => void;
  onHotovo: (navsteva: Navsteva) => void;
}) {
  const formId = useId();
  const [rezim, setRezim] = useState<Rezim>({ typ: 'hledat' });
  const [hledat, setHledat] = useState('');
  const { pacienti, nedostupny } = usePacienti(hledat);
  const [jmeno, setJmeno] = useState('');
  const [vek, setVek] = useState('');
  const [typ, setTyp] = useState<NovaNavsteva['vysetreni']>('odber');
  const [odd, setOdd] = useState(vychoziOddeleni);
  const [cas, setCas] = useState('');
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const [chyby, setChyby] = useState<Partial<Record<keyof NovaNavsteva, string>>>({});

  // bez nemocničního systému rovnou ruční zadání
  useEffect(() => { if (nedostupny) setRezim((r) => (r.typ === 'hledat' ? { typ: 'nove' } : r)); }, [nedostupny]);

  function vybrat(p: PacientFhir) {
    if (p.oddeleni) setOdd(p.oddeleni);
    setRezim({ typ: 'pacient', pacient: p });
    setJmeno(p.jmeno);
    setVek(p.vek != null ? String(p.vek) : '');
    const dnes = typVysetreni(p.vysetreni_dnes);
    setTyp(dnes ?? 'odber');
    setChyby({});
  }

  function rucne() {
    setRezim({ typ: 'nove' });
    setTyp('odber');
    setJmeno('');
    setVek('');
    setChyby({});
  }

  async function zalozit() {
    if (busy) return;
    setChyba('');
    const pole: typeof chyby = {};
    const datum = cas ? new Date(cas) : null;
    if (rezim.typ === 'hledat') pole.jmeno = 'Vyberte dítě ze seznamu, nebo „Nové dítě (bez záznamu)“.';
    else if (!jmeno.trim()) pole.jmeno = 'Zadejte křestní jméno dítěte.';
    if (vek.trim() && (!/^\d{1,2}$/.test(vek.trim()) || Number(vek) > 18)) pole.vek = 'Zadejte věk od 0 do 18 let.';
    if (!oddeleni.includes(odd)) pole.oddeleni = 'Vyberte oddělení.';
    if (rezim.typ === 'pacient' && rezim.pacient.oddeleni && rezim.pacient.oddeleni !== odd) {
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
        ...(rezim.typ === 'pacient' ? { fhir_patient: rezim.pacient.id } : {}),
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
      footer={<><Button onClick={onClose} disabled={busy}>Zrušit</Button><Button variant="primary" type="submit" form={formId} loading={busy}>Založit návštěvu</Button></>}
    >
      <form id={formId} className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void zalozit(); }}>
        {rezim.typ === 'hledat' && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
            <legend className="mb-2 font-medium">Dítě</legend>
            <Field label="Hledat v nemocničním systému" error={chyby.jmeno}>
              <TextInput type="search" icon={<Search className="h-4 w-4" />} value={hledat} onChange={(e) => setHledat(e.target.value)}
                autoFocus autoComplete="off" maxLength={40} placeholder="Jméno dítěte"
                onKeyDown={(e) => {
                  // Enter vybere jediné nalezené dítě, formulář neodešle
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  if (pacienti?.length === 1) vybrat(pacienti[0]!);
                }}
              />
            </Field>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-border" aria-live="polite" aria-busy={pacienti === null}>
              {pacienti === null ? (
                <p className="px-3 py-3 text-text-muted">Hledám…</p>
              ) : pacienti.length === 0 ? (
                <p className="px-3 py-3 text-text-muted">Nikoho takového v nemocničním systému nemáme.</p>
              ) : (
                <ul className="m-0 list-none divide-y divide-border p-0">
                  {pacienti.map((p) => (
                    <li key={p.id}>
                      <Radek onClick={() => vybrat(p)}>
                        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{p.jmeno}</span>
                        <span className="num min-w-0 text-sm text-text-muted">{popisPacienta(p)}</span>
                      </Radek>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-lg border border-border">
              <Radek onClick={rucne}>
                <UserRoundPlus className="h-5 w-5 shrink-0 text-text-muted" aria-hidden />
                <span className="font-medium">Nové dítě (bez záznamu)</span>
              </Radek>
            </div>
          </fieldset>
        )}

        {rezim.typ === 'pacient' && (
          <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface-2 px-3 py-2">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{rezim.pacient.jmeno}</span>
              <span className="num block text-sm text-text-muted">{[popisPacienta(rezim.pacient), 'z nemocničního systému'].filter(Boolean).join(' · ')}</span>
            </span>
            <button type="button" className="min-h-11 rounded px-2 font-medium text-accent-ink underline underline-offset-2 hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--accent))]"
              onClick={() => { setRezim({ typ: 'hledat' }); setJmeno(''); setVek(''); }}
            >změnit</button>
          </div>
        )}

        {rezim.typ === 'nove' && (
          <>
            {nedostupny ? <p className="text-sm text-text-muted">Nemocniční systém teď děti nenabízí. Zadejte dítě ručně.</p> : (
              <p className="text-sm"><button type="button" className="min-h-11 font-medium text-accent-ink underline underline-offset-2 hover:no-underline" onClick={() => setRezim({ typ: 'hledat' })}>Vybrat z nemocničního systému</button></p>
            )}
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
              <Field label="Křestní jméno dítěte" error={chyby.jmeno}><TextInput value={jmeno} onChange={(e) => setJmeno(e.target.value)} maxLength={40} autoFocus autoComplete="off" /></Field>
              <Field label="Věk" error={chyby.vek}><TextInput value={vek} onChange={(e) => setVek(e.target.value)} inputMode="numeric" maxLength={2} suffix="let" autoComplete="off" /></Field>
            </div>
          </>
        )}

        <Field label="Vyšetření" error={chyby.vysetreni}><Select value={typ} onChange={(v) => setTyp(typVysetreni(v) ?? 'odber')} options={VYSETRENI.map((v) => ({ value: v, label: PROCEDURA_POPIS[v] }))} /></Field>
        <Field label="Oddělení" error={chyby.oddeleni}><Select value={odd} onChange={setOdd}
          disabled={rezim.typ === 'pacient' && Boolean(rezim.pacient.oddeleni)}
          placeholder="Vyberte oddělení" options={oddeleni.map((v) => ({ value: v, label: v }))} /></Field>
        <Field label="Datum a čas (nepovinné)" error={chyby.cas}><TextInput type="datetime-local" value={cas} onChange={(e) => setCas(e.target.value)} /></Field>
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
