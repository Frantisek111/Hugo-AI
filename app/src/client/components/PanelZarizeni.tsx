import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useBeforeUnload, useBlocker, useSearchParams, type Location } from 'react-router-dom';
import { Eraser } from 'lucide-react';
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
import { ODLOZENO, jdeDoMedvidka, zpetnyPatch } from '../screens/Zarizeni/model';
import { PoleZalozka } from '../screens/Zarizeni/panel/PoleZalozka';
import { HlasZalozka } from '../screens/Zarizeni/panel/HlasZalozka';
import { NastaveniMedvidka } from '../screens/Zarizeni/panel/NastaveniMedvidka';
import { StavZalozka } from '../screens/Zarizeni/panel/StavZalozka';
import { RadkoveAkce } from '../screens/Zarizeni/RadkoveAkce';
import { VratitDialog } from '../screens/Zarizeni/VratitDialog';
import { Button, ConfirmDialog, SidePanel, StatusDot, TabPanel, Tabs, useToast } from '../ui';
import { VysetreniPanel } from '../vysetreni/VysetreniPanel';
import { PripravaDitete, TichaInformace } from '../vysetreni/PripravaDitete';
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
export function PanelZarizeni(props: PanelZarizeniProps) {
  // po zavření zůstane poslední medvídek připojený, aby se nativní dialog korektně zavřel a vrátil fokus na řádek
  const posledni = useRef<PohledZarizeni | null>(null);
  if (props.pohled) posledni.current = props.pohled;
  const zobrazit = props.pohled ?? posledni.current;
  if (!zobrazit) return null;
  return <Panel key={klicPredani(zobrazit)} {...props} pohled={zobrazit} open={props.pohled != null} />;
}

