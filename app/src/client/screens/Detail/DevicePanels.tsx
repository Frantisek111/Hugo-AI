import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cz } from '@shared/fields';
import { PLATNOST_EXPORTU_MS } from '@shared/api';
import { hlaseniAktualizace } from '@shared/diagnostika';
import { FIRMWARE_KEYS, type Device, type Settings } from '@shared/schema';
import { wifiProExport } from '@shared/wifi';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { Button, ConfirmDialog, Dialog } from '../../ui';

const CHYBI = '—';
const serviceKeys = new Map([
  ['ANTHROPIC_API_KEY', 'Klíč Anthropic (Claude)'],
  ['SONIOX_API_KEY', 'Klíč Soniox'],
  ['ELEVENLABS_API_KEY', 'Klíč ElevenLabs'],
]);

function popisKlice(klic: string) {
  if (klic === 'DEVICE_TOKEN') return 'Přístupový klíč medvídků';
  if (klic.startsWith('WIFI_PASS_')) return 'Heslo k Wi-Fi';
  return serviceKeys.get(klic);
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiChyba ? error.message : fallback;
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Neznámý čas' : date.toLocaleString('cs-CZ');
}

function useResource<T>(id: string, read: (id: string, signal: AbortSignal) => Promise<T>, timeoutMs?: number) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ id: string; retry: number; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const timer = timeoutMs === undefined ? undefined : window.setTimeout(() => {
      controller.abort();
      setResult({ id, retry, error: 'Centrum neodpovědělo včas. Načtěte data znovu.' });
    }, timeoutMs);
    // Po okamžitém odpojení panelu nemá vzniknout ani požadavek na jednorázový náhled.
    async function load() {
      if (controller.signal.aborted) return;
      try {
        const data = await read(id, controller.signal);
        if (!controller.signal.aborted) setResult({ id, retry, data });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ id, retry, error: errorMessage(error, 'Data se nepodařilo načíst.') });
      } finally {
        window.clearTimeout(timer);
      }
    }
    queueMicrotask(() => { void load(); });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [id, read, retry, timeoutMs]);
  const current = result?.id === id && result.retry === retry ? result : undefined;
  return { ...current, retry: () => setRetry((value) => value + 1) };
}

function LoadStatus({ error, retry }: { error?: string; retry: () => void }) {
  if (!error) return <p role="status" className="text-text-muted">Načítám…</p>;
  return <div className="space-y-3"><p role="alert" className="text-danger-ink">{error}</p><Button onClick={retry}>Zkusit znovu</Button></div>;
}

type VolbaPameti = { revize: string; index?: number; blokace?: string };

