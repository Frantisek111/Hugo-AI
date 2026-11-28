import { useEffect, useRef, useState } from 'react';
import { useBeforeUnload, useBlocker, useSearchParams, type Location } from 'react-router-dom';
import { Eraser, LogOut } from 'lucide-react';
import { FIELDS, ZALOZKY, type Zalozka } from '@shared/fields';
import { api, ApiChyba, relace } from '../api';
import { useAlerts } from '../alerts/AlertsProvider';
import { useDeviceDraft } from '../hooks/useDeviceDraft';
import { useLive } from '../hooks/useLive';
import { useRole } from '../hooks/useRole';
import { stavVeVete, type PohledZarizeni } from '../lib/zarizeni';
import { DiagnosticsPanel, ExportPanel, MemoryPanel } from '../screens/Detail/DevicePanels';
import { ConversationPanel } from '../screens/Detail/Rozhovory/ConversationPanel';
import { FirmwareDialog } from '../screens/Zarizeni/FirmwareDialog';
import { ODLOZENO, jdeDoMedvidka, zpetnyPatch } from '../screens/Zarizeni/model';
import { PoleZalozka } from '../screens/Zarizeni/panel/PoleZalozka';
import { StavZalozka } from '../screens/Zarizeni/panel/StavZalozka';
import { RadkoveAkce } from '../screens/Zarizeni/RadkoveAkce';
import { VratitDialog } from '../screens/Zarizeni/VratitDialog';
import { Banner, Button, ConfirmDialog, SidePanel, StatusDot, TabPanel, Tabs, useToast } from '../ui';
import { TechnikBrana } from './TechnikBrana';
import { VydatDialog } from './VydatDialog';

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
  { id: 'dite', label: 'Dítě' },
  { id: 'rozhovory', label: 'Rozhovory' },
  { id: 'pamet', label: 'Paměť' },
  { id: 'zarizeni', label: 'Údaje' },
];
const TECHNICKE = [
  { id: 'hlas', label: 'Hlas' },
  { id: 'zvuk', label: 'Zvuk' },
  { id: 'rozhovor', label: 'Chování rozhovoru' },
  { id: 'diagnostika', label: 'Diagnostika' },
  { id: 'export', label: 'Export' },
];
const PRO_TECHNIKY = { id: 'technik', label: 'Pro techniky' };

const jeFormular = (id: string): id is Zalozka => ZALOZKY.some((z) => z.id === id);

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
  return <Panel key={zobrazit.device.id} {...props} pohled={zobrazit} open={props.pohled != null} />;
}

