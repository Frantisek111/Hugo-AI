import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CalendarPlus, House, Link2, WifiOff } from 'lucide-react';
import type { Navsteva } from '@shared/vysetreni';
import type { Upozorneni } from '@shared/udalosti';
import { useAlerts } from '../../alerts/AlertsProvider';
import { VyreseniDialog } from '../../alerts/PrivolaniOverlay';
import { PanelZarizeni } from '../../components/PanelZarizeni';
import { VydatDialog } from '../../components/VydatDialog';
import { useCekarna } from '../../hooks/useCekajiciNavstevy';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { useRole } from '../../hooks/useRole';
import { usePohledy } from '../../hooks/usePohledy';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { useUcet } from '../../ucty/ucet';
import { Banner, Button, EmptyState, Skeleton, useShortcuts, useToast } from '../../ui';
import { Hledat } from '../Navstevy/Hledat';
import { hledani, seraditCekajici } from '../Navstevy/model';
import { NovaNavstevaDialog } from '../Navstevy/NovaNavstevaDialog';
import { PrehledNavstev } from '../Navstevy/PrehledNavstev';
import { VratitDialog } from '../Zarizeni/VratitDialog';
import { MedvidekKarta } from './MedvidekKarta';
import { rozdelit, souhrnHlavicky, upozorneniKarty } from './model';
import { RictOkno, SouhrnOkno } from './Okna';
import { OstatniRadek, VolnyMedvidek } from './Ostatni';

/**
 * Medvídci: hlavní obrazovka sestry. Velká karta pro každého medvídka u dítěte (kroky vyšetření, prosby, strach,
 * rozhovor, akce), dole volní medvídci s „Vydat“ a jeden řádek pro offline. Vydat, provést kroky a vrátit
 * jde bez odchodu z obrazovky. Respektuje výběr oddělení (usePohledy). Stará nástěnka je na /prehled.
 */
export default function MedvidciScreen() {
  const { oddeleni } = useOddeleni();
  return <MedvidciOddeleni key={oddeleni} />;
}

