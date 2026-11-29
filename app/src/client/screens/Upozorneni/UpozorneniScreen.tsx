import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellOff, Check, DoorOpen, MessageSquareText, Pin } from 'lucide-react';
import { UROVEN_POPIS, type Uroven, type Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '../../api';
import { VyreseniDialog } from '../../alerts/PrivolaniOverlay';
import { seraditUpozorneni, useAlerts } from '../../alerts/AlertsProvider';
import { jeVCesta, jePrivolani, jenVSeznamu } from '../../alerts/privolani';
import { jenCas, relativniCas } from '../../lib/format';
import { Badge, Banner, Button, Card, EmptyState, PageHeader, Switch, cn, useToast, type Tone } from '../../ui';

const TON: Record<Uroven, Tone> = { nalehave: 'danger', dulezite: 'warn', info: 'info' };
const PRUH: Record<Uroven, string> = { nalehave: 'border-l-danger', dulezite: 'border-l-warn', info: 'border-l-info' };

const ZDROJ = { medvidek: 'Zachytil medvídek', klasifikator: 'Zachytila kontrola na serveru', oba: 'Zachytil medvídek i kontrola na serveru' } as const;

const hodiny = (iso: string) => jenCas(iso).slice(0, 5);

function Polozka({ u, onZmena, onVyresit }: { u: Upozorneni; onZmena: () => void; onVyresit: (u: Upozorneni) => void }) {
  const { jduTam, vyresit } = useAlerts();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const privolani = jePrivolani(u);
  const jde = jeVCesta(u);
  const jdeCas = u.jde_cas ?? u.prevzato_cas;

  async function jit() {
    setBusy(true);
    const ok = await jduTam(u);
    setBusy(false);
    if (ok) onZmena();
  }

  async function prectene() {
    setBusy(true);
    const ok = await vyresit(u);
    setBusy(false);
    if (ok) onZmena();
  }

  async function prepnoutPonechat(v: boolean) {
    try {
      await api.ponechat(u.id, v);
      onZmena();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Nastavení se nepodařilo uložit.' });
    }
  }

  return (
    <Card as="li" padding="none" className={cn('border-l-4 p-5', jenVSeznamu(u) ? 'border-l-border bg-surface-2 text-text-muted' : PRUH[u.uroven])}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge tone={jenVSeznamu(u) ? 'neutral' : TON[u.uroven]}>{UROVEN_POPIS[u.uroven]}</Badge>
        {(u.opakovani ?? 0) > 1 && <Badge tone="neutral" aria-label={`Počet opakování ${u.opakovani}`} className="num">×{u.opakovani}</Badge>}
        {/* FÁZE 8: tiché položky – bez zvuku a okna, jen pro přehled */}
        {jenVSeznamu(u) ? <Badge tone="neutral">{u.potlaceno ? 'Opakování, bez notifikace' : 'Tichá informace'}</Badge> : null}
        <Badge tone={privolani ? 'neutral' : 'ok'}>{privolani ? 'Přivolání sestry' : 'Poznámka bez přivolání'}</Badge>
        {u.eskalovano && u.stav === 'nove' ? <Badge tone="danger">Čeká příliš dlouho</Badge> : null}
        <h3 className="text-lg">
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

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-border pt-4">
        {u.stav === 'nove' ? (
          privolani ? (
            <Button variant={u.uroven === 'nalehave' ? 'danger' : 'primary'} loading={busy} icon={<DoorOpen className="h-4 w-4" />} onClick={() => void jit()}>Jdu tam</Button>
          ) : (
            <Button loading={busy} icon={<Check className="h-4 w-4" />} onClick={() => void prectene()}>Označit jako přečtené</Button>
          )
        ) : jde ? (
          <>
            <p className="inline-flex items-center gap-2 text-ok-ink">
              <DoorOpen className="h-5 w-5" aria-hidden />
              Jde: <strong>{u.jde_kdo ?? u.prevzal ?? 'někdo ze sester'}</strong>
              {jdeCas ? `, ${hodiny(jdeCas)}` : ''}
            </p>
            <Button variant="primary" icon={<Check className="h-4 w-4" />} onClick={() => onVyresit(u)}>Vyřešeno</Button>
          </>
        ) : (
          <p className="inline-flex flex-wrap items-center gap-x-2 text-ok-ink">
            <Check className="h-5 w-5" aria-hidden />
            {privolani ? 'Vyřešil(a)' : 'Přečetl(a)'} <strong>{u.vyreseno_kdo ?? 'někdo ze sester'}</strong>
            {u.vyreseno_cas ? `, ${hodiny(u.vyreseno_cas)}` : ''}
            {u.jde_kdo ? <span className="text-text-muted">(šel(a): {u.jde_kdo})</span> : null}
            {u.poznamka ? <span className="basis-full text-text">Poznámka: {u.poznamka}</span> : null}
          </p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
          <Switch checked={u.ponechat} onChange={(v) => void prepnoutPonechat(v)}>
            <span className="inline-flex items-center gap-1.5"><Pin className="h-4 w-4" aria-hidden />Ponechat pro hlášení</span>
          </Switch>
          <Link to={`/zarizeni/${encodeURIComponent(u.zarizeni)}/rozhovory`} className="inline-flex min-h-9 coarse:min-h-11 items-center gap-2 rounded font-medium text-accent underline underline-offset-4">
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
  const [seznam, setSeznam] = useState<Upozorneni[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [vyresit, setVyresit] = useState<Upozorneni | null>(null);

  // Změní se, kdykoli přibude nebo se změní nějaké upozornění ve snapshotu: seznam se pak načte znovu.
  const podpis = vsechna.map((u) => `${u.id}:${u.stav}:${u.ponechat}:${u.eskalovano}:${u.opakovani}`).join('|');

  const nacist = useCallback(async () => {
    try {
      setSeznam(seraditUpozorneni(await api.upozorneni()));
      setChyba(null);
    } catch (e) {
      // 401 a 423 řeší brána účtu (přihlášení, zámek); tady se nic neukazuje
      if (e instanceof ApiChyba && (e.status === 401 || e.status === 423)) return;
      setChyba(e instanceof ApiChyba ? e.message : 'Upozornění se nepodařilo načíst.');
    }
  }, []);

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
  const bezi = seznam.filter((u) => jeVCesta(u));
  const hotova = seznam.filter((u) => u.stav === 'vyreseno');
  const sekce = (id: string, nadpis: string, l: Upozorneni[]) =>
    l.length > 0 ? (
      <section aria-labelledby={id} className="flex flex-col gap-3">
        <h2 id={id} className="text-lg">{nadpis} ({l.length})</h2>
        <ul className="flex flex-col gap-4">{l.map((u) => <Polozka key={u.id} u={u} onZmena={nacist} onVyresit={setVyresit} />)}</ul>
      </section>
    ) : null;
  return (
    <div className="flex flex-col gap-8">
      {cekaji.length === 0 ? <Banner tone="ok" title="Nic nečeká na reakci" /> : null}
      {sekce('u-cekaji', 'Čekají na reakci', cekaji)}
      {sekce('u-bezi', 'Někdo už jde', bezi)}
      {sekce('u-hotova', 'Vyřešená a přečtená', hotova)}
      <VyreseniDialog
        u={vyresit}
        onClose={() => {
          setVyresit(null);
          void nacist();
        }}
      />
    </div>
  );
}

export default function UpozorneniScreen() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Upozornění"
        description="Přivolání sestry a poznámky z rozhovorů s dětmi. Přivolání se ukazují přes celou obrazovku, poznámky jen tady. Je to citlivý obsah jen pro zdravotnický personál."
      />
      <Seznam />
    </div>
  );
}