export function MemoryPanel({ device, navsteva }: { device: Device; navsteva: string | null }) {
  const { snapshot, spojeni } = useLive();
  const [volba, setVolba] = useState<VolbaPameti>();
  const [odesilam, setOdesilam] = useState(false);
  const [chyba, setChyba] = useState('');
  const [smazano, setSmazano] = useState(false);
  const [puvodniRevize, setPuvodniRevize] = useState('');
  const [zpozdeni, setZpozdeni] = useState(false);
  const probiha = useRef(false);
  const zavrit = useRef<HTMLButtonElement>(null);
  const zprava = useRef<HTMLParagraphElement>(null);
  const seznam = useId();
  const fakta = device.pamet;
  const revize = snapshot?.revize_pameti?.[device.id];
  const cekam = !!puvodniRevize && revize === puvodniRevize;
  const aktualni = snapshot?.zarizeni.find((d) => d.id === device.id);
  const shoda = !!aktualni && aktualni.mac === device.mac && aktualni.oddeleni === device.oddeleni
    && (snapshot?.navstevy?.[device.id]?.id ?? null) === navsteva
    && aktualni.pamet.length === fakta.length && fakta.every((fakt, i) => aktualni.pamet[i] === fakt);
  const blokace = spojeni !== 'pripojeno' || snapshot?.zamceno ? 'Počkejte na spojení s Centrem.'
    : snapshot?.spojeni?.[device.id]?.nepotvrzeno ? 'Počkejte na potvrzení předchozího příkazu.'
    : !shoda || (fakta.length && (!revize || !/^[a-f0-9]{64}$/.test(revize)))
      ? 'Centrum nepotvrdilo aktuální seznam. Obnovte stránku.' : '';
  const zmena = volba?.blokace || blokace || (volba && volba.revize !== revize
    ? 'Paměť se mezitím změnila. Zkontrolujte aktuální seznam.' : '');

  useLayoutEffect(() => {
    // Po výpadku zůstane nutná nová volba, i kdyby se stejný seznam vrátil.
    if (!volba || odesilam || !zmena || volba.blokace) return;
    setVolba({ ...volba, blokace: zmena });
    zavrit.current?.focus();
  }, [volba, odesilam, zmena]);
  useLayoutEffect(() => {
    if (!volba && (smazano || chyba)) zprava.current?.focus();
  }, [volba, smazano, chyba]);
  useEffect(() => {
    if (!cekam) {
      // I původní seznam může později vzniknout znovu. Pak už ho nesmíme schovat jako starý.
      if (puvodniRevize) setPuvodniRevize('');
      return;
    }
    const timer = window.setTimeout(() => setZpozdeni(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [cekam, puvodniRevize]);

  function vybrat(index?: number) {
    if (blokace || !revize || cekam || probiha.current) return;
    setChyba('');
    setSmazano(false);
    setZpozdeni(false);
    setVolba({ revize, index });
  }

  async function smazat() {
    if (!volba || zmena || probiha.current) return;
    probiha.current = true;
    setOdesilam(true);
    try {
      await api.smazatPamet(device.id, navsteva, volba.revize, volba.index);
      setPuvodniRevize(volba.revize);
      setSmazano(true);
    } catch (e) {
      setChyba(errorMessage(e, 'Centrum nepotvrdilo smazání. Zkontrolujte aktuální seznam.'));
    } finally {
      probiha.current = false;
      setOdesilam(false);
      setVolba(undefined);
    }
  }

  const zrusit = () => { if (!probiha.current) setVolba(undefined); };
  const vse = volba?.index === undefined;
  return (
    <div className="max-w-prose space-y-4">
      <p className="text-text-muted">Tady upravujete paměť v Centru. Při vrácení medvídka počkejte také na jeho potvrzení, že údaje smazal.</p>
      {blokace && <p role="status">{blokace}</p>}
      {chyba && <p ref={zprava} tabIndex={-1} role="alert" className="text-danger-ink">{chyba}</p>}
      {smazano && (
        <p ref={zprava} tabIndex={-1} role="status">
          Centrum potvrdilo smazání.{cekam && (zpozdeni
            ? ' Nový seznam zatím nepřišel. Obnovte stránku.'
            : ' Čekám na nový seznam…')}
        </p>
      )}
      {!cekam && (fakta.length ? (
        <>
          <ul className="divide-y divide-border">
            {fakta.map((fakt, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-2">
                <span id={seznam + '-' + i} className="min-w-0 pt-2 [overflow-wrap:anywhere]">{fakt}</span>
                <Button aria-label={`Smazat údaj ${i + 1}`} aria-describedby={seznam + '-' + i} className="min-h-11 shrink-0" disabled={odesilam || !!blokace} onClick={() => vybrat(i)}>Smazat</Button>
              </li>
            ))}
          </ul>
          <Button className="min-h-11" disabled={odesilam || !!blokace} onClick={() => vybrat()}>Smazat celou paměť v Centru</Button>
        </>
      ) : <p role="status">V Centru nejsou uložené žádné údaje z rozhovorů.</p>)}
      <Dialog
        open={!!volba}
        title={vse ? 'Smazat celou paměť v Centru?' : 'Smazat údaj z Centra?'}
        onClose={zrusit}
        size="sm"
        footer={<>
          <Button autoFocus ref={zavrit} disabled={odesilam} onClick={zrusit}>{zmena && !odesilam ? 'Zpět k seznamu' : 'Zrušit'}</Button>
          {(!zmena || odesilam) && <Button variant="danger" loading={odesilam} onClick={() => void smazat()}>{vse ? 'Smazat vše' : 'Smazat údaj'}</Button>}
        </>}
      >
        {odesilam ? <p role="status">Čekám na potvrzení z Centra…</p>
          : zmena ? <p role="alert" className="text-warn-ink">{zmena}</p> : (
            <>
              <p className="font-medium [overflow-wrap:anywhere]">{volba?.index === undefined
                ? `Smažete všechny uložené údaje (${fakta.length}) pro medvídka ${device.nazev}.`
                : fakta[volba.index]}</p>
              <p className="text-text-muted">Tuto změnu nelze vrátit.</p>
            </>
          )}
      </Dialog>
    </div>
  );
}

function dobaBehu(sekundy: number) {
  const hodiny = Math.floor(sekundy / 3600);
  const minuty = Math.floor((sekundy % 3600) / 60);
  return hodiny > 0 ? `${cz(hodiny)} h ${minuty} min` : `${minuty} min`;
}

/** Živé údaje medvídka a samostatně načtená měření z uloženého přepisu. */
export function DiagnosticsPanel({ id, mac }: { id: string; mac?: string }) {
  const { data, error, retry } = useResource(id, api.diagnostika, 10_000);
  const { snapshot, spojeni: centrum } = useLive();
  const spojeni = snapshot?.spojeni?.[id];
  const zive = centrum === 'pripojeno' && spojeni?.pripojeno ? spojeni : null;
  const stav = centrum !== 'pripojeno' ? 'Čekám na spojení s Centrem'
    : zive ? 'Připojený' : spojeni || mac ? 'Odpojený' : 'Nespárovaný';
  const posledni = spojeni?.posledni_kontakt || data?.posledni_kontakt;
  const ota = spojeni?.ota;
  const cislo = (n: number | null | undefined, jednotka: string) => (n == null ? CHYBI : `${cz(n)}${jednotka}`);
  const rows: [string, string][] = [
    ['Spojení', stav],
    ['Poslední kontakt', posledni ? formatTime(posledni) : CHYBI],
    ['Poslední známá verze firmwaru', spojeni?.fw || data?.firmware_verze || CHYBI],
    ['Signál Wi-Fi', cislo(zive?.rssi, ' dBm')],
    ['Adresa v síti', zive?.ip || CHYBI],
    ['Adresa MAC', mac || CHYBI],
    ['Volná paměť', cislo(zive?.ram_kb, ' kB')],
    ['Doba běhu', zive?.uptime_s == null ? CHYBI : dobaBehu(zive.uptime_s)],
    ['Průměrná odezva', cislo(data?.prumerna_odezva_ms, ' ms')],
    ['Rozhovory dnes', cislo(data?.rozhovoru_dnes, '')],
    ['Poslední restart', data?.posledni_restart ? formatTime(data.posledni_restart) : CHYBI],
  ];
  return (
    <div className="space-y-4">
      {ota && typeof ota.ok === 'boolean' && (
        <div className="space-y-1 border-b border-border pb-3" role="status">
          <h3 className="font-semibold">{hlaseniAktualizace(ota.ok)}</h3>
          <time className="text-sm text-text-muted" dateTime={ota.cas}>{formatTime(ota.cas)}</time>
          <p>Po novém připojení medvídka ověřte verzi firmwaru.</p>
        </div>
      )}
      <dl className="divide-y divide-border">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-0.5 py-2 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
            <dt className="text-sm text-text-muted">{label}</dt>
            <dd className="min-w-0 tabular-nums [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Poslední chyby</h3>
        <Button onClick={retry} disabled={!data && !error}>{error ? 'Zkusit znovu' : 'Obnovit diagnostiku'}</Button>
      </div>
      {error ? <p role="alert" className="text-danger-ink">{error}</p>
        : !data ? <p role="status" className="text-text-muted">Načítám diagnostiku…</p>
        : data.posledni_chyby.length ? (
          <ul className="space-y-3">
            {data.posledni_chyby.map((entry, index) => (
              <li key={index}>
                <time dateTime={entry.cas} className="block text-sm text-text-muted">{formatTime(entry.cas)}</time>
                {entry.zprava}
              </li>
            ))}
          </ul>
        ) : <p className="text-text-muted">Žádné zaznamenané chyby.</p>}
    </div>
  );
}

async function readPreview(id: string, signal: AbortSignal) {
  const expiresAt = Date.now() + PLATNOST_EXPORTU_MS;
  const data = await api.exportNahled(id, signal);
  if (!data || typeof data.revize_exportu !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data.revize_exportu)
    || typeof data.nahled !== 'string' || !data.nahled || typeof data.sluzbyPovoleny !== 'boolean'
    || !Array.isArray(data.chybejiciTajne) || !data.chybejiciTajne.every((name) => typeof name === 'string' && popisKlice(name))
    || new Set(data.chybejiciTajne).size !== data.chybejiciTajne.length
    || typeof data.cilExistuje !== 'boolean' || typeof data.cilovaCesta !== 'string' || !data.cilovaCesta) throw new Error();
  const missing = data.chybejiciTajne.filter((key) => data.sluzbyPovoleny || !serviceKeys.has(key));
  return { ...data, expiresAt, missing };
}

function downloadFile(id: string, revision: string) {
  // Obsah přílohy smí číst pouze správce stahování prohlížeče.
  const link = document.createElement('a');
  link.href = api.configHUrl(id, revision);
  link.download = 'config.h';
  link.referrerPolicy = 'no-referrer';
  document.body.append(link);
  try { link.click(); } finally { link.remove(); }
}

interface ExportPanelProps {
  device: Device;
  settings: Settings;
  dirty: boolean;
  onVybratWifi?: () => void;
}

export function ExportPanel({ device, settings, dirty, onVybratWifi }: ExportPanelProps) {
  const { snapshot, spojeni } = useLive();
  const [view, setView] = useState({ visible: !document.hidden, generation: 0 });
  useLayoutEffect(() => {
    const refresh = () => setView((prev) => ({ visible: !document.hidden, generation: prev.generation + 1 }));
    const hide = () => setView((prev) => ({ visible: false, generation: prev.generation + 1 }));
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  if (!view.visible) return null;
  if (spojeni !== 'pripojeno' || !snapshot || snapshot.zamceno) {
    return <p role="status">Před exportem počkejte na spojení s Centrem.</p>;
  }
  const wifi = wifiProExport(device.wifi_profil, settings.wifi_profily);
  if (wifi.stav === 'chybi' || wifi.stav === 'kolize') {
    return (
      <section aria-label="Export config.h" className="space-y-3 [overflow-wrap:anywhere]">
        <p role="alert" className="font-semibold text-danger-ink">
          {wifi.stav === 'chybi' ? 'Uložený profil Wi-Fi není dostupný.' : 'Více profilů Wi-Fi odkazuje na stejné heslo.'}
        </p>
        <p>V údajích medvídka vyberte jinou síť nebo možnost „Bez profilu“. Změnu uložte a vraťte se k exportu.</p>
        {onVybratWifi && <Button onClick={onVybratWifi}>Vybrat Wi-Fi</Button>}
      </section>
    );
  }
  // Změna výběru zahodí i otevřené potvrzení a opožděnou odpověď předchozího zápisu.
  const revision = JSON.stringify([
    view.generation, dirty, device.id, device.mac, device.nazev, device.oddeleni, device.wifi_profil,
    settings.wifi_profily, settings.brana, settings.firmware_slozka, ...FIRMWARE_KEYS.map((key) => device[key]),
  ]);
  return <SavedExport key={revision} id={device.id} name={device.nazev} dirty={dirty}
    wifi={wifi.stav === 'vybrany' ? wifi : null} />;
}

type VybranaWifi = Extract<ReturnType<typeof wifiProExport>, { stav: 'vybrany' }>;

function SavedExport({ id, name, dirty, wifi }: { id: string; name: string; dirty: boolean; wifi: VybranaWifi | null }) {
  const { data: preview, error, retry } = useResource(id, readPreview, 15_000);
  // Disk může obsahovat jinou, také platnou síť dřív, než dorazí nový snímek.
  const data = preview?.cil?.id === id && preview.cil.wifi_profil === (wifi?.profil.nazev ?? '')
    && preview.cil.ssid === (wifi?.profil.ssid ?? '')
    && preview.missing.every((key) => !key.startsWith('WIFI_PASS_') || key === wifi?.klic)
    ? preview : undefined;
  const chybaNahledu = preview && !data ? 'Náhled neodpovídá vybranému medvídkovi nebo síti Wi-Fi. Zkontrolujte výběr a načtěte náhled znovu.' : error;
  const sit = wifi ? `Profil „${wifi.profil.nazev}“ používá síť „${wifi.profil.ssid}“.`
    : 'Bez profilu Wi-Fi zůstanou název sítě i heslo v souboru prázdné.';
  const [confirmation, setConfirmation] = useState<{ action: 'download' | 'write'; revision: string }>();
  const submitted = useRef<string>();
  const panel = useRef<HTMLElement>(null);
  const pendingId = useId();
  const [writing, setWriting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const busy = writing || copying;
  const download = confirmation?.action === 'download';
  const [expired, setExpired] = useState<string>();
  const stale = data !== undefined && expired === data.revize_exportu;

  useLayoutEffect(() => {
    if (!writing) return;
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: 'start', inline: 'nearest' });
  }, [writing]);

  useEffect(() => {
    if (!data || writing) return;
    const timer = window.setTimeout(() => {
      setConfirmation(undefined);
      setExpired(data.revize_exportu);
    }, Math.max(0, data.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [data, writing]);

  function clearFeedback() {
    setActionError('');
    setMessage('');
  }

  async function copy() {
    if (!data || busy) return;
    clearFeedback();
    setCopying(true);
    try {
      await navigator.clipboard.writeText(data.nahled);
      setMessage('Maskovaný náhled je ve schránce.');
    } catch {
      setActionError('Náhled se nepodařilo zkopírovat. Označte text a zkopírujte ho ručně.');
    } finally { setCopying(false); }
  }

  async function confirm() {
    if (!confirmation || busy || submitted.current === confirmation.revision) return;
    if (!data || document.hidden || dirty || data.revize_exportu !== confirmation.revision
      || stale || Date.now() >= data.expiresAt || (!download && !data.cilExistuje)) {
      setConfirmation(undefined);
      return;
    }
    submitted.current = confirmation.revision;
    setConfirmation(undefined);
    clearFeedback();
    try {
      if (download) {
        downloadFile(id, confirmation.revision);
        setMessage('Zkontrolujte stažené soubory v prohlížeči. Pokud config.h chybí, obnovte náhled a stažení potvrďte znovu.');
      } else {
        setWriting(true);
        const result = await api.zapsatFirmware(id, confirmation.revision);
        if (result?.ok !== true || result.cesta !== data.cilovaCesta
          || !(result.zaloha === null || (typeof result.zaloha === 'string' && result.zaloha.startsWith(result.cesta + '.bak-')))) {
          throw new Error();
        }
        const backup = result.zaloha ? ` Záloha je v ${result.zaloha}.` : '';
        setMessage(`Soubor byl zapsán. Firmware v medvídkovi se nezměnil.${backup} Před nahráním do desky zkontrolujte sestavení a zapojení.`);
      }
    } catch (cause) {
      setActionError(errorMessage(cause, download
        ? 'Stažení se nepodařilo zahájit. Obnovte náhled a zkuste to znovu.'
        : 'Zápis se nepodařilo ověřit. Před dalším pokusem zkontrolujte soubor ve složce firmwaru.'));
    } finally {
      setWriting(false);
      retry();
    }
  }

  return (
    <section
      ref={panel} tabIndex={-1} aria-label="Export config.h" aria-describedby={writing ? pendingId : undefined}
      className="min-w-0 space-y-4 [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {writing && <p id={pendingId} role="status">Čekám na potvrzení zápisu souboru config.h.</p>}
      {message && <p role="status">{message}</p>}
      {actionError && <p role="alert" className="text-danger-ink">{actionError}</p>}
      {!data ? <LoadStatus error={chybaNahledu} retry={retry} /> : <>
        <p className="font-semibold whitespace-pre-wrap">{sit}</p>
        <p className="text-sm text-text-muted">Náhled a kopie do schránky skrývají hesla a klíče. Stažený i zapsaný soubor může obsahovat skutečné hodnoty.</p>
        {stale && <p role="status">Platnost náhledu vypršela. Obnovte náhled a zkontrolujte nastavení.</p>}
        {dirty && <p role="status">Náhled ukazuje uložené nastavení. Před stažením nebo zápisem změny uložte nebo zahoďte.</p>}
        {!data.sluzbyPovoleny && <p className="text-sm">Cloudové služby jsou vypnuté. Pole pro klíče Anthropic, Soniox a ElevenLabs proto zůstanou prázdná.</p>}
        {data.missing.length > 0 && <div>
          <h3 className="text-sm font-semibold">Chybějící tajné hodnoty</h3>
          <ul className="list-disc ps-5 text-sm">{data.missing.map((key) => <li key={key}>{popisKlice(key)}</li>)}</ul>
        </div>}
        <pre tabIndex={0} aria-label="Maskovaný náhled config.h" className="max-h-96 overflow-auto rounded border border-border bg-surface-2 p-4 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{data.nahled}</pre>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => { clearFeedback(); retry(); }}>Obnovit náhled</Button>
          <Button disabled={busy} loading={copying} onClick={() => void copy()}>Zkopírovat</Button>
          <Button disabled={dirty || stale || busy} onClick={() => setConfirmation({ action: 'download', revision: data.revize_exportu })}>Stáhnout config.h</Button>
          <Button disabled={dirty || stale || busy || !data.cilExistuje} onClick={() => setConfirmation({ action: 'write', revision: data.revize_exportu })}>Zapsat do firmware</Button>
        </div>
        {!data.cilExistuje && <p className="text-sm text-text-muted">Složka firmwaru nebyla nalezena. Cestu můžete upravit v Nastavení.</p>}
        <ConfirmDialog
          open={confirmation?.revision === data.revize_exportu}
          title={download ? 'Stáhnout config.h?' : 'Zapsat config.h do firmwaru?'}
          text={`Soubor pro zařízení ${name} (${id}) může obsahovat skutečné klíče a hesla. ${sit} ${download
            ? 'Uložte ho do soukromé složky.'
            : 'Zkontrolujte cílovou cestu ' + data.cilovaCesta + '.'}`}
          confirmLabel={download ? 'Stáhnout config.h' : 'Zapsat do firmware'}
          onConfirm={() => void confirm()}
          onCancel={() => setConfirmation(undefined)}
        />
      </>}
    </section>
  );
}