function Panel({ pohled, open, now, onClose, volni }: PanelZarizeniProps & { pohled: PohledZarizeni; open: boolean }) {
  const { device } = pohled;
  const { snapshot } = useLive();
  const { technik, jmeno } = useRole();
  const { nalehave } = useAlerts();
  const toast = useToast();
  const draft = useDeviceDraft(device);
  const [params, setParams] = useSearchParams();
  const [vydat, setVydat] = useState(false);
  const [vratit, setVratit] = useState(false);
  const [firmware, setFirmware] = useState(false);
  const [odparovat, setOdparovat] = useState(false);
  const [busy, setBusy] = useState(false);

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
    if (!open) discard.current();
  }, [open]);

  const zalozky = technik ? [...ZAKLADNI, ...TECHNICKE] : [...ZAKLADNI, PRO_TECHNIKY];
  const zAdresy = params.get('tab') ?? 'stav';
  let aktivni = zalozky.some((z) => z.id === zAdresy) ? zAdresy : 'stav';
  // odkaz na technickou záložku: sestra uvidí odemčení, po přihlášení se otevře ta chtěná
  if (!technik && TECHNICKE.some((z) => z.id === zAdresy)) aktivni = PRO_TECHNIKY.id;
  if (technik && zAdresy === PRO_TECHNIKY.id) aktivni = TECHNICKE[0].id;
  const nazevZalozky = zalozky.find((z) => z.id === aktivni)?.label ?? '';

  function prepnout(tab: string) {
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    setParams(next, { replace: true });
  }

  async function ulozit() {
    if (!draft.count || draft.invalid || draft.saving) return;
    const zpet = zpetnyPatch(device, draft.value);
    const odlozene = pohled.stav !== 'online' && pohled.stav !== 'chyba' && jdeDoMedvidka(zpet);
    if (!(await draft.save())) return;
    toast.undo(odlozene ? ODLOZENO : 'Změny jsou uložené.', async () => {
      try {
        await api.ulozit(device.id, zpet);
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
      toast.show({ tone: 'ok', text: `${device.nazev} je odpárován. Aby se znovu připojil, musí ho technik spárovat.` });
      setOdparovat(false);
      onClose();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo odpárovat.' });
    } finally {
      setBusy(false);
    }
  }

  const chybnePole = FIELDS.find((f) => draft.errors[f.klic]);
  const zalozkaChyby = chybnePole && chybnePole.zalozka !== aktivni ? zalozky.find((z) => z.id === chybnePole.zalozka) : undefined;
  const cekaNaPrevzeti = nalehave[0];

  return (
    <>
      <SidePanel size="full" open={open} onClose={onClose} title={device.nazev} subtitle={[device.umisteni, device.oddeleni].filter(Boolean).join(', ') || undefined}>
        <div className="flex min-h-full flex-col gap-4">
          {cekaNaPrevzeti ? (
            // červený pruh stránky je pod otevřeným panelem nedostupný, proto se naléhavé ukáže i tady
            <Banner tone="danger" title="Naléhavé upozornění čeká na převzetí" action={<Button onClick={onClose}>Zavřít panel a převzít</Button>}>
              {[cekaNaPrevzeti.nazev_zarizeni, cekaNaPrevzeti.umisteni].filter(Boolean).join(', ')}
            </Banner>
          ) : null}

          <div className="flex flex-col gap-3">
            <p>
              <StatusDot tone={pohled.tone} text={stavVeVete(pohled, now)} />
            </p>
            <RadkoveAkce
              pohled={pohled}
              technik={technik}
              onVydat={() => setVydat(true)}
              onVratit={() => setVratit(true)}
              onFirmware={() => setFirmware(true)}
            />
          </div>

          <Tabs
            tabs={zalozky}
            value={aktivni}
            ariaLabel="Podrobnosti medvídka"
            onChange={prepnout}
            className="[&_[role=tablist]]:min-w-0 [&_[role=tablist]]:flex-wrap"
          />

          <TabPanel id={aktivni} value={aktivni} className="min-w-0 flex-1 !pt-0">
            {aktivni === 'stav' ? <StavZalozka pohled={pohled} now={now} /> : null}
            {jeFormular(aktivni) && snapshot ? (
              <PoleZalozka key={aktivni} zalozka={aktivni} nazev={nazevZalozky} draft={draft} settings={snapshot.nastaveni} technik={technik} onUlozit={() => void ulozit()} />
            ) : null}
            {aktivni === 'rozhovory' ? <ConversationPanel id={device.id} /> : null}
            {aktivni === 'pamet' ? <MemoryPanel device={device} /> : null}
            {aktivni === PRO_TECHNIKY.id ? <TechnikBrana titulek="Pro techniky">{null}</TechnikBrana> : null}
            {aktivni === 'diagnostika' ? (
              <div className="flex flex-col gap-4">
                <DiagnosticsPanel id={device.id} mac={device.mac} />
                {device.mac ? (
                  <div className="border-t border-border pt-4">
                    <Button icon={<Eraser className="h-4 w-4" />} onClick={() => setOdparovat(true)}>Odpárovat</Button>
                  </div>
                ) : null}
              </div>
            ) : null}
            {aktivni === 'export' && snapshot ? <ExportPanel device={device} settings={snapshot.nastaveni} dirty={draft.count > 0} /> : null}
          </TabPanel>

          {technik ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-text-muted">
              <p>Režim technika{jmeno ? `: ${jmeno}` : ''}</p>
              <Button variant="ghost" icon={<LogOut className="h-4 w-4" />} onClick={() => relace.set(null)}>Odhlásit technika</Button>
            </div>
          ) : null}

          {draft.count > 0 ? (
            <div className="sticky -bottom-4 z-10 -mx-5 -mb-4 flex flex-col gap-2 border-t border-border bg-surface-1 px-5 py-3">
              {draft.changedUnderneath ? <p role="status">Některá z upravovaných hodnot se mezitím změnila. Vaše úpravy zůstaly.</p> : null}
              {draft.saveError ? <p role="alert" className="font-medium text-danger-ink">{draft.saveError}</p> : null}
              {chybnePole ? (
                <p role="alert" className="font-medium text-danger-ink">
                  Zkontrolujte pole „{chybnePole.stitek}“.
                  {zalozkaChyby ? (
                    <Button variant="ghost" className="ml-1 underline underline-offset-4" onClick={() => prepnout(zalozkaChyby.id)}>
                      Přejít na pole
                    </Button>
                  ) : null}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="font-medium">Neuložené změny: <span className="num">{draft.count}</span></p>
                <div className="flex gap-2">
                  <Button disabled={draft.saving} onClick={draft.discard}>Zahodit</Button>
                  <Button variant="primary" disabled={draft.invalid} loading={draft.saving} onClick={() => void ulozit()}>Uložit</Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </SidePanel>

      {/* Okna jsou vedle panelu, ne v něm: Escape v nich nesmí zavřít i panel. */}
      <VydatDialog open={vydat} onClose={() => setVydat(false)} zarizeni={device} volni={volni} />
      <VratitDialog pohled={vratit ? pohled : null} onClose={() => setVratit(false)} />
      <FirmwareDialog pohled={firmware ? pohled : null} onClose={() => setFirmware(false)} />
      <ConfirmDialog
        open={odparovat}
        title="Odpárovat medvídka?"
        text="Medvídek zapomene token a přestane se aplikaci hlásit. Znovu se připojí, až ho technik spáruje."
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
