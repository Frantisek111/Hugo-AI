import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { PROCEDURA_POPIS, PROCEDURY } from '@shared/schema';
import type { FhirStav, NavstevaFhir } from '@shared/iris';
import { api, ApiChyba } from '../api';
import { Badge, Button, Card, type Tone, useToast } from '../ui';
import { ProfilEditor } from './ProfilHugo';

const STAV: Record<Exclude<FhirStav, 'vypnuto'>, { text: string; tone: Tone }> = {
  synchronizovano: { text: 'IRIS FHIR: uloženo', tone: 'ok' },
  ceka: { text: 'IRIS FHIR: čeká na zápis', tone: 'warn' },
  chyba: { text: 'IRIS FHIR: chyba zápisu', tone: 'danger' },
};
function druhVysetreni(kod: string) {
  const typ = PROCEDURY.find((v) => v === kod);
  return typ ? PROCEDURA_POPIS[typ] : undefined;
}
const datum = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });

/** Štítek stavu zápisu návštěvy do FHIR; bez IRIS nic. */
export function FhirStitek({ stav }: { stav: FhirStav | undefined }) {
  if (!stav || stav === 'vypnuto') return null;
  return <Badge tone={STAV[stav].tone}>{STAV[stav].text}</Badge>;
}

function PredchoziNavstevy({ patient, navsteva }: { patient: string; navsteva: string }) {
  const [navstevy, setNavstevy] = useState<NavstevaFhir[] | null>(null);
  const [chyba, setChyba] = useState('');
  const [pokus, setPokus] = useState(0);
  useEffect(() => {
    const p = new AbortController();
    setNavstevy(null);
    setChyba('');
    const limit = window.setTimeout(() => {
      p.abort();
      setChyba('Nemocniční systém neodpověděl včas.');
    }, 22_000);
    // Zrušený první efekt (StrictMode / rychlé zavření) nesmí vyvolat druhé čtení v nemocnici.
    void Promise.resolve().then(() => p.signal.aborted ? null : api.iris.historie(patient, navsteva, p.signal)).then((seznam) => {
      if (p.signal.aborted) return;
      if (!Array.isArray(seznam) || seznam.some((n) => !n?.encounter
          || (n.datum && !Number.isFinite(Date.parse(n.datum))))) throw new Error();
      setNavstevy(seznam);
    }).catch((e) => {
      if (!p.signal.aborted) setChyba(e instanceof ApiChyba ? e.message : 'Předchozí návštěvy se nepodařilo načíst.');
    }).finally(() => window.clearTimeout(limit));
    return () => { p.abort(); window.clearTimeout(limit); };
  }, [patient, navsteva, pokus]);
  if (chyba) return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-warn-ink">
      {chyba}
      <Button onClick={() => setPokus((p) => p + 1)}>Načíst návštěvy znovu</Button>
    </div>
  );
  if (navstevy === null) return <p role="status" className="text-sm text-text-muted">Načítám předchozí návštěvy…</p>;
  if (navstevy.length === 0) return <p role="status" className="text-sm text-text-muted">V systému nejsou dostupné žádné předchozí záznamy s medvídkem.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {navstevy.map((n) => (
        <li key={n.encounter} className="border-l-4 border-border pl-3">
          <p className="font-medium">
            {[n.datum ? datum.format(new Date(n.datum)) : 'Dříve', druhVysetreni(n.vysetreni)].filter(Boolean).join(' · ')}
            {n.strach_pred != null ? <span className="num ml-2 font-normal text-text-muted">strach {n.strach_pred} → {n.strach_po ?? '?'}</span> : null}
          </p>
          {n.souhrn ? <p className="mt-1 whitespace-pre-line text-sm text-text-muted [overflow-wrap:anywhere]">{n.souhrn}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/** V detailu dítěte z nemocničního systému: Profil pro HUGO (upravit, poslat medvídkovi) a předchozí návštěvy z FHIR. */
interface IrisDetailProps { zarizeni: string; navsteva: string; patient: string; vysetreni: string; dostupny: boolean }

export function IrisDetail(props: IrisDetailProps) {
  return <Detail key={JSON.stringify([props.zarizeni, props.navsteva, props.patient, props.vysetreni])} {...props} />;
}

function Detail({ zarizeni, navsteva, patient, vysetreni, dostupny }: IrisDetailProps) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const [historie, zobrazitHistorii] = useState(false);
  const [profil, zobrazitProfil] = useState(false);
  useEffect(() => {
    const skryt = () => {
      if (!document.hidden) return;
      zobrazitHistorii(false);
      zobrazitProfil(false);
      setText('');
    };
    document.addEventListener('visibilitychange', skryt);
    return () => document.removeEventListener('visibilitychange', skryt);
  }, []);

  async function odeslat() {
    setBusy(true);
    try {
      await api.kontext(zarizeni, text.trim(), navsteva);
      toast.show({ tone: 'ok', text: 'Profil jsme odeslali medvídkovi.' });
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Profil se nepodařilo poslat.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card as="section" aria-label="Z nemocničního systému" className="flex flex-col gap-4">
      <h3 className="text-lg font-semibold">Z nemocničního systému</h3>
      <p className="text-sm text-text-muted">Přístup k údajům dítěte se zaznamená do přehledu činností.</p>
      <div className="flex flex-wrap gap-2">
        <Button aria-expanded={profil} disabled={busy} onClick={() => { zobrazitProfil(!profil); setText(''); }}>
          {profil ? 'Zavřít profil' : 'Připravit profil pro Huga'}
        </Button>
        <Button aria-expanded={historie} onClick={() => zobrazitHistorii(!historie)}>
          {historie ? 'Skrýt předchozí návštěvy' : 'Zobrazit předchozí návštěvy'}
        </Button>
      </div>
      {profil && <>
        <ProfilEditor patient={patient} navsteva={navsteva} zarizeni={zarizeni} vysetreni={vysetreni} text={text} onText={setText} />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={<Send className="h-4 w-4" />} loading={busy} disabled={!dostupny || !text.trim()} onClick={() => void odeslat()}>
            Odeslat medvídkovi
          </Button>
          {!dostupny ? <span className="text-sm text-text-muted">Medvídek není připojený.</span> : null}
        </div>
      </>}
      {historie && (
        <div className="flex flex-col gap-2">
          <h4 className="font-semibold">Předchozí návštěvy</h4>
          <PredchoziNavstevy patient={patient} navsteva={navsteva} />
        </div>
      )}
    </Card>
  );
}
