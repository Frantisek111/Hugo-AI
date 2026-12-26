import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { KONTEXT_MAX, type PacientFhir, type ProfilHugo, type ZdrojProfilu } from '@shared/iris';
import { api, ApiChyba } from '../api';
import { Badge, Button } from '../ui';
import { CONTROL_BASE, controlBorder } from '../ui/Field';

const VYSETRENI: Record<string, string> = { odber: 'odběr krve', ekg: 'EKG', uzv: 'echo srdíčka', jine: 'jiné vyšetření' };
const JAZYK: Record<string, string> = { cs: 'čeština', uk: 'ukrajinština', en: 'angličtina', sk: 'slovenština' };

/** „Tomáš, 6 let · odběr krve · vrací se“ */
export function popisPacienta(p: PacientFhir): string {
  const casti = [`${p.jmeno}${p.vek != null ? `, ${p.vek} let` : ''}`];
  if (p.vysetreni_dnes) casti.push(VYSETRENI[p.vysetreni_dnes] ?? p.vysetreni_dnes);
  if (p.jazyk && p.jazyk !== 'cs') casti.push(JAZYK[p.jazyk] ?? p.jazyk);
  if (p.vracejici) casti.push('vrací se');
  return casti.join(' · ');
}

/** Děti z nemocničního systému. Prázdný seznam = IRIS vypnutý/nedostupný nebo nikdo: dialog pak vypadá jako dřív. */
export function usePacientiIris(aktivni: boolean): PacientFhir[] {
  const [pacienti, setPacienti] = useState<PacientFhir[]>([]);
  useEffect(() => {
    if (!aktivni) return;
    let ziva = true;
    api.iris.pacienti().then((l) => { if (ziva) setPacienti(l); }, () => { if (ziva) setPacienti([]); });
    return () => { ziva = false; };
  }, [aktivni]);
  return pacienti;
}

const POPIS_ZDROJE: Record<string, string> = {
  Patient: 'Pacient', ServiceRequest: 'Žádanka', RelatedPerson: 'Doprovod', DocumentReference: 'Záznam',
  Observation: 'Pozorování', vektor: 'Podobná návštěva',
};

function Zdroje({ zdroje }: { zdroje: ZdrojProfilu[] }) {
  if (zdroje.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium text-text-muted">Zdroje ({zdroje.length})</summary>
      <ul className="mt-2 flex flex-col gap-1">
        {zdroje.map((z, i) => (
          <li key={`${z.typ}-${z.id ?? i}`} className="flex flex-wrap items-baseline gap-2">
            <Badge tone={z.typ === 'vektor' ? 'info' : 'neutral'}>{POPIS_ZDROJE[z.typ] ?? 'Nemocniční systém'}</Badge>
            <span>{z.popis}</span>
            {z.skore != null ? <span className="num text-text-muted">shoda {Math.round(z.skore * 100)} %</span> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

export interface ProfilEditorProps {
  patient: string;
  zarizeni?: string;
  vysetreni?: string;
  text: string;
  onText: (text: string) => void;
  /** nadpis „Profil pro HUGO“ jen pro čtečku (když nad editorem už je nadpis kroku, např. v průvodci Vydat) */
  skrytyNadpis?: boolean;
}

/**
 * „Profil pro HUGO“: návrh z nemocničního systému (FHIR) a vektorového hledání, který sestra vždy vidí, může upravit
 * a teprve pak odešle. Změna zdroje, ruční úprava i zavření zneplatní rozpracovaný požadavek.
 */
export function ProfilEditor({ patient, zarizeni, vysetreni, text, onText, skrytyNadpis }: ProfilEditorProps) {
  const id = useId();
  const [profil, setProfil] = useState<ProfilHugo | null>(null);
  const [nacitam, setNacitam] = useState(false);
  const [chyba, setChyba] = useState('');
  const dotaz = useRef<AbortController | null>(null);
  const zapsat = useRef(onText);
  useLayoutEffect(() => { zapsat.current = onText; }, [onText]);

  const vytvorit = useCallback(async () => {
    dotaz.current?.abort();
    const ted = new AbortController();
    dotaz.current = ted;
    setNacitam(true);
    setChyba('');
    try {
      const p = await api.iris.profil({ patient, zarizeni, vysetreni }, ted.signal);
      if (ted.signal.aborted) return;
      setProfil(p);
      zapsat.current(p.text);
    } catch (e) {
      if (ted.signal.aborted) return;
      setChyba(e instanceof ApiChyba ? e.message : 'Profil se nepodařilo sestavit. Medvídka lze vydat i bez něj.');
    } finally {
      if (dotaz.current === ted) {
        dotaz.current = null;
        setNacitam(false);
      }
    }
  }, [patient, zarizeni, vysetreni]);

  useLayoutEffect(() => {
    void vytvorit();
    return () => {
      dotaz.current?.abort();
      dotaz.current = null;
    };
  }, [vytvorit]);

  function upravit(hodnota: string) {
    dotaz.current?.abort();
    dotaz.current = null;
    setNacitam(false);
    setChyba('');
    if (!hodnota) setProfil(null);
    onText(hodnota);
  }

  return (
    <section aria-labelledby={`${id}-nadpis`} className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-surface-2 p-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-nadpis`} className={skrytyNadpis ? 'sr-only' : 'flex items-center gap-2 font-semibold'}>
          Profil pro Huga
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className="text-sm text-text-muted">{nacitam ? 'Načítám návrh profilu…' : profil ? (profil.zpusob === 'claude' ? 'Návrh od umělé inteligence' : 'Návrh ze šablony') : null}</span>
          <Button icon={<RefreshCw className="h-4 w-4" />} loading={nacitam} onClick={() => void vytvorit()}>Vytvořit znovu</Button>
        </div>
      </div>
      <label htmlFor={`${id}-text`} className="sr-only">Text profilu pro medvídka</label>
      <textarea
        id={`${id}-text`}
        rows={6}
        maxLength={KONTEXT_MAX}
        value={text}
        onChange={(e) => upravit(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        placeholder={nacitam ? 'Načítám z nemocničního systému…' : 'Co má medvídek o dítěti vědět.'}
        className={`${CONTROL_BASE} ${controlBorder(false)} resize-y py-2 leading-relaxed`}
      />
      <p className="flex flex-wrap justify-between gap-2 text-xs text-text-muted">
        <span>Text před odesláním zkontrolujte. Vynechte diagnózy, léky a výsledky.</span>
        <span className="num" aria-live="polite">{text.length} z {KONTEXT_MAX} znaků</span>
      </p>
      {chyba ? <p role="alert" className="text-sm font-medium text-danger-ink">{chyba}</p> : null}
      {(text || nacitam) && <div><Button onClick={() => upravit('')}>{text ? 'Vymazat text' : 'Pokračovat bez profilu'}</Button></div>}
      {profil ? <Zdroje zdroje={profil.zdroje} /> : null}
    </section>
  );
}
