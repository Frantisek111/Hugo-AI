import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useBeforeUnload, useBlocker, useSearchParams, type Location } from 'react-router-dom';
import { Unlink } from 'lucide-react';
import { FIELDS, ZALOZKY, type Zalozka } from '@shared/fields';
import { api, ApiChyba } from '../api';
import { useAlerts } from '../alerts/AlertsProvider';
import { jenVSeznamu, mimoNavstevu } from '../alerts/privolani';
import { useDeviceDraft } from '../hooks/useDeviceDraft';
import { useLive } from '../hooks/useLive';
import { useRole } from '../hooks/useRole';
import { detiText, klicPredani, stavVeVete, vysetreniText, type PohledZarizeni } from '../lib/zarizeni';
import { DiagnosticsPanel, ExportPanel, MemoryPanel } from '../screens/Detail/DevicePanels';
import { ConversationPanel } from '../screens/Detail/Rozhovory/ConversationPanel';
import { FirmwareDialog } from '../screens/Zarizeni/FirmwareDialog';
import { ODLOZENO, jdeDoMedvidka } from '../screens/Zarizeni/model';
import { PoleZalozka } from '../screens/Zarizeni/panel/PoleZalozka';
import { HlasZalozka, useUpravaHlasu } from '../screens/Zarizeni/panel/HlasZalozka';
import { NastaveniMedvidka } from '../screens/Zarizeni/panel/NastaveniMedvidka';
import { StavZalozka } from '../screens/Zarizeni/panel/StavZalozka';
import { RadkoveAkce } from '../screens/Zarizeni/RadkoveAkce';
import { VratitDialog } from '../screens/Zarizeni/VratitDialog';
import { useUcet } from '../ucty/ucet';
import { Button, ConfirmDialog, SidePanel, StatusDot, TabPanel, Tabs, ToastProvider, useToast } from '../ui';
import { ToastPanel } from '../ui/Toast';
import { VysetreniPanel } from '../vysetreni/VysetreniPanel';
import { PripravaDitete, TichaInformace } from '../vysetreni/PripravaDitete';
import { cilParovani, duvodOdparovani, ziveParovani, type CilParovani } from '../lib/parovani';
import { bezSpojeni, OdparovaniDialog } from './OdparovaniDialog';
import { SpravceBrana } from './SpravceBrana';
import { VydatDialog } from './VydatDialog';
import { ChybaMedvidka } from './ChybaMedvidka';

export interface PanelZarizeniProps {
  pohled: PohledZarizeni | null;
  now: number;
  onClose: () => void;
  /** volní medvídci pro případné přepnutí ve Vydat dialogu (u předvybraného se nepoužije) */
  volni: PohledZarizeni[];
}

/** Záložky sestry. Technické záložky vidí jen technik, sestra místo nich dostane jedno odemčení. */
const ZAKLADNI = [
  { id: 'stav', label: 'Přehled' },
  { id: 'vysetreni', label: 'Vyšetření' },
  { id: 'dite', label: 'Dítě' },
  { id: 'rozhovory', label: 'Rozhovory' },
  { id: 'pamet', label: 'Paměť' },
  { id: 'zarizeni', label: 'Údaje' },
];
/** Hlas vidí i sestra (zkusit na medvídkovi); ostatní technické záložky jen správce. */
const HLAS = { id: 'hlas', label: 'Hlas' };
const TECHNICKE = [
  { id: 'nastaveni', label: 'Nastavení medvídka' },
  HLAS,
  { id: 'zvuk', label: 'Zvuk' },
  { id: 'rozhovor', label: 'Chování rozhovoru' },
  { id: 'diagnostika', label: 'Diagnostika' },
  { id: 'export', label: 'Export' },
];
const PRO_TECHNIKY = { id: 'technik', label: 'Pro správce' };
const ZALOZKY_SPRAVCE = [...ZAKLADNI, ...TECHNICKE];
const ZALOZKY_SESTRY = [...ZAKLADNI, HLAS, PRO_TECHNIKY];
const TECHNICKE_PRO_SPRAVCE = TECHNICKE.filter((z) => z.id !== HLAS.id);

