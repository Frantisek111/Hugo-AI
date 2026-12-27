import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { jednotkaVeku, popisPacienta } from '../../iris/pacient';
import { usePacienti } from '../../iris/usePacienti';
import { VyhledatDite } from '../../iris/VyhledatDite';
import { useLive } from '../../hooks/useLive';
import { PROCEDURA_POPIS, PROCEDURY } from '@shared/schema';
import type { PacientFhir } from '@shared/iris';
import type { NovaNavsteva } from '@shared/rodic';
import type { Navsteva } from '@shared/vysetreni';
import { moznostiTerminu } from '../../lib/termin';
import { TerminNavstevy, type ZadaniTerminu } from './TerminNavstevy';
import { api, ApiChyba } from '../../api';
import { Button, Dialog, Field, Select, TextInput } from '../../ui';

const typVysetreni = (hodnota: string | undefined): NovaNavsteva['vysetreni'] | undefined => PROCEDURY.find((t) => t === hodnota);
export function NovaNavstevaDialog({ oddeleni, vychoziOddeleni, onClose, onHotovo, onKontrola }: {
  oddeleni: string[];
  vychoziOddeleni: string;
  onClose: () => void;
  onHotovo: (navsteva: Navsteva) => void;
  onKontrola: (oddeleni: string) => void;
}) {
  const formId = useId();
  const [pacient, setPacient] = useState<PacientFhir>();
  const { spojeni } = useLive();
  const [jmeno, setJmeno] = useState('');
  const [vek, setVek] = useState('');
  const [typ, setTyp] = useState<NovaNavsteva['vysetreni']>('');
  const [odd, setOdd] = useState(vychoziOddeleni);
  const [termin, setTermin] = useState<ZadaniTerminu | null>(null);
  const moznosti = useMemo(() => moznostiTerminu(termin?.datum ?? '', termin?.cas ?? ''), [termin]);
  const iso = moznosti.typ === 'jeden' ? moznosti.iso
    : moznosti.typ === 'dva' && termin?.poradi ? moznosti[termin.poradi] : undefined;
  const [busy, setBusy] = useState(false);
  const [nejiste, setNejiste] = useState(false);
  const odesilani = useRef<AbortController>();
  useEffect(() => () => {
    odesilani.current?.abort();
    odesilani.current = undefined;
  }, []);
  const [chyba, setChyba] = useState('');
  const [chyby, setChyby] = useState<Partial<Record<keyof NovaNavsteva, string>>>({});

  const odeslat = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!termin?.poradi) return;
    const tlacitko = odeslat.current;
    const volby = tlacitko?.form?.querySelector('input[type="radio"]:checked')?.closest('fieldset');
    if (!tlacitko || !volby || volby.closest('[inert]') || document.querySelector('[role="alertdialog"]')) return;
    // Po volbě přibude potvrzení času. Tlačítka ukážeme jen tehdy, když zůstanou vidět i obě volby.
    const pruh = Number.parseFloat(document.documentElement.style.getPropertyValue('--banner-h')) || 0;
    const vyska = (window.visualViewport?.height ?? window.innerHeight) - pruh;
    if (tlacitko.getBoundingClientRect().bottom - volby.getBoundingClientRect().top + 32 <= vyska) {
      tlacitko.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [termin?.poradi]);

  const zameritChybu = useRef(false);
  useLayoutEffect(() => {
    if (!zameritChybu.current) return;
    zameritChybu.current = false;
    const pole = document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)');
    if (!pole || pole.closest('[inert]') || document.querySelector('[role="alertdialog"]')) return;
    // Po otevření klávesnice nechat prostor také pro vysvětlení pod chybným polem.
    pole.focus({ preventScroll: true });
    pole.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [chyby, formId]);

  const dostupne = spojeni === 'pripojeno';
  const hledani = usePacienti(dostupne && oddeleni.includes(odd) ? odd : undefined);
  const hledaSe = !pacient && hledani.otevreno;
  const plati = !pacient || hledani.pacienti.includes(pacient);

  function vybrat(p: PacientFhir) {
    if (p.oddeleni) setOdd(p.oddeleni);
    setPacient(p);
    setTermin(null);
    setChyba('');
    setJmeno(p.jmeno);
    setVek(p.vek != null ? String(p.vek) : '');
    const dnes = typVysetreni(p.vysetreni_dnes);
    setTyp(dnes ?? '');
    setChyby({});
  }

  function rucne() {
    setPacient(undefined);
    setTermin(null);
    setChyba('');
    setTyp('');
    setJmeno('');
    setVek('');
    setChyby({});
  }

  async function zalozit() {
    if (odesilani.current || busy || nejiste || hledaSe || !plati || !dostupne) return;
    setChyba('');
    const pole: typeof chyby = {};
    if (!jmeno.trim()) pole.jmeno = 'Zadejte křestní jméno dítěte.';
    if (vek.trim() && (!/^\d{1,2}$/.test(vek.trim()) || Number(vek) > 18)) pole.vek = 'Zadejte věk od 0 do 18 let.';
    if (!oddeleni.includes(odd)) pole.oddeleni = 'Vyberte oddělení.';
    if (pacient?.oddeleni && pacient.oddeleni !== odd) {
      pole.oddeleni = 'Vyberte dítě ze správného oddělení.';
    }
    if (termin && moznosti.typ === 'bez') pole.cas = 'Zadejte datum a čas, nebo zvolte „Odebrat termín“.';
    if (moznosti.typ === 'chyba') pole.cas = moznosti.zprava;
    if (moznosti.typ === 'dva' && !iso) pole.cas = 'Vyberte, jestli návštěva připadá na letní, nebo zimní čas.';
    if (Object.keys(pole).length) {
      zameritChybu.current = true;
      setChyby(pole);
      return;
    }
    setChyby({});
    const dotaz = new AbortController();
    odesilani.current = dotaz;
    setBusy(true);
    let navsteva: Navsteva;
    try {
      navsteva = await api.navstevy.nova({
        jmeno: jmeno.trim(), vek: vek.trim(), vysetreni: typ, oddeleni: odd,
        ...(iso ? { cas: iso } : {}),
        ...(pacient ? { fhir_patient: pacient.id, fhir_vyber: pacient.fhir_vyber } : {}),
      }, dotaz.signal);
    } catch (error) {
      if (dotaz.signal.aborted) return;
      if (error instanceof ApiChyba && error.status !== 0) {
        zameritChybu.current = true;
        setChyby(error.data.pole ?? {});
        setChyba(error.message);
      } else {
        setChyba(error instanceof ApiChyba ? error.message : 'Zkontrolujte čekárnu, než návštěvu založíte znovu.');
        setNejiste(true);
      }
      return;
    } finally {
      if (odesilani.current === dotaz) {
        odesilani.current = undefined;
        setBusy(false);
      }
    }
    if (!dotaz.signal.aborted) onHotovo(navsteva);
  }

  // Zápis už mohl proběhnout. Enter ani opakované kliknutí nesmí založit druhou návštěvu.
  if (nejiste) {
    const zkontrolovat = () => onKontrola(odd);
    return (
      <Dialog open title="Ověřte návštěvu v čekárně" size="sm" onClose={zkontrolovat}
        footer={<Button key="overit" variant="primary" autoFocus onClick={zkontrolovat}>Zkontrolovat čekárnu</Button>}>
        <p role="alert">{chyba}</p>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title="Nová návštěva"
      footer={<>
        <Button onClick={onClose} disabled={busy}>Zrušit</Button>
        <Button ref={odeslat} className="scroll-mb-4" variant="primary" type="submit" form={formId}
          loading={busy} disabled={hledaSe || !plati || !dostupne}>Založit návštěvu</Button>
      </>}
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
          <Field label="Vyšetření" error={chyby.vysetreni}><Select value={typ} disabled={busy} onChange={(v) => setTyp(typVysetreni(v) ?? '')} options={PROCEDURY.map((v) => ({ value: v, label: PROCEDURA_POPIS[v] }))} /></Field>
          {oddeleni.length <= 1 && <Field label="Oddělení" error={chyby.oddeleni}><Select value={odd} onChange={setOdd}
            disabled={busy || Boolean(pacient)} placeholder="Vyberte oddělení" options={oddeleni.map((v) => ({ value: v, label: v }))} /></Field>}
          <TerminNavstevy zadani={termin} moznosti={moznosti} iso={iso} chyba={chyby.cas} disabled={busy}
            onChange={(zadani) => {
              setTermin(zadani);
              if (chyby.cas) setChyby({ ...chyby, cas: undefined });
            }} />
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
