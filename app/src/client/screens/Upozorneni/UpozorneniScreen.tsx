import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellOff, Check, MessageSquareText, Pin } from 'lucide-react';
import { UROVEN_POPIS, type Uroven, type Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '../../api';
import { seraditUpozorneni, useAlerts } from '../../alerts/AlertsProvider';
import { jenCas, relativniCas } from '../../lib/format';
import { Badge, Banner, Button, Card, EmptyState, PageHeader, PinGate, Switch, TextInput, cn, useToast, type Tone } from '../../ui';
import { usePinGate, ulozeneJmeno } from '../../ui/PinGate';

const TON: Record<Uroven, Tone> = { nalehave: 'danger', dulezite: 'warn', info: 'info' };
const PRUH: Record<Uroven, string> = { nalehave: 'border-l-danger', dulezite: 'border-l-warn', info: 'border-l-info' };

const ZDROJ = { medvidek: 'Zachytil medvídek', klasifikator: 'Zachytila kontrola na serveru', oba: 'Zachytil medvídek i kontrola na serveru' } as const;

function Polozka({ u, onZmena }: { u: Upozorneni; onZmena: () => void }) {
  const { prevzit } = useAlerts();
  const gate = usePinGate();
  const toast = useToast();
  const [jmeno, setJmeno] = useState(ulozeneJmeno);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState<string | undefined>();

  async function potvrdit() {
    if (!jmeno.trim()) {
      setChyba('Zadejte své jméno.');
      return;
    }
    setChyba(undefined);
    setBusy(true);
    const ok = await prevzit(u, jmeno.trim());
    setBusy(false);
    if (ok) onZmena();
  }

  async function prepnoutPonechat(v: boolean) {
    try {
      await api.ponechat(u.id, v);
      onZmena();
    } catch (e) {
      if (e instanceof ApiChyba && e.status === 401) gate.vyprsela();
      else toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Nastavení se nepodařilo uložit.' });
    }
  }

  return (
    <Card as="li" padding="none" className={cn('border-l-4 p-5', PRUH[u.uroven])}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge tone={TON[u.uroven]}>{UROVEN_POPIS[u.uroven]}</Badge>
        {u.eskalovano && u.stav === 'nove' ? <Badge tone="danger">Čeká příliš dlouho</Badge> : null}
        <h3 className="font-display text-lg">
          {u.nazev_zarizeni}
          {u.umisteni ? <span className="font-normal text-text-muted">, {u.umisteni}</span> : null}
        </h3>
        <time dateTime={u.cas} title={new Date(u.cas).toLocaleString('cs-CZ')} className="ml-auto text-sm text-text-muted">
          {jenCas(u.cas)} ({relativniCas(u.cas)})
        </time>
      </div>

      <p className="mt-3">{u.popis}</p>
      {u.citace ? <blockquote className="mt-3 border-l-4 border-border-strong pl-3 text-lg">„{u.citace}“</blockquote> : null}
      <p className="mt-3 text-sm text-text-muted">
        {ZDROJ[u.zdroj]}.{u.duvod ? ` ${u.duvod}` : ''}
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3 border-t border-border pt-4">
        {u.stav === 'nove' ? (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void potvrdit();
            }}
          >
            <div className="flex flex-col gap-1">
              <label htmlFor={`prevzit-${u.id}`} className="text-sm font-semibold">Vaše jméno</label>
              <TextInput id={`prevzit-${u.id}`} value={jmeno} onChange={(e) => setJmeno(e.target.value)} invalid={Boolean(chyba)} maxLength={60} className="w-56" autoComplete="name" />
            </div>
            <Button type="submit" variant="primary" loading={busy} icon={<Check className="h-4 w-4" />}>Převzato</Button>
            {chyba ? <p role="alert" className="basis-full text-sm font-semibold text-danger-ink">{chyba}</p> : null}
          </form>
        ) : (
          <p className="inline-flex items-center gap-2 text-ok-ink">
            <Check className="h-5 w-5" aria-hidden />
            Převzal(a) <strong>{u.prevzal}</strong>
            {u.prevzato_cas ? ` v ${jenCas(u.prevzato_cas)}` : ''}
          </p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
          <Switch checked={u.ponechat} onChange={(v) => void prepnoutPonechat(v)}>
            <span className="inline-flex items-center gap-1.5"><Pin className="h-4 w-4" aria-hidden />Ponechat pro hlášení</span>
          </Switch>
          <Link to={`/zarizeni/${encodeURIComponent(u.zarizeni)}/rozhovory`} className="inline-flex min-h-11 items-center gap-2 rounded font-semibold text-accent underline underline-offset-4">
            <MessageSquareText className="h-4 w-4" aria-hidden />
            Rozhovor
          </Link>
        </div>
      </div>
    </Card>
  );
}

function Seznam() {
  const { vsechna } = useAlerts();
  const gate = usePinGate();
  const [seznam, setSeznam] = useState<Upozorneni[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  // Změní se, kdykoli přibude nebo se změní nějaké upozornění ve snapshotu: seznam se pak načte znovu.
  const podpis = vsechna.map((u) => `${u.id}:${u.stav}:${u.ponechat}:${u.eskalovano}`).join('|');

  const nacist = useCallback(async () => {
    try {
      setSeznam(seraditUpozorneni(await api.upozorneni()));
      setChyba(null);
    } catch (e) {
      if (e instanceof ApiChyba && e.status === 401) gate.vyprsela();
      else setChyba(e instanceof ApiChyba ? e.message : 'Upozornění se nepodařilo načíst.');
    }
  }, [gate]);

  useEffect(() => {
    void nacist();
  }, [nacist, podpis]);

  if (chyba) return <Banner tone="danger" title="Seznam se nenačetl">{chyba}</Banner>;
  if (!seznam) return <p role="status" className="text-text-muted">Načítám upozornění…</p>;
  if (seznam.length === 0) {
    return (
      <EmptyState
        icon={<BellOff className="h-6 w-6" />}
        title="Žádná upozornění"
        text="Když medvídek zaznamená něco, co má personál vědět, objeví se to tady. Dokud se tak nestane, je všechno v pořádku."
      />
    );
  }
  const cekaji = seznam.filter((u) => u.stav === 'nove');
  const prevzata = seznam.filter((u) => u.stav === 'prevzato');
  return (
    <div className="flex flex-col gap-8">
      {cekaji.length > 0 ? (
        <section aria-labelledby="u-cekaji" className="flex flex-col gap-3">
          <h2 id="u-cekaji" className="text-lg">Čekají na převzetí ({cekaji.length})</h2>
          <ul className="flex flex-col gap-4">{cekaji.map((u) => <Polozka key={u.id} u={u} onZmena={nacist} />)}</ul>
        </section>
      ) : (
        <Banner tone="ok" title="Všechna upozornění jsou převzatá" />
      )}
      {prevzata.length > 0 ? (
        <section aria-labelledby="u-prevzata" className="flex flex-col gap-3">
          <h2 id="u-prevzata" className="text-lg">Převzatá ({prevzata.length})</h2>
          <ul className="flex flex-col gap-4">{prevzata.map((u) => <Polozka key={u.id} u={u} onZmena={nacist} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}

export default function UpozorneniScreen() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Upozornění" description="Důležité okamžiky z rozhovorů s dětmi. Nejnaléhavější jsou nahoře. Je to citlivý obsah jen pro zdravotnický personál." />
      <PinGate titulek="Upozornění jen pro zdravotnický personál">
        <Seznam />
      </PinGate>
    </div>
  );
}
