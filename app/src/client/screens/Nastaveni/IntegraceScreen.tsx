import { useCallback, useEffect, useState } from 'react';
import { Database, PlugZap, RefreshCw, Send } from 'lucide-react';
import type { FhirOperace, IrisStav, IrisTest } from '@shared/iris';
import { api, ApiChyba } from '../../api';
import { jenCas } from '../../lib/format';
import { Badge, Banner, Button, Card, ConfirmDialog, StatusDot, useToast } from '../../ui';

const STAV_OPERACE: Record<FhirOperace['stav'], { text: string; tone: 'ok' | 'warn' | 'danger' }> = {
  ok: { text: 'Odesláno', tone: 'ok' },
  ceka: { text: 'Čeká', tone: 'warn' },
  chyba: { text: 'Chyba', tone: 'danger' },
};

function Radek({ nazev, ok, text }: { nazev: string; ok: boolean | null; text: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-2 last:border-b-0">
      <span className="font-medium">{nazev}</span>
      <StatusDot tone={ok === null ? 'offline' : ok ? 'ok' : 'danger'} text={text} />
    </div>
  );
}

/** Nastavení → Integrace (jen správce): InterSystems IRIS for Health – stav, test, fronta FHIR, demo data. */
export default function IntegraceScreen() {
  const toast = useToast();
  const [stav, setStav] = useState<IrisStav | null>(null);
  const [chyba, setChyba] = useState('');
  const [test, setTest] = useState<IrisTest | null>(null);
  const [testuji, setTestuji] = useState(false);
  const [seed, setSeed] = useState(false);
  const [plnim, setPlnim] = useState(false);

  const nacist = useCallback(async () => {
    try {
      setStav(await api.iris.stav());
      setChyba('');
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Stav integrace se nepodařilo načíst.');
    }
  }, []);

  useEffect(() => {
    void nacist();
    const t = window.setInterval(() => void nacist(), 5000);
    return () => window.clearInterval(t);
  }, [nacist]);

  async function otestovat() {
    setTestuji(true);
    try {
      setTest(await api.iris.test());
      await nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Test se nepodařil.' });
    } finally {
      setTestuji(false);
    }
  }

  async function naplnit() {
    setPlnim(true);
    try {
      const r = await api.iris.seed();
      toast.show({ tone: 'ok', text: r.uz_bylo ? 'Demo data už v IRIS jsou, nic se nepřidalo.' : `Hotovo: ${r.pacientu} dětí a ${r.souhrnu} souhrnů v IRIS.` });
      setSeed(false);
      await nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Demo data se nepodařilo zapsat.', durationMs: 10000 });
    } finally {
      setPlnim(false);
    }
  }

  async function znovu(op: FhirOperace) {
    try {
      await api.iris.znovu(op.id);
      toast.show({ tone: 'ok', text: `${op.typ}: posláno znovu.` });
      await nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Nepodařilo se.' });
    }
  }

  if (chyba) return <Banner tone="danger">{chyba}</Banner>;
  if (!stav) return <p className="text-text-muted">Načítám stav integrace…</p>;

  return (
    <div className="flex flex-col gap-6">
      <Card padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">InterSystems IRIS for Health</h2>
            <p className="text-text-muted">
              HUGO zná dítě z nemocničního systému dřív, než ho pozdraví, a co se dozví, vrací do nemocnice jako FHIR.
            </p>
          </div>
          <Badge tone={stav.zapnuto ? 'ok' : 'neutral'}>{stav.zapnuto ? 'Zapnuto' : 'Vypnuto'}</Badge>
        </div>
        {!stav.zapnuto ? (
          <Banner tone="info">
            Integrace je vypnutá. Aplikace funguje dál, jen nepersonalizuje. Zapnete ji v souboru <code>app/.env</code> řádkem
            {' '}<code>IRIS_ENABLED=1</code> (návod v README, kapitola 13).
          </Banner>
        ) : null}
        <div>
          <Radek nazev={`FHIR R4 (${stav.fhir_url || 'adresa nenastavena'})`} ok={stav.zapnuto ? stav.fhir.ok : null}
            text={!stav.zapnuto ? 'Vypnuto' : stav.fhir.ok ? 'Odpovídá' : stav.fhir.chyba ?? 'Zatím neověřeno'} />
          <Radek nazev="SQL (oficiální ovladač intersystems-irispython)" ok={stav.zapnuto ? stav.sql.ok : null}
            text={!stav.zapnuto ? 'Vypnuto' : stav.sql.ok ? 'Odpovídá' : stav.sql.chyba ?? 'Zatím neověřeno'} />
          <Radek nazev={`Vektorové hledání (${stav.vektory.dimenze} rozměrů, vícejazyčný model)`} ok={stav.zapnuto ? stav.vektory.ok : null}
            text={!stav.zapnuto ? 'Vypnuto' : stav.vektory.ok ? `${stav.vektory.zaznamu ?? 0} záznamů v HUGO.Pamet` : stav.vektory.chyba ?? 'Zatím neověřeno'} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<PlugZap className="h-4 w-4" />} loading={testuji} disabled={!stav.zapnuto} onClick={() => void otestovat()}>
            Otestovat spojení
          </Button>
          <Button icon={<Database className="h-4 w-4" />} disabled={!stav.zapnuto} onClick={() => setSeed(true)}>
            Naplnit demo data
          </Button>
          <Button icon={<RefreshCw className="h-4 w-4" />} onClick={() => void nacist()}>Obnovit</Button>
        </div>
        {test ? (
          <ul className="flex flex-col gap-1 text-sm" aria-live="polite">
            <li><Badge tone={test.fhir.ok ? 'ok' : 'danger'}>FHIR {test.fhir.ok ? 'OK' : 'chyba'}</Badge> {test.fhir.zprava}{test.fhir.ms != null ? ` (${test.fhir.ms} ms)` : ''}</li>
            <li><Badge tone={test.sql.ok ? 'ok' : 'danger'}>SQL {test.sql.ok ? 'OK' : 'chyba'}</Badge> {test.sql.zprava}{test.sql.ms != null ? ` (${test.sql.ms} ms)` : ''}</li>
          </ul>
        ) : null}
      </Card>

      <Card padding="lg" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Fronta zápisů do FHIR</h2>
          <p className="text-text-muted">
            Čeká <span className="num font-medium text-text">{stav.fronta.cekajici}</span>, s chybou{' '}
            <span className="num font-medium text-text">{stav.fronta.chybne}</span>. Nic se neztratí: neúspěšné zápisy se opakují samy.
          </p>
        </div>
        {stav.operace.length === 0 ? (
          <p className="text-text-muted">Zatím žádné operace. Objeví se po prvním vydání medvídka s IRIS zapnutým.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Posledních 20 operací FHIR</caption>
              <thead className="text-text-muted">
                <tr><th className="py-2 pr-3 font-medium">Čas</th><th className="pr-3 font-medium">Operace</th><th className="pr-3 font-medium">Zdroj</th><th className="pr-3 font-medium">FHIR id</th><th className="pr-3 font-medium">Stav</th><th className="font-medium"><span className="sr-only">Akce</span></th></tr>
              </thead>
              <tbody>
                {stav.operace.map((op) => (
                  <tr key={op.id} className="border-t border-border align-top">
                    <td className="num py-2 pr-3"><time dateTime={op.cas}>{jenCas(op.cas)}</time></td>
                    <td className="pr-3">{op.metoda} {op.typ}</td>
                    <td className="pr-3 text-text-muted">{op.klic.split(':')[0]}</td>
                    <td className="num pr-3">{op.fhir_id ?? '—'}</td>
                    <td className="pr-3">
                      <Badge tone={STAV_OPERACE[op.stav].tone}>{STAV_OPERACE[op.stav].text}{op.pokusy > 1 ? `, pokus ${op.pokusy}` : ''}</Badge>
                      {op.chyba ? <p className="mt-1 max-w-xs break-words text-text-muted">{op.http ? `HTTP ${op.http}: ` : ''}{op.chyba}</p> : null}
                    </td>
                    <td>{op.stav !== 'ok' ? <Button icon={<Send className="h-4 w-4" />} onClick={() => void znovu(op)}>Poslat znovu</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card padding="lg" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Jak to spolu mluví</h2>
        <p className="text-text-muted">
          Medvídek ⇄ HUGO Centrum ⇄ IRIS (FHIR R4 + Vector Search). Do FHIR jde návštěva (Encounter), strach před a po
          (Observation), prosby dítěte (Communication), přivolání sestry (Flag), předávací souhrn (DocumentReference) a medvídek
          (Device). Celý přepis rozhovoru nikdy. Profil pro HUGO z nemocničních dat vždy nejdřív vidí a schválí sestra.
        </p>
      </Card>

      <ConfirmDialog
        open={seed}
        title="Naplnit demo data do IRIS?"
        text="Zapíše čtyři ukázkové děti (Tomáš, Olena, Ema, Jakub) a 18 starších anonymních návštěv. Podruhé se nic nepřidá."
        confirmLabel="Naplnit"
        busy={plnim}
        onConfirm={() => void naplnit()}
        onCancel={() => setSeed(false)}
      />
    </div>
  );
}
