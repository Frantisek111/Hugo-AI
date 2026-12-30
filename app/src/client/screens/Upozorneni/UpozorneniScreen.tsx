import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellOff, Check, CircleAlert, DoorOpen, Hand, Info, MessageSquareText, OctagonAlert, Pin, type LucideIcon } from 'lucide-react';
import { UROVEN_POPIS, type Uroven, type Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '../../api';
import { VyreseniDialog } from '../../alerts/PrivolaniOverlay';
import { seraditUpozorneni, useAlerts } from '../../alerts/AlertsProvider';
import { useSeznamUpozorneni } from '../../alerts/useSeznamUpozorneni';
import { klicAkce } from '../../alerts/reakce';
import { cekaNaPrevzeti, mimoNavstevu, popisMedvidka, jeMekkaProsba, jeVCesta, jePrivolani, jenVSeznamu } from '../../alerts/privolani';
import { ikonaKomponenta, textUpozorneni } from '../../alerts/text';
import { datumCas, jenCas, relativniCas } from '../../lib/format';
import { Badge, Banner, Button, EmptyState, PageHeader, Switch, cn, useToast, type Tone } from '../../ui';

const TON: Record<Uroven, Tone> = { nalehave: 'danger', dulezite: 'warn', info: 'info' };
const UROVEN_IKONA: Record<Uroven, LucideIcon> = { nalehave: OctagonAlert, dulezite: CircleAlert, info: Info };

/**
 * FÁZE 11: vzhled položky. Čekající prosba = žlutá s ikonou, důležité = výraznější jantarová, naléhavé = červený pruh
 * (celoobrazovkové přivolání zůstává). Vyřízené a tiché informace šedě. Jen tokeny, žádné vlastní barvy.
 */
function vzhled(u: Upozorneni): string {
  if (jenVSeznamu(u)) return 'border-border border-l-border bg-surface-2 text-text-muted';
  const ceka = u.stav === 'nove' || jeVCesta(u);
  if (ceka && jeMekkaProsba(u)) return 'border-warn/50 border-l-warn bg-warn/10';
  if (ceka && u.uroven === 'dulezite') return 'border-warn/40 border-l-warn bg-warn/20';
  if (u.uroven === 'nalehave') return 'border-border border-l-danger bg-surface-1';
  if (u.uroven === 'dulezite') return 'border-border border-l-warn bg-surface-1';
  return 'border-border border-l-info bg-surface-1';
}

const ZDROJ = { medvidek: 'Zachytil medvídek', klasifikator: 'Zachytila kontrola na serveru', oba: 'Zachytil medvídek i kontrola na serveru' } as const;

function casZaJmenem(iso?: string) {
  const cas = iso && jenCas(iso).slice(0, 5);
  return cas ? ', ' + cas : '';
}

function Polozka({ u, onZmena, onVyresit }: { u: Upozorneni; onZmena: () => void; onVyresit: (u: Upozorneni) => void }) {
  const { jduTam, vyresit } = useAlerts();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const privolani = jePrivolani(u);
  const zobrazeno = useRef(Date.now());
  const jde = jeVCesta(u);
  const Prevzeti = mimoNavstevu(u) ? Hand : DoorOpen;
  const jdeCas = u.jde_cas ?? u.prevzato_cas;
  const cas = jenCas(u.cas);
  // krátký text velkým, plné znění (popis, vzkaz, citace) pod ním: nic se nemaže
  const text = textUpozorneni(u);
  const Ikona = ikonaKomponenta(u) ?? UROVEN_IKONA[u.uroven];
  const popis = !u.domov && u.popis?.trim() && u.popis.trim() !== text ? u.popis.trim() : '';
  const vzkaz = !u.domov && u.vzkaz?.trim() && u.vzkaz.trim() !== text && u.vzkaz.trim() !== popis ? u.vzkaz.trim() : '';

  async function jit() {
    if (busy || (jeMekkaProsba(u) && Date.now() - zobrazeno.current < 800)) return;
    setBusy(true);
    const ok = await jduTam(u);
    setBusy(false);
    if (ok) onZmena();
  }

  async function prectene() {
    setBusy(true);
    await vyresit(u);
    setBusy(false);
    onZmena();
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
    <li className={cn('rounded-lg border border-l-4 p-5', vzhled(u))}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge tone={jenVSeznamu(u) ? 'neutral' : TON[u.uroven]}>{UROVEN_POPIS[u.uroven]}</Badge>
        {(u.opakovani ?? 0) > 1 && <Badge tone="neutral" aria-label={`Počet opakování ${u.opakovani}`} className="num">×{u.opakovani}</Badge>}
        {/* FÁZE 8: tiché položky – bez zvuku a okna, jen pro přehled */}
        {jenVSeznamu(u) ? <Badge tone="neutral">{u.potlaceno ? 'Opakování, bez notifikace' : 'Tichá informace'}</Badge> : null}
        {u.prosba ? <Badge tone="warn">Dítě prosí</Badge> : null}
        <Badge tone={privolani ? 'neutral' : 'ok'}>{u.domov ? 'Zápůjčka domů' : privolani ? 'Přivolání sestry' : 'Poznámka bez přivolání'}</Badge>
        {u.eskalovano && u.stav === 'nove' ? <Badge tone="danger">Čeká příliš dlouho</Badge> : null}
        <h3 className="text-lg">
          {u.predchozi ? popisMedvidka(u) : u.nazev_zarizeni}
          {!mimoNavstevu(u) && u.umisteni ? <span className="font-normal text-text-muted">, {u.umisteni}</span> : null}
        </h3>
        {cas ? (
          <time dateTime={u.cas} title={datumCas(u.cas)} className="ml-auto text-sm text-text-muted">
            {cas} ({relativniCas(u.cas)})
          </time>
        ) : <span className="ml-auto text-sm text-text-muted">{datumCas(u.cas)}</span>}
      </div>

      <p className="mt-3 flex items-start gap-2 text-xl font-semibold leading-snug text-text">
        <Ikona aria-hidden className={cn('mt-0.5 h-6 w-6 shrink-0', jenVSeznamu(u) ? 'text-text-muted' : u.uroven === 'nalehave' ? 'text-danger-ink' : u.prosba || u.uroven === 'dulezite' ? 'text-warn-ink' : 'text-info-ink')} />
        <span className="min-w-0 break-words">{text}</span>
      </p>
      {popis ? <p className="mt-2">{popis}</p> : null}
      {vzkaz ? <p className="mt-2">Vzkaz: {vzkaz}</p> : null}
      {!u.domov && u.citace ? <blockquote className="mt-3 border-l-4 border-border-strong pl-3 text-lg">„{u.citace}“</blockquote> : null}
      <p className="mt-3 text-sm text-text-muted">
        {ZDROJ[u.zdroj]}.{!u.domov && u.duvod ? ` ${u.duvod}` : ''}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-border pt-4">
        {u.stav === 'nove' ? (
          privolani ? (
            <Button variant={u.uroven === 'nalehave' ? 'danger' : 'primary'} loading={busy} icon={<Prevzeti className="h-4 w-4" />} onClick={() => void jit()}>
              {mimoNavstevu(u) ? 'Přebírám' : jeMekkaProsba(u) ? 'Vyřizuji' : 'Jdu tam'}
            </Button>
          ) : (
            <Button loading={busy} icon={<Check className="h-4 w-4" />} onClick={() => void prectene()}>Označit jako přečtené</Button>
          )
        ) : jde ? (
          <>
            <p className="inline-flex items-center gap-2 text-ok-ink">
              <Prevzeti className="h-5 w-5" aria-hidden />
              {mimoNavstevu(u) ? 'Převzal/a' : 'Jde'}: <strong>{u.jde_kdo ?? u.prevzal ?? 'někdo ze sester'}</strong>
              {casZaJmenem(jdeCas)}
            </p>
            <Button variant="primary" icon={<Check className="h-4 w-4" />} onClick={() => onVyresit(u)}>Vyřešeno</Button>
          </>
        ) : (
          <p className="inline-flex flex-wrap items-center gap-x-2 text-ok-ink">
            <Check className="h-5 w-5" aria-hidden />
            {privolani ? 'Vyřešil(a)' : 'Přečetl(a)'} <strong>{u.vyreseno_kdo ?? 'někdo ze sester'}</strong>
            {casZaJmenem(u.vyreseno_cas)}
            {u.jde_kdo ? <span className="text-text-muted">({mimoNavstevu(u) ? 'převzal/a' : 'šel(a)'}: {u.jde_kdo})</span> : null}
            {u.poznamka ? <span className="basis-full text-text">Poznámka: {u.poznamka}</span> : null}
          </p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
          <Switch checked={u.ponechat} onChange={(v) => void prepnoutPonechat(v)}>
            <span className="inline-flex items-center gap-1.5"><Pin className="h-4 w-4" aria-hidden />Ponechat pro hlášení</span>
          </Switch>
          {!mimoNavstevu(u) && <Link to={`/zarizeni/${encodeURIComponent(u.zarizeni)}/rozhovory`} className="inline-flex min-h-9 coarse:min-h-11 items-center gap-2 rounded font-medium text-accent underline underline-offset-4">
            <MessageSquareText className="h-4 w-4" aria-hidden />
            Rozhovor
          </Link>}
        </div>
      </div>
    </li>
  );
}

function Seznam() {
  const { vsechna } = useAlerts();
  const { seznam, chyba, nacist } = useSeznamUpozorneni(vsechna, seraditUpozorneni);
  const [vyresit, setVyresit] = useState<Upozorneni | null>(null);
  const vybrane = seznam?.find((u) => u.id === vyresit?.id) ?? null;
  useEffect(() => {
    if (!vybrane || vybrane.stav === 'vyreseno') setVyresit(null);
  }, [vybrane]);

  if (chyba) return <Banner tone="danger" title="Seznam se nenačetl"><p>{chyba}</p><Button className="mt-2" onClick={nacist}>Načíst znovu</Button></Banner>;
  if (!seznam) return <p role="status" className="text-text-muted">Načítám upozornění…</p>;
  if (seznam.length === 0) {
    return (
      <EmptyState
        icon={<BellOff className="h-6 w-6" />}
        title="Žádná upozornění"
        text="Když medvídek zaznamená něco, co má personál vědět, objeví se to tady."
      />
    );
  }
  // FÁZE 11: informace (úroveň info bez přivolání a prosby) nečekají na převzetí: vlastní sekce, nepočítají se
  const cekaji = seznam.filter((u) => cekaNaPrevzeti(u));
  const informace = seznam.filter((u) => u.stav === 'nove' && !cekaNaPrevzeti(u));
  const bezi = seznam.filter((u) => jeVCesta(u));
  const hotova = seznam.filter((u) => u.stav === 'vyreseno');
  const sekce = (id: string, nadpis: string, l: Upozorneni[]) =>
    l.length > 0 ? (
      <section aria-labelledby={id} className="flex flex-col gap-3">
        <h2 id={id} className="text-lg">{nadpis} ({l.length})</h2>
        <ul className="flex flex-col gap-4">{l.map((u) => <Polozka key={klicAkce(u)} u={u} onZmena={nacist} onVyresit={setVyresit} />)}</ul>
      </section>
    ) : null;
  return (
    <div className="flex flex-col gap-8">
      {cekaji.length === 0 && bezi.length === 0 ? <Banner tone="ok" title="Nic nečeká na reakci" /> : null}
      {sekce('u-cekaji', 'Čekají na reakci', cekaji)}
      {sekce('u-bezi', bezi.some(mimoNavstevu) ? 'Převzatá upozornění' : 'Někdo už jde', bezi)}
      {sekce('u-info', 'Informace bez převzetí', informace)}
      {sekce('u-hotova', 'Vyřešená a přečtená', hotova)}
      <VyreseniDialog
        u={vybrane && vybrane.stav !== 'vyreseno' ? vyresit : null}
        aktualni={vybrane}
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
        description="Přivolání na oddělení, naléhavá upozornění z domova a poznámky z rozhovorů. Údaje jsou určené jen zdravotnickému personálu."
      />
      <Seznam />
    </div>
  );
}