function MedvidciOddeleni() {
  const { nacteno, pohledy, now, snapshot } = usePohledy();
  const { cekajici, obnovit, chyba, pridat } = useCekarna();
  const { oddeleni, nastavit } = useOddeleni();
  const { hash } = useLocation();
  const prejit = useNavigate();
  const role = useRole();
  const moznosti = role.spravce ? snapshot?.nastaveni.oddeleni ?? [] : role.oddeleni;
  const { spojeni } = useLive();
  const pripojeno = spojeni === 'pripojeno';
  const toast = useToast();
  const [dotaz, setDotaz] = useState('');
  const [nova, setNova] = useState(false);
  const [cil, setCil] = useState(() => hash.startsWith('#medvidek-') ? hash.slice(1) : '');
  const [navsteva, setNavsteva] = useState<Navsteva>();
  const { vsechna } = useAlerts();
  const { zamceno } = useUcet();
  const [params, setParams] = useSearchParams();
  const [vydatPro, setVydatPro] = useState<PohledZarizeni | null>(null);
  const [vydatOtevreno, setVydatOtevreno] = useState(false);
  const [vratitPro, setVratitPro] = useState<PohledZarizeni | null>(null);
  const [rictPro, setRictPro] = useState<PohledZarizeni | null>(null);
  const [souhrnPro, setSouhrnPro] = useState<PohledZarizeni | null>(null);
  const [vyresit, setVyresit] = useState<Upozorneni | null>(null);
  const aktualni = vyresit && vsechna.find((u) => u.id === vyresit.id);
  useEffect(() => {
    if (!aktualni || aktualni.stav === 'vyreseno') setVyresit(null);
  }, [aktualni]);

  const skupiny = useMemo(() => rozdelit(pohledy), [pohledy]);

  const filtr = useMemo(() => hledani(dotaz), [dotaz]);
  const vysledek = useMemo(() => filtr.aktivni ? rozdelit(pohledy.filter(filtr.medvidek)) : skupiny, [filtr, pohledy, skupiny]);
  const fronta = useMemo(() => seraditCekajici((cekajici ?? []).filter(filtr.navsteva), now), [cekajici, filtr, now]);
  const pocet = vysledek.uDiteti.length + vysledek.volni.length + vysledek.ostatni.length;
  const odkaz = { pathname: '/navstevy', search: oddeleni ? '?oddeleni=' + encodeURIComponent(oddeleni) : '' };
  const vydat = (p: PohledZarizeni | null, n?: Navsteva) => {
    if (!pripojeno || skupiny.volni.length === 0) return;
    setNavsteva(n);
    setVydatPro(p);
    setVydatOtevreno(true);
  };
  useShortcuts({
    n: (e) => {
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]')) return;
      e.preventDefault();
      vydat(null);
    },
  });

  // Po příchodu z návštěv či po vydání může karta dorazit až dalším snímkem.
  useEffect(() => {
    if (!cil) return;
    const karta = document.getElementById(cil);
    if (!karta) return;
    karta.focus({ preventScroll: true });
    karta.scrollIntoView({ block: 'nearest' });
    setCil('');
  }, [cil, pohledy]);

  // boční panel medvídka (celý přepis s PINem, podrobnosti) drží adresa jako na /prehled: ?zarizeni=<id>&tab=<záložka>
  const otevreneId = params.get('zarizeni');
  const otevreny = pohledy.find((p) => p.device.id === otevreneId) ?? null;
  const otevritPanel = (p: PohledZarizeni, tab?: string) => {
    const next = new URLSearchParams(params);
    next.set('zarizeni', p.device.id);
    if (tab) next.set('tab', tab);
    else next.delete('tab');
    setParams(next);
  };
  const zavritPanel = () => {
    const next = new URLSearchParams(params);
    next.delete('zarizeni');
    next.delete('tab');
    setParams(next, { replace: true });
  };

  if (!nacteno) {
    return (
      <div className="flex flex-col gap-5" role="status" aria-label="Načítám medvídky">
        <h1 className="text-2xl font-semibold">Medvídci</h1>
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Medvídci</h1>
          <p className="num mt-1 text-text-muted">{pripojeno ? souhrnHlavicky(skupiny) : 'Ověřuji stav medvídků…'}</p>
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:w-auto">
          <Hledat hodnota={dotaz} zmenit={setDotaz} popis="Dítě, medvídek nebo místnost" />
          <Link to={{ pathname: '/rodice', search: odkaz.search }} aria-label="Zápůjčky domů"
            className="inline-flex min-h-9 items-center gap-2 rounded px-2 font-medium text-text-muted hover:bg-surface-2 hover:text-text coarse:min-h-11 max-[379px]:px-0">
            <House aria-hidden className="h-4 w-4" /><span>Zápůjčky<span className="max-[379px]:sr-only"> domů</span></span>
          </Link>
          <Button
            variant="primary"
            icon={<CalendarPlus className="h-4 w-4" aria-hidden />}
            disabled={!pripojeno || !moznosti.length}
            onClick={() => setNova(true)}
          >Nová návštěva</Button>
        </div>
      </header>

      {!pripojeno && <Banner tone="warn">Čekáme na spojení s Centrem. Údaje se od posledního připojení mohly změnit.</Banner>}
      {chyba && <Banner tone="danger" action={<Button onClick={obnovit}>Zkusit znovu</Button>}>Čekající návštěvy se nepodařilo ověřit. {chyba}</Banner>}
      {filtr.aktivni && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-text-muted">
            {pocet + fronta.length === 0 ? 'Hledání nemá žádné výsledky.' : `Medvídci ${pocet} · čekající návštěvy ${fronta.length}`}
          </p>
          <Button onClick={() => setDotaz('')}>Zrušit hledání</Button>
        </div>
      )}

      {vysledek.uDiteti.length > 0 && (
        <section aria-labelledby="m-u-deti" className="flex flex-col gap-3">
          <h2 id="m-u-deti" className="text-lg font-semibold">U dětí <span className="num ml-1 font-normal text-text-muted">{vysledek.uDiteti.length}</span></h2>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {vysledek.uDiteti.map((p) => (
              <MedvidekKarta
                key={p.navstevaId ?? p.device.id}
                pohled={p}
                upozorneni={upozorneniKarty(vsechna, p.device.id, zamceno)}
                onVyresit={setVyresit}
                onPrepis={() => otevritPanel(p, 'rozhovory')}
                onRict={() => setRictPro(p)}
                onSouhrn={() => setSouhrnPro(p)}
                onVratit={() => setVratitPro(p)}
              />
            ))}
          </div>
        </section>
      )}

      {(!filtr.aktivni || fronta.length > 0) && (
        <section aria-labelledby="m-ceka" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <h2 id="m-ceka" className="text-lg font-semibold">Čekající návštěvy {cekajici && <span className="num ml-1 font-normal text-text-muted">{fronta.length}</span>}</h2>
            <Link to={odkaz} className="inline-flex min-h-11 items-center gap-2 rounded font-medium text-accent-ink hover:underline">
              Všechny návštěvy <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
          {cekajici === null ? (!chyba && <Skeleton className="h-20 w-full" />) : fronta.length === 0 ? (
            <p className="border-y border-border py-4 text-text-muted">Žádná návštěva nečeká.{pripojeno && skupiny.volni.length > 0 ? ' Bez objednání můžete medvídka vydat přímo ze seznamu volných.' : ''}</p>
          ) : (
            <PrehledNavstev seznam={filtr.aktivni ? fronta : fronta.slice(0, 4)} volni={skupiny.volni} ted={now} vydat={(n) => vydat(null, n)} />
          )}
          {!filtr.aktivni && fronta.length > 4 && (
            <Link to={odkaz} className="inline-flex min-h-11 items-center gap-2 rounded font-medium text-accent-ink hover:underline">
              Zobrazit další čekající návštěvy ({fronta.length - 4}) <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          )}
        </section>
      )}

      {pohledy.length === 0 && !filtr.aktivni && (
        <EmptyState
          icon={<WifiOff className="h-5 w-5" />}
          title="Na tomto oddělení zatím nejsou žádní medvídci"
          text={role.spravce ? 'V nastavení zkontrolujte párování a přiřazení medvídků k oddělení.' : 'Párování medvídků má na starosti správce Centra.'}
          action={role.spravce && <Link to="/nastaveni#s-parovani" className="inline-flex min-h-11 items-center gap-2 rounded font-medium text-accent-ink hover:underline">
            <Link2 className="h-4 w-4" aria-hidden />Párování medvídků
          </Link>}
        />
      )}
      {vysledek.volni.length > 0 && (
        <section aria-labelledby="m-volni" className="space-y-3">
          <h2 id="m-volni" className="text-lg font-semibold">Volní medvídci <span className="num ml-1 font-normal text-text-muted">{vysledek.volni.length}</span></h2>
          <ul className="grid list-none gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {vysledek.volni.map((p) => <VolnyMedvidek key={p.device.id} pohled={p} spojeno={pripojeno} onVydat={() => vydat(p)} />)}
          </ul>
        </section>
      )}
      <OstatniRadek key={String(filtr.aktivni)} rozbalit={filtr.aktivni} spojeno={pripojeno} ostatni={vysledek.ostatni} now={now} onOtevrit={(p) => otevritPanel(p)} />
      {nova && <NovaNavstevaDialog oddeleni={moznosti} vychoziOddeleni={oddeleni || (moznosti.length === 1 ? moznosti[0] : '')}
        onClose={() => setNova(false)} onKontrola={(cilove) => {
          setNova(false);
          obnovit();
          prejit({ pathname: '/navstevy', search: '?oddeleni=' + encodeURIComponent(cilove) });
        }} onHotovo={(n) => {
          if (oddeleni && n.oddeleni !== oddeleni) nastavit(n.oddeleni);
          pridat(n);
          setDotaz('');
          setNova(false);
          toast.show({ tone: 'ok', text: 'Návštěva byla založena.' });
        }} />}

      <PanelZarizeni pohled={otevreny} now={now} onClose={zavritPanel} volni={skupiny.volni} />
      <VydatDialog open={vydatOtevreno} onClose={() => setVydatOtevreno(false)} zarizeni={vydatPro?.device ?? null} volni={skupiny.volni} navsteva={navsteva}
        onHotovo={(id) => { setDotaz(''); setCil('medvidek-' + id); }} />
      <VratitDialog pohled={vratitPro} onClose={() => setVratitPro(null)} />
      <RictOkno puvodni={rictPro} onClose={() => setRictPro(null)} />
      <SouhrnOkno puvodni={souhrnPro} onClose={() => setSouhrnPro(null)} />
      {aktualni && aktualni.stav !== 'vyreseno' && (
        <VyreseniDialog u={vyresit} aktualni={aktualni} onClose={() => setVyresit(null)} />
      )}
    </div>
  );
}
