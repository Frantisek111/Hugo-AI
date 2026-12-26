import { useCallback, useEffect, useRef, useState } from 'react';
import { Database, PlugZap, RefreshCw, Send } from 'lucide-react';
import type { FhirOperace, IrisStav } from '@shared/iris';
import { api, ApiChyba } from '../../api';
import { datumCas, jenCas } from '../../lib/format';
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
function StavSpojeni({ nazev, stav, uspech = 'Odpovídá' }: {
  nazev: string; stav: IrisStav['fhir']; uspech?: string;
}) {
  const overeno = stav.ok || Boolean(stav.chyba || stav.overeno);
  return (
    <Radek nazev={nazev} ok={overeno ? stav.ok : null}
      text={!overeno ? 'Zatím neověřeno' : stav.ok ? uspech : 'Spojení se nezdařilo'} />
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
  const [testuji, setTestuji] = useState(false);
  const [seed, setSeed] = useState(false);
  const [plnim, setPlnim] = useState(false);

  const otevreno = useRef(true);
  const poradi = useRef(0);
  const aktualniCil = useRef('');
  const nacist = useCallback(async () => {
    const pokus = ++poradi.current;
    try {
      const aktualni = await api.iris.stav(AbortSignal.timeout(10_000));
      if (pokus !== poradi.current) return;
      const cil = JSON.stringify([aktualni.rezim, aktualni.oddeleni, aktualni.fhir_url]);
      if (cil !== aktualniCil.current) {
        setSeed(false);
        aktualniCil.current = cil;
      }
      setStav(aktualni);
      setChyba('');
    } catch (e) {
      if (pokus !== poradi.current) return;
      setSeed(false);
      setChyba(e instanceof ApiChyba ? e.message : 'Stav integrace se nepodařilo načíst.');
    }
  }, []);

  useEffect(() => {
    otevreno.current = true;
    let ziva = true;
    let dalsi: number;
    async function obnovovat() {
      await nacist();
      if (ziva) dalsi = window.setTimeout(obnovovat, 5000);
    }
    void obnovovat();
    return () => {
      otevreno.current = false;
      poradi.current++;
      ziva = false;
      window.clearTimeout(dalsi);
    };
  }, [nacist]);

  async function otestovat() {
    setTestuji(true);
    try {
      const cil = aktualniCil.current;
      await api.iris.test(AbortSignal.timeout(stav?.demo ? 45_000 : 15_000));
      if (!otevreno.current || cil !== aktualniCil.current) return;
      await nacist();
    } catch (e) {
      if (otevreno.current) toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Spojení se nepodařilo ověřit. Zkuste to znovu.' });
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
  const ukazka = stav.zapnuto && stav.rezim === 'ukazka' && stav.demo === true;
  const cteni = stav.zapnuto && stav.rezim === 'cteni' && !stav.demo;
  if (stav.zapnuto && !ukazka && !cteni) {
    return <Banner tone="danger">Režim propojení nelze ověřit. Obnovte stránku a zkontrolujte verzi Centra.</Banner>;
  }

  return (
    <div className="flex flex-col gap-6">
      <Card padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold">Nemocniční systém</h2>
          <Badge tone={ukazka ? 'warn' : cteni ? 'ok' : 'neutral'}>
            {ukazka ? 'Místní ukázka' : cteni ? 'Pouze čtení' : 'Vypnuto'}
          </Badge>
        </div>
        {cteni ? (
          <p>Personál může vyhledat dítě v nemocničním systému, načíst předchozí návštěvy a připravit profil pro Huga.
            Centrum do nemocničního systému nezapisuje.</p>
        ) : ukazka ? (
          <Banner tone="warn">Centrum automaticky odesílá záznamy do místní ukázkové databáze. Používejte pouze smyšlené údaje.</Banner>
        ) : (
          <p>Medvídka můžete vydat i bez propojení. Údaje o dítěti zadáte ručně.
            Přístup k systému InterSystems IRIS for Health nastavuje správce serveru.</p>
        )}
        {stav.zapnuto ? (
          <div>
            {stav.oddeleni ? (
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-border py-2">
                <span className="font-medium">Oddělení</span>
                <span className="min-w-0 break-words">{stav.oddeleni}</span>
              </div>
            ) : null}
            <div className="border-b border-border py-2">
              <p className="font-medium">InterSystems IRIS for Health</p>
              <p className="break-all text-text-muted">{stav.fhir_url || 'Adresa není nastavena'}</p>
            </div>
            <div role="status" aria-busy={testuji}>
              <StavSpojeni
                nazev={stav.fhir.overeno ? `FHIR R4 · ${datumCas(stav.fhir.overeno)}` : 'FHIR R4'}
                stav={stav.fhir}
                uspech={stav.fhir.ms == null ? 'Spojení ověřeno' : `Spojení ověřeno za ${stav.fhir.ms} ms`}
              />
            </div>
            {ukazka ? (
              <>
                <StavSpojeni nazev="Databáze SQL" stav={stav.sql} />
                <StavSpojeni nazev="Vyhledávání podobných záznamů" stav={stav.vektory}
                  uspech={`Počet záznamů: ${stav.vektory.zaznamu ?? '—'}`} />
              </>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {stav.zapnuto ? (
            <Button variant="primary" icon={<PlugZap className="h-4 w-4" />} loading={testuji} onClick={() => void otestovat()}>
              Otestovat spojení
            </Button>
          ) : null}
          {ukazka ? (
            <Button icon={<Database className="h-4 w-4" />} onClick={() => setSeed(true)}>Přidat ukázkové údaje</Button>
          ) : null}
          <Button icon={<RefreshCw className="h-4 w-4" />} onClick={() => void nacist()}>Obnovit</Button>
        </div>
      </Card>

      {ukazka ? (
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
          <p className="text-sm text-text-muted">
            Do ukázky se přenáší návštěva, míra strachu před vyšetřením a po něm, prosby, přivolání sestry,
            předávací souhrn a údaje o medvídkovi. Celý přepis rozhovoru zůstává v Centru.
          </p>
        </Card>
      ) : null}

      <ConfirmDialog
        open={seed && ukazka}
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