const jeFormular = (id: string): id is Zalozka => ZALOZKY.some((z) => z.id === id);
const desktopQuery = '(min-width: 1024px)';

function useSectionOrientation() {
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopQuery).matches);
  useEffect(() => {
    const query = window.matchMedia(desktopQuery);
    const update = () => setDesktop(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);
  return desktop ? 'vertical' : 'horizontal';
}

/** Co v adrese znamená „jiný panel“. Přepnutí záložky ani kotva v přepisu rozpracované úpravy neohrozí. */
function klicPanelu(l: Location): string {
  return `${l.pathname}|${new URLSearchParams(l.search).get('zarizeni') ?? ''}`;
}

/**
 * Boční panel medvídka: rychlé akce, záložky s nastavením, paměť a živé rozhovory, aniž sestra opustí seznam.
 * Otevřenou záložku drží adresa (&tab=…).
 */
export function PanelZarizeni({ pohled, ...props }: PanelZarizeniProps) {
  const { uzivatel, zamceno, revizePohledu } = useUcet();
  if (!pohled || zamceno || !uzivatel || uzivatel.musi_zmenit_heslo) return null;
  const klic = JSON.stringify([pohled.device.id, revizePohledu, uzivatel.id, uzivatel.role]);
  return <Panel key={klic} pohled={pohled} {...props} />;
}

/** Změna MAC zahodí obsah panelu. Správce ale musí v původním okně vidět, proč už nejde odpárovat. */
function Panel({ pohled, onClose, now, volni }: PanelZarizeniProps & { pohled: PohledZarizeni }) {
  const { device, navstevaId } = pohled;
  const [odparovat, setOdparovat] = useState<CilParovani | null>(null);
  const spoustec = useRef<HTMLButtonElement>(null);
  const vratitFokus = useRef(false);
  useLayoutEffect(() => {
    if (odparovat || !vratitFokus.current) return;
    vratitFokus.current = false;
    // Původní tlačítko v zásobníku oken už po změně MAC nemusí existovat.
    const cil = spoustec.current;
    if (document.activeElement === document.body && cil?.isConnected && !cil.matches(':disabled')
      && !cil.closest('[inert]') && !document.querySelector('[role="alertdialog"]')) cil.focus();
  }, [odparovat]);

  return (
    <ToastProvider vPanelu pristup={JSON.stringify([device.id, device.mac, navstevaId])}>
      <SidePanel size="full" workspace open onClose={onClose} title={device.nazev} subtitle={[device.umisteni, device.oddeleni].filter(Boolean).join(', ') || undefined}>
        <ObsahPanelu key={klicPredani(pohled)} pohled={pohled} now={now} volni={volni}
          spoustec={spoustec} onOdparovat={setOdparovat} />
      </SidePanel>
      {odparovat && <OdparovaniDialog cil={odparovat} poOdparovani={onClose} zavrit={() => {
        vratitFokus.current = true;
        setOdparovat(null);
      }} />}
    </ToastProvider>
  );
}

function ObsahPanelu({ pohled, now, volni, spoustec, onOdparovat }: Pick<PanelZarizeniProps, 'now' | 'volni'> & {
  pohled: PohledZarizeni;
  spoustec: RefObject<HTMLButtonElement>;
  onOdparovat: (cil: CilParovani) => void;
}) {
  const { device, navstevaId = null } = pohled;
  const cekaNaPredani = pohled.cekaNaPredani || pohled.spojeni?.nepotvrzeno === 'vratit' || pohled.spojeni?.nepotvrzeno === 'vydat';
  const { snapshot, spojeni } = useLive();
  const pripojeno = spojeni === 'pripojeno' && !!snapshot && !snapshot.zamceno;
  const vNabidce = volni.some((p) => p.device.id === device.id && p.device.oddeleni === device.oddeleni);
  const { vsechna } = useAlerts();
  const { technik } = useRole();
  const toast = useToast();
  const draft = useDeviceDraft(device, navstevaId);
  const blokace = !pripojeno ? 'Počkejte na spojení s Centrem.'
    : pohled.spojeni?.nepotvrzeno ? 'Počkejte na potvrzení předchozího příkazu.' : '';
  const upravaHlasu = useUpravaHlasu(pohled, true, !!blokace);
  const [params, setParams] = useSearchParams();
  const [vydat, setVydat] = useState(false);
  const [vratit, setVratit] = useState(false);
  const [firmware, setFirmware] = useState(false);
  const cil = cilParovani(pohled);
  const duvod = ziveParovani(snapshot, pripojeno, technik)
    ? duvodOdparovani(cil, snapshot?.cekajiciNaParovani ?? []) : bezSpojeni;
  const [focusInvalid, setFocusInvalid] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const odeslanePole = useRef<HTMLInputElement | null>(null);
  const prejitNaWifi = useRef(false);
  const orientation = useSectionOrientation();
  const tichaInfo = vsechna.some((u) => !mimoNavstevu(u) && u.zarizeni === device.id && u.stav === 'nove' && u.uroven === 'info' && jenVSeznamu(u));

  const dirty = draft.count > 0 || upravaHlasu.zmeneno || draft.saving || upravaHlasu.ukladam;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && klicPanelu(currentLocation) !== klicPanelu(nextLocation));
  useBeforeUnload((event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });

  const zalozky = technik ? ZALOZKY_SPRAVCE : ZALOZKY_SESTRY;
  // u medvídka, který je u dítěte, se otevře rovnou průvodce vyšetřením
  const zAdresy = params.get('tab') ?? (pohled.vydan ? 'vysetreni' : 'stav');
  let aktivni = zalozky.some((z) => z.id === zAdresy) ? zAdresy : 'stav';
  // odkaz na technickou záložku: sestra uvidí odemčení, po přihlášení se otevře ta chtěná
  if (!technik && TECHNICKE_PRO_SPRAVCE.some((z) => z.id === zAdresy)) aktivni = PRO_TECHNIKY.id;
  if (technik && zAdresy === PRO_TECHNIKY.id) aktivni = TECHNICKE[0].id;
  const nazevZalozky = zalozky.find((z) => z.id === aktivni)?.label ?? '';
  const chybnePole = FIELDS.find((f) => draft.errors[f.klic]);
  const konflikt = draft.conflicts[0];
  const nelzeUlozit = !!blokace || !!konflikt;
  const skrytyHlas = (upravaHlasu.zmeneno || upravaHlasu.chyba || upravaHlasu.ukladam)
    && aktivni !== 'hlas' && aktivni !== 'nastaveni';

  // Delší zpráva či menší okno může zakrýt právě upravované pole. Posuneme jen jeho vlastní plochu.
  useLayoutEffect(() => {
    const prostor = content.current;
    if (!prostor) return;
    let vyska = prostor.clientHeight;
    const velikost = new ResizeObserver(() => {
      const predchozi = vyska;
      vyska = prostor.clientHeight;
      const pole = document.activeElement;
      if (vyska >= predchozi || !(pole instanceof HTMLElement) || !prostor.contains(pole)
        || prostor.closest('[inert]') || document.querySelector('[role="alertdialog"]')) return;
      const okno = prostor.getBoundingClientRect();
      const prvek = pole.getBoundingClientRect();
      // I zcela zakryté pole vrátit do záběru, pokud bylo před zmenšením vidět. Nevracet ruční odrolování.
      if (prvek.top < okno.top + predchozi && prvek.bottom > okno.bottom - 4 && prvek.height + 8 <= vyska) {
        prostor.scrollTop += prvek.bottom - okno.bottom + 4;
      }
    });
    velikost.observe(prostor);
    return () => velikost.disconnect();
  }, [aktivni]);

  useLayoutEffect(() => {
    if (!focusInvalid || draft.saving || blocker.state === 'blocked') return;
    if (content.current?.closest('[inert]') || document.querySelector('[role="alertdialog"]')) {
      setFocusInvalid(false);
      return;
    }
    if (chybnePole && chybnePole.zalozka !== aktivni && zalozky.some((z) => z.id === chybnePole.zalozka)) {
      const next = new URLSearchParams(params);
      next.set('tab', chybnePole.zalozka);
      setParams(next, { replace: true });
      return;
    }
    if (chybnePole) {
      const field = content.current?.querySelector(`[data-config-field="${chybnePole.klic}"]`);
      const advanced = field?.closest('details');
      if (advanced) advanced.open = true;
      const label = field?.querySelector('label');
      const control = field?.querySelector<HTMLElement>('input[aria-invalid="true"], textarea[aria-invalid="true"], select[aria-invalid="true"]') ?? label?.control;
      control?.focus({ preventScroll: true });
      control?.scrollIntoView({ block: 'nearest' });
    }
    setFocusInvalid(false);
  }, [focusInvalid, draft.saving, blocker.state, chybnePole, aktivni, zalozky, params, setParams]);

  useLayoutEffect(() => {
    if (!prejitNaWifi.current) return;
    prejitNaWifi.current = false;
    if (aktivni !== 'zarizeni') return;
    const wifi = content.current?.querySelector<HTMLSelectElement>('[data-config-field="wifi_profil"] select');
    wifi?.focus({ preventScroll: true });
    wifi?.scrollIntoView({ block: 'center' });
  }, [aktivni]);

  function prepnout(tab: string) {
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    setParams(next, { replace: true });
  }

  async function ulozit(zFormulare = false) {
    if (!draft.count || draft.saving || nelzeUlozit) return;
    if (draft.invalid) {
      setFocusInvalid(true);
      return;
    }
    // Enter odešle formulář přímo z pole. Uložením se dočasně zakáže celý fieldset.
    const pole = document.activeElement;
    odeslanePole.current = zFormulare && pole instanceof HTMLInputElement && pole.type === 'text'
      && pole.form && content.current?.contains(pole.form) ? pole : null;
    const zpet = await draft.save();
    odeslanePole.current = null;
    if (!zpet) {
      // Během čekání mohl uživatel přejít jinam.
      if (document.activeElement === document.body || document.activeElement?.closest('[data-upravy-panelu]')) {
        setFocusInvalid(true);
      }
      return;
    }
    const odlozene = pohled.stav !== 'online' && pohled.stav !== 'chyba' && jdeDoMedvidka(zpet);
    toast.undo(odlozene ? ODLOZENO : 'Změny jsou uložené.', async () => {
      toast.show({ text: 'Vracím změny…', durationMs: 0 });
      try {
        await api.ulozit(device.id, zpet);
        toast.show({ tone: 'ok', text: 'Změny jsou vrácené zpět.' });
      } catch (e) {
        toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Změny se nepodařilo vrátit.', durationMs: 0 });
      }
    });
  }

  return (
    <>
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border px-4 py-3 sm:px-5">
            <p className="flex min-w-0 flex-wrap items-center gap-2">
              <StatusDot tone={pohled.tone} text={stavVeVete(pohled, now)} />
              {tichaInfo && <TichaInformace />}
              <ChybaMedvidka id={device.id} />
            </p>
            {!pohled.cekaNaPredani && (pohled.vydan || !cekaNaPredani) && <RadkoveAkce
              pohled={pohled}
              pripojeno={pripojeno}
              technik={technik}
              onVydat={vNabidce ? () => setVydat(true) : undefined}
              onVratit={() => setVratit(true)}
              onFirmware={() => setFirmware(true)}
              onVysetreni={() => prepnout('vysetreni')}
            />}
          </div>

          <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)]">
            <Tabs
              tabs={zalozky}
              value={aktivni}
              ariaLabel="Podrobnosti medvídka"
              onChange={prepnout}
              orientation={orientation}
              className="!mx-0 shrink-0 border-b border-border bg-surface-2 py-1 lg:min-h-0 lg:border-b-0 lg:border-e lg:py-2 [&_[role=tablist]]:border-0 [&_[role=tab]]:min-h-11"
            />

            <div key={aktivni} ref={content} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 sm:p-5 lg:px-8 lg:py-6">
              <TabPanel id={aktivni} value={aktivni} className="min-w-0 !pt-0">
                <h3 className="mb-4 text-lg font-semibold">{nazevZalozky}</h3>
                {aktivni === 'stav' && snapshot?.navstevy?.[device.id] && <div className="mb-4"><PripravaDitete navsteva={snapshot.navstevy[device.id]} /></div>}
                {aktivni === 'stav' ? <StavZalozka pohled={pohled} now={now} /> : null}
                {aktivni === 'dite' ? (
                  <div className="mb-5 space-y-3">
                    {pohled.vydan ? (
                      <>
                        <p className="break-words text-lg font-medium">{detiText(device)}</p>
                        <p>{vysetreniText(device)}</p>
                        <p className="max-w-prose text-text-muted">Údaje patří k tomuto vydání. Před předáním jinému dítěti medvídka vraťte a počkejte na potvrzení smazání.</p>
                        <Button onClick={() => prepnout('vysetreni')}>Otevřít vyšetření</Button>
                      </>
                    ) : (
                      <p className="max-w-prose text-text-muted">Jméno a věk zadáte při vydání medvídka. Tady můžete předem zvolit vyšetření.</p>
                    )}
                  </div>
                ) : null}
                {jeFormular(aktivni) && aktivni !== 'hlas' && !(aktivni === 'dite' && pohled.vydan) && snapshot ? (
                  <PoleZalozka key={aktivni} zalozka={aktivni} nazev={nazevZalozky} draft={draft} settings={snapshot.nastaveni} technik={technik} onUlozit={() => void ulozit(true)} skryt={['CHILD_NAME', 'CHILD_AGE']} />
                ) : null}
                {aktivni === 'hlas' && snapshot ? <HlasZalozka pohled={pohled} settings={snapshot.nastaveni} upravaHlasu={upravaHlasu} /> : null}
                {aktivni === 'nastaveni' && snapshot ? (
                  <NastaveniMedvidka
                    pohled={pohled}
                    now={now}
                    settings={snapshot.nastaveni}
                    draft={draft}
                    upravaHlasu={upravaHlasu}
                    technik={technik}
                    onUlozit={() => void ulozit(true)}
                    duvodOdparovani={duvod}
                    spoustecOdparovani={spoustec}
                    onOdparovat={() => onOdparovat(cil)}
                  />
                ) : null}
                {aktivni === 'vysetreni' && (cekaNaPredani ? (
                  <p className="max-w-prose text-warn-ink">
                    {pohled.spojeni?.nepotvrzeno === 'vratit'
                      ? 'Před dalším použitím ověřte, že medvídek potvrdil smazání údajů.'
                      : 'Medvídka zatím nepředávejte dítěti. Před dalším použitím ověřte jeho stav.'}
                  </p>
                ) : <VysetreniPanel id={device.id} />)}
                {aktivni === 'rozhovory' ? <ConversationPanel id={device.id} /> : null}
                {aktivni === 'pamet' ? <MemoryPanel device={device} navsteva={navstevaId} /> : null}
                {aktivni === PRO_TECHNIKY.id ? <SpravceBrana titulek="Pro správce">{null}</SpravceBrana> : null}
                {aktivni === 'diagnostika' ? (
                  <div className="flex flex-col gap-4">
                    <DiagnosticsPanel key={device.mac} id={device.id} mac={device.mac} />
                    {cil.sparovany ? (
                      <div className="border-t border-border pt-4">
                        <Button ref={spoustec} icon={<Unlink className="h-4 w-4" />} disabled={!!duvod} onClick={() => onOdparovat(cil)}>Odpárovat</Button>
                        {duvod ? <p className="mt-2 text-sm text-text-muted">{duvod}</p> : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {aktivni === 'export' && snapshot ? (
                  <ExportPanel device={device} settings={snapshot.nastaveni} dirty={dirty} onVybratWifi={() => {
                    prejitNaWifi.current = true;
                    prepnout('zarizeni');
                  }} />
                ) : null}
              </TabPanel>
            </div>
          </div>

          <ToastPanel blokace={blokace || (draft.saving ? 'Počkejte na uložení změn.' : '')}
            odeslanePole={draft.saving ? odeslanePole : undefined} />
          {draft.count > 0 || draft.saving || draft.saveError || skrytyHlas ? (
            <div data-upravy-panelu className="max-h-[42dvh] shrink-0 space-y-2 overflow-y-auto border-t border-border bg-surface-1 px-4 py-3 sm:px-5">
              {skrytyHlas ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="status">{upravaHlasu.ukladam ? 'Ukládám hlas…' : upravaHlasu.chyba || 'Změny hlasu nejsou uložené.'}</p>
                  <Button onClick={() => prepnout('hlas')}>Přejít k hlasu</Button>
                </div>
              ) : null}
              {konflikt && !draft.saving ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <p role="alert" tabIndex={-1} className="max-w-prose font-medium text-warn-ink">
                    {draft.conflicts.length === 1
                      ? `Pole „${konflikt.stitek}“ se mezitím změnilo.`
                      : `Některá pole se mezitím změnila (${draft.conflicts.map((f) => f.stitek).join(', ')}).`}
                    {draft.count > draft.conflicts.length ? ' Ostatní úpravy vám zůstanou.' : ''}
                  </p>
                  <Button onClick={draft.loadConflicts}>Načíst aktuální hodnoty</Button>
                </div>
              ) : null}
              {blokace && <p role="status" tabIndex={-1}>{blokace}</p>}
              {draft.saveError ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert" tabIndex={-1} className="font-medium text-danger-ink">{draft.saveError}</p>
                  {!draft.count && <Button onClick={draft.discard}>Zavřít upozornění</Button>}
                </div>
              ) : null}
              {chybnePole ? (
                <p role="alert" className="font-medium text-danger-ink">
                  Zkontrolujte pole „{chybnePole.stitek}“.
                </p>
              ) : null}
              {draft.count > 0 || draft.saving ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p key={draft.saving ? 'ukladani' : 'upravy'} role="status" tabIndex={-1} className="font-medium">{draft.saving ? 'Ukládám změny…' : <>Neuložené změny: <span className="num">{draft.count}</span></>}</p>
                  <div className="flex gap-2">
                    <Button disabled={draft.saving} onClick={draft.discard}>Zahodit</Button>
                    <Button variant="primary" disabled={nelzeUlozit} loading={draft.saving} onClick={() => void ulozit()}>Uložit</Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      <VydatDialog open={vydat} onClose={() => setVydat(false)} zarizeni={device} volni={pripojeno ? volni : []} />
      <VratitDialog pohled={vratit ? pohled : null} onClose={() => setVratit(false)} />
      <FirmwareDialog pohled={firmware ? pohled : null} onClose={() => setFirmware(false)} />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Zahodit neuložené změny?"
        text="Úpravy v panelu nejsou uložené. Když panel zavřete, ztratí se."
        confirmLabel="Zahodit změny"
        cancelLabel="Zpět k úpravám"
        busy={draft.saving || upravaHlasu.ukladam}
        onCancel={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
      />
    </>
  );
}