function Panel({ pohled, open, now, onClose, volni }: PanelZarizeniProps & { pohled: PohledZarizeni; open: boolean }) {
  const { device, navstevaId = null } = pohled;
  const { snapshot, spojeni } = useLive();
  const pripojeno = spojeni === 'pripojeno' && !!snapshot && !snapshot.zamceno;
  const vNabidce = volni.some((p) => p.device.id === device.id && p.device.oddeleni === device.oddeleni);
  const { vsechna } = useAlerts();
  const { technik } = useRole();
  const toast = useToast();
  const draft = useDeviceDraft(device, navstevaId);
  const [params, setParams] = useSearchParams();
  const [vydat, setVydat] = useState(false);
  const [vratit, setVratit] = useState(false);
  const [firmware, setFirmware] = useState(false);
  const [odparovat, setOdparovat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focusInvalid, setFocusInvalid] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const orientation = useSectionOrientation();
  const tichaInfo = vsechna.some((u) => !mimoNavstevu(u) && u.zarizeni === device.id && u.stav === 'nove' && u.uroven === 'info' && jenVSeznamu(u));

  const dirty = open && draft.count > 0;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && klicPanelu(currentLocation) !== klicPanelu(nextLocation));
  useBeforeUnload((event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });

  const discard = useRef(draft.discard);
  discard.current = draft.discard;
  useEffect(() => {
    if (!open) {
      discard.current();
      setFocusInvalid(false);
      setVydat(false);
      setVratit(false);
      setFirmware(false);
      setOdparovat(false);
    }
  }, [open]);

  const zalozky = technik ? ZALOZKY_SPRAVCE : ZALOZKY_SESTRY;
  // u medvídka, který je u dítěte, se otevře rovnou průvodce vyšetřením
  const zAdresy = params.get('tab') ?? (pohled.vydan ? 'vysetreni' : 'stav');
  let aktivni = zalozky.some((z) => z.id === zAdresy) ? zAdresy : 'stav';
  // odkaz na technickou záložku: sestra uvidí odemčení, po přihlášení se otevře ta chtěná
  if (!technik && TECHNICKE_PRO_SPRAVCE.some((z) => z.id === zAdresy)) aktivni = PRO_TECHNIKY.id;
  if (technik && zAdresy === PRO_TECHNIKY.id) aktivni = TECHNICKE[0].id;
  const nazevZalozky = zalozky.find((z) => z.id === aktivni)?.label ?? '';
  const chybnePole = FIELDS.find((f) => draft.errors[f.klic]);

  useLayoutEffect(() => {
    if (!open || !focusInvalid || draft.saving || blocker.state === 'blocked') return;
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
  }, [open, focusInvalid, draft.saving, blocker.state, chybnePole, aktivni, zalozky, params, setParams]);

  function prepnout(tab: string) {
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    setParams(next, { replace: true });
  }

  async function ulozit() {
    if (!draft.count || draft.saving) return;
    if (draft.invalid) {
      setFocusInvalid(true);
      return;
    }
    const zpet = zpetnyPatch(device, draft.value);
    const odlozene = pohled.stav !== 'online' && pohled.stav !== 'chyba' && jdeDoMedvidka(zpet);
    if (!(await draft.save())) {
      setFocusInvalid(true);
      return;
    }
    toast.undo(odlozene ? ODLOZENO : 'Změny jsou uložené.', async () => {
      try {
        await api.ulozit(device.id, zpet, navstevaId);
        toast.show({ tone: 'ok', text: 'Změny jsou vrácené zpět.' });
      } catch (e) {
        toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Změny se nepodařilo vrátit.', durationMs: 0 });
      }
    });
  }

  async function potvrditOdparovani() {
    setBusy(true);
    try {
      await api.odparovat(device.id);
      toast.show({ tone: 'ok', text: `${device.nazev} je odpárován. Aby se znovu připojil, musí ho správce spárovat.` });
      setOdparovat(false);
      onClose();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo odpárovat.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SidePanel size="full" workspace open={open} onClose={onClose} title={device.nazev} subtitle={[device.umisteni, device.oddeleni].filter(Boolean).join(', ') || undefined}>
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border px-4 py-3 sm:px-5">
            <p className="flex min-w-0 flex-wrap items-center gap-2">
              <StatusDot tone={pohled.tone} text={stavVeVete(pohled, now)} />
              {tichaInfo && <TichaInformace />}
              <ChybaMedvidka id={device.id} />
            </p>
            <RadkoveAkce
              pohled={pohled}
              pripojeno={pripojeno}
              technik={technik}
              onVydat={vNabidce ? () => setVydat(true) : undefined}
              onVratit={() => setVratit(true)}
              onFirmware={() => setFirmware(true)}
              onVysetreni={() => prepnout('vysetreni')}
            />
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
                  <PoleZalozka key={aktivni} zalozka={aktivni} nazev={nazevZalozky} draft={draft} settings={snapshot.nastaveni} technik={technik} onUlozit={() => void ulozit()} skryt={['CHILD_NAME', 'CHILD_AGE']} />
                ) : null}
                {aktivni === 'hlas' && snapshot ? <HlasZalozka pohled={pohled} settings={snapshot.nastaveni} /> : null}
                {aktivni === 'nastaveni' && snapshot ? (
                  <NastaveniMedvidka
                    pohled={pohled}
                    now={now}
                    settings={snapshot.nastaveni}
                    draft={draft}
                    technik={technik}
                    onUlozit={() => void ulozit()}
                    onOdparovat={() => setOdparovat(true)}
                  />
                ) : null}
                {aktivni === 'vysetreni' ? <VysetreniPanel id={device.id} /> : null}
                {aktivni === 'rozhovory' ? <ConversationPanel id={device.id} /> : null}
                {aktivni === 'pamet' ? <MemoryPanel device={device} navsteva={navstevaId} /> : null}
                {aktivni === PRO_TECHNIKY.id ? <SpravceBrana titulek="Pro správce">{null}</SpravceBrana> : null}
                {aktivni === 'diagnostika' ? (
                  <div className="flex flex-col gap-4">
                    <DiagnosticsPanel id={device.id} mac={device.mac} />
                    {device.mac ? (
                      <div className="border-t border-border pt-4">
                        <Button icon={<Eraser className="h-4 w-4" />} disabled={pohled.vydan || !!pohled.spojeni?.nepotvrzeno || !pripojeno} onClick={() => setOdparovat(true)}>Odpárovat</Button>
                        {pohled.vydan ? <p className="mt-2 text-sm text-text-muted">Před odpárováním medvídka nejdřív vraťte.</p> : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {aktivni === 'export' && snapshot ? <ExportPanel device={device} settings={snapshot.nastaveni} dirty={draft.count > 0} /> : null}
              </TabPanel>
            </div>
          </div>

          {draft.count > 0 ? (
            <div className="shrink-0 space-y-2 border-t border-border bg-surface-1 px-4 py-3 sm:px-5">
              {draft.changedUnderneath ? <p role="status">Některá z upravovaných hodnot se mezitím změnila. Vaše úpravy zůstaly.</p> : null}
              {draft.saveError ? <p role="alert" className="font-medium text-danger-ink">{draft.saveError}</p> : null}
              {chybnePole ? (
                <p role="alert" className="font-medium text-danger-ink">
                  Zkontrolujte pole „{chybnePole.stitek}“.
                </p>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="font-medium">Neuložené změny: <span className="num">{draft.count}</span></p>
                <div className="flex gap-2">
                  <Button disabled={draft.saving} onClick={draft.discard}>Zahodit</Button>
                  <Button variant="primary" loading={draft.saving} onClick={() => void ulozit()}>Uložit</Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </SidePanel>

      {/* Okna jsou vedle panelu, ne v něm: Escape v nich nesmí zavřít i panel. */}
      <VydatDialog open={open && vydat} onClose={() => setVydat(false)} zarizeni={device} volni={pripojeno ? volni : []} />
      <VratitDialog pohled={open && vratit ? pohled : null} onClose={() => setVratit(false)} />
      <FirmwareDialog pohled={open && firmware ? pohled : null} onClose={() => setFirmware(false)} />
      <ConfirmDialog
        open={open && odparovat}
        title="Odpárovat medvídka?"
        text="Medvídek zapomene token a přestane se aplikaci hlásit. Znovu se připojí, až ho správce spáruje."
        confirmLabel="Odpárovat"
        danger
        busy={busy}
        onCancel={() => setOdparovat(false)}
        onConfirm={() => void potvrditOdparovani()}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Zahodit neuložené změny?"
        text="Úpravy v panelu nejsou uložené. Když panel zavřete, ztratí se."
        confirmLabel="Zahodit změny"
        cancelLabel="Zpět k úpravám"
        onCancel={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
      />
    </>
  );
}
