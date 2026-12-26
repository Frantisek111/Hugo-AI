import { useCallback, useEffect, useRef, useState } from 'react';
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

const ZDROJ: Record<string, string> = {
  Encounter: 'Návštěva', Observation: 'Míra strachu', DocumentReference: 'Předávací souhrn',
  Communication: 'Prosba dítěte', Flag: 'Přivolání sestry', Device: 'Medvídek',
};

/** Odpověď externí služby může obsahovat technické údaje a anglický text. */
function StavSpojeni({ nazev, zapnuto, stav, uspech = 'Odpovídá' }: {
  nazev: string; zapnuto: boolean; stav: IrisStav['fhir']; uspech?: string;
}) {
  const overeno = stav.ok || Boolean(stav.chyba || stav.overeno);
  return (
    <Radek nazev={nazev} ok={zapnuto && overeno ? stav.ok : null}
      text={!zapnuto ? 'Vypnuto' : !overeno ? 'Zatím neověřeno' : stav.ok ? uspech : 'Spojení se nezdařilo'} />
  );
}

function Radek({ nazev, ok, text }: { nazev: string; ok: boolean | null; text: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-2 last:border-b-0">
      <span className="min-w-0 break-words font-medium">{nazev}</span>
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

  const poradi = useRef(0);
  const nacist = useCallback(async () => {
    const pokus = ++poradi.current;
    try {
      const aktualni = await api.iris.stav();
      if (pokus !== poradi.current) return;
      setStav(aktualni);
      if (!aktualni.zapnuto || !('demo' in aktualni && aktualni.demo === true)) setSeed(false);
      setChyba('');
    } catch (e) {
      if (pokus !== poradi.current) return;
      setChyba(e instanceof ApiChyba ? e.message : 'Stav integrace se nepodařilo načíst.');
    }
  }, []);

  useEffect(() => {
    let ziva = true;
    let dalsi: number;
    async function obnovovat() {
      await nacist();
      if (ziva) dalsi = window.setTimeout(obnovovat, 5000);
    }
    void obnovovat();
    return () => {
      ziva = false;
      window.clearTimeout(dalsi);
    };
  }, [nacist]);

  async function otestovat() {
    setTest(null);
    setTestuji(true);
    try {
      setTest(await api.iris.test());
      await nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Spojení se nepodařilo ověřit. Zkuste to znovu.' });
    } finally {
      setTestuji(false);
    }
  }

  async function naplnit() {
    setPlnim(true);
    try {
      const r = await api.iris.seed();
      toast.show({ tone: 'ok', text: r.uz_bylo ? 'Ukázkové údaje už v IRIS jsou.' : `Počet přidaných dětí: ${r.pacientu}. Počet souhrnů: ${r.souhrnu}.` });
      setSeed(false);
      await nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Ukázkové údaje se nepodařilo zapsat.', durationMs: 10000 });
    } finally {
      setPlnim(false);
    }
  }

  async function znovu(op: FhirOperace) {
    try {
      await api.iris.znovu(op.id);
      toast.show({ tone: 'ok', text: 'Zápis čeká na další pokus o odeslání.' });
      await nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Zápis se nepodařilo znovu zařadit. Obnovte seznam a zkontrolujte stav.' });
    }
  }

  if (chyba) return <Banner tone="danger" action={<Button onClick={() => void nacist()}>Zkusit znovu</Button>}>{chyba}</Banner>;
  if (!stav) return <p role="status" className="text-text-muted">Načítám stav propojení…</p>;
  const muzePridatUkazku = stav.zapnuto && 'demo' in stav && stav.demo === true;

  return (
    <div className="flex flex-col gap-6">
      <Card padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">InterSystems IRIS for Health</h2>
            <p className="text-text-muted">
              Propojení s nemocničním systémem pro načtení profilu dítěte a předávání záznamů o návštěvě.
            </p>
          </div>
          <Badge tone={stav.zapnuto ? 'ok' : 'neutral'}>{stav.zapnuto ? 'Zapnuto' : 'Vypnuto'}</Badge>
        </div>
        {!stav.zapnuto ? (
          <Banner tone="info">
            Medvídka můžete vydat i bez nemocničního systému. Pro zapnutí propojení požádejte správce serveru o nastavení IRIS.
          </Banner>
        ) : null}
        <div>
          <StavSpojeni nazev={`FHIR R4 (${stav.fhir_url || 'adresa nenastavena'})`} zapnuto={stav.zapnuto} stav={stav.fhir} />
          <StavSpojeni nazev="Databáze SQL" zapnuto={stav.zapnuto} stav={stav.sql} />
          <StavSpojeni nazev="Vyhledávání podobných záznamů" zapnuto={stav.zapnuto} stav={stav.vektory}
            uspech={`Počet záznamů: ${stav.vektory.zaznamu ?? '—'}`} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<PlugZap className="h-4 w-4" />} loading={testuji} disabled={!stav.zapnuto} onClick={() => void otestovat()}>
            Otestovat spojení
          </Button>
          {muzePridatUkazku ? (
            <Button icon={<Database className="h-4 w-4" />} onClick={() => setSeed(true)}>Přidat ukázkové údaje</Button>
          ) : null}
          <Button icon={<RefreshCw className="h-4 w-4" />} onClick={() => void nacist()}>Obnovit</Button>
        </div>
        {test && stav.zapnuto ? (
          <ul className="flex flex-col gap-1 text-sm" aria-live="polite">
            <li><Badge tone={test.fhir.ok ? 'ok' : 'danger'}>FHIR {test.fhir.ok ? 'odpovídá' : 'spojení se nezdařilo'}</Badge> {test.fhir.ms != null ? ` (${test.fhir.ms} ms)` : ''}</li>
            <li><Badge tone={test.sql.ok ? 'ok' : 'danger'}>SQL {test.sql.ok ? 'odpovídá' : 'spojení se nezdařilo'}</Badge> {test.sql.ms != null ? ` (${test.sql.ms} ms)` : ''}</li>
          </ul>
        ) : null}
      </Card>

      <Card padding="lg" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Fronta zápisů do FHIR</h2>
          <p className="text-text-muted">
            Čeká <span className="num font-medium text-text">{stav.fronta.cekajici}</span>, s chybou{' '}
            <span className="num font-medium text-text">{stav.fronta.chybne}</span>. Po neúspěšném zápisu se Centrum pokusí údaje odeslat znovu.
          </p>
        </div>
        {stav.operace.length === 0 ? (
          <p className="text-text-muted">Zatím nejsou žádné zápisy do FHIR.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Posledních 20 operací FHIR</caption>
              <thead className="text-text-muted">
                <tr><th className="py-2 pr-3 font-medium">Čas</th><th className="pr-3 font-medium">Operace</th><th className="pr-3 font-medium">Zdroj</th><th className="pr-3 font-medium">ID ve FHIR</th><th className="pr-3 font-medium">Stav</th><th className="font-medium"><span className="sr-only">Akce</span></th></tr>
              </thead>
              <tbody>
                {stav.operace.map((op) => (
                  <tr key={op.id} className="border-t border-border align-top">
                    <td className="num py-2 pr-3"><time dateTime={op.cas}>{jenCas(op.cas)}</time></td>
                    <td className="pr-3">{op.metoda === 'PUT' ? 'Aktualizace' : 'Nový zápis'}</td>
                    <td className="pr-3 text-text-muted">{ZDROJ[op.typ] ?? 'Záznam'} ({op.typ})</td>
                    <td className="num pr-3">{op.fhir_id ?? '—'}</td>
                    <td className="pr-3">
                      <Badge tone={STAV_OPERACE[op.stav].tone}>{STAV_OPERACE[op.stav].text}{op.pokusy > 1 ? `, pokus ${op.pokusy}` : ''}</Badge>
                      {op.chyba ? <p className="mt-1 max-w-xs break-words text-text-muted">Zápis se nezdařil{op.http ? ` (HTTP ${op.http})` : ''}. Ověřte spojení s IRIS.</p> : null}
                    </td>
                    <td>{op.stav !== 'ok' ? <Button disabled={!stav.zapnuto} aria-label={`Poslat znovu – ${ZDROJ[op.typ] ?? op.typ}, ${jenCas(op.cas)}`} icon={<Send className="h-4 w-4" />} onClick={() => void znovu(op)}>Poslat znovu</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card padding="lg" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Co se předává do nemocničního systému</h2>
        <p className="text-text-muted">
          Centrum předává ve formátu FHIR R4 návštěvu (Encounter), míru strachu před vyšetřením a po něm
          (Observation), prosby dítěte (Communication), přivolání sestry (Flag), předávací souhrn (DocumentReference) a medvídek
          (Device). Celý přepis rozhovoru se do FHIR neposílá.
        </p>
      </Card>

      <ConfirmDialog
        open={seed && muzePridatUkazku}
        title="Přidat ukázkové údaje do IRIS?"
        text="Pouze pro zkušební prostředí. Do připojené databáze se zapíšou smyšlené údaje o dětech a návštěvách. Ověřte, že nejde o nemocniční databázi."
        confirmLabel="Přidat ukázkové údaje"
        busy={plnim}
        onConfirm={() => void naplnit()}
        onCancel={() => setSeed(false)}
      />
    </div>
  );
}
