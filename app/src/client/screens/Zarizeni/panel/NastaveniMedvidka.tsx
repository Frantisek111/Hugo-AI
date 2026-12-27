import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { LocateFixed, Play, RotateCcw, Unlink } from 'lucide-react';
import type { Device, DevicePatch, Settings } from '@shared/schema';
import { JAZYK_POPIS, type Jazyk } from '@shared/protokol';
import { api, ApiChyba } from '../../../api';
import { upravaZarizeni } from '../../../lib/upravaZarizeni';
import { useLive } from '../../../hooks/useLive';
import type { useDeviceDraft } from '../../../hooks/useDeviceDraft';
import { videnoText, type PohledZarizeni } from '../../../lib/zarizeni';
import { Button, Card, ConfirmDialog, Field, Select, Slider, Switch, cn, useToast } from '../../../ui';
import { vyhodnotit } from '../model';
import { HlasZalozka, type useUpravaHlasu } from './HlasZalozka';
import { PoleZalozka } from './PoleZalozka';
import { CHYBI, Radek } from './StavZalozka';
import {
  ZKUSEBNI_VETA, duvodBezZkousky, jasDoMedvidka, jasProPosuvnik, signalText, stavZmeny,
  type Odeslani, type StavZmeny, type ZivyKlic,
} from './NastaveniMedvidka.model';

type Draft = ReturnType<typeof useDeviceDraft>;

export interface NastaveniMedvidkaProps {
  pohled: PohledZarizeni;
  now: number;
  settings: Settings;
  /** sdílený rozpracovaný stav panelu (Chování rozhovoru se ukládá spodní lištou) */
  draft: Draft;
  upravaHlasu: ReturnType<typeof useUpravaHlasu>;
  technik: boolean;
  onUlozit: () => void;
  /** otevře potvrzení odpárování, které má panel */
  onOdparovat: () => void;
  spoustecOdparovani: RefObject<HTMLButtonElement>;
  duvodOdparovani: string;
}

const textChyby = (e: unknown, nahrada: string) => (e instanceof ApiChyba ? e.message : nahrada);
const JAZYKY_DITETE: Jazyk[] = ['cs', 'en', 'sk', 'uk'];

type ZivePole = 'DEFAULT_VOLUME' | 'LED_BRIGHTNESS' | 'jazyk' | 'BARGE_IN';
type ZapisPole<K extends ZivePole> = { hodnota: Device[K]; pred: Device } & (
  | { put: 'probiha' }
  | { put: 'ok'; po: Device; predchozi: Device[K][] }
  | { put: 'chyba'; chyba: string }
);

/**
 * Hodnota, která jde do medvídka hned (PUT /api/zarizeni/:id → config). Odeslaná hodnota je vidět,
 * dokud ji nepřinese snímek; při chybě se ovládací prvek vrátí na uloženou.
 */
function useZivePole<K extends ZivePole>(pohled: PohledZarizeni, pole: K) {
  const { device } = pohled;
  const ulozena = device[pole];
  const [zapis, setZapis] = useState<ZapisPole<K> | null>(null);
  const tah = useRef<Device>();
  const bezi = useRef(false);
  const stejny = !!zapis && zapis.pred.mac === device.mac && zapis.pred.oddeleni === device.oddeleni;
  // Snímek s novou baterií může přijít i během tahu. Další krok klávesnicí navazuje na potvrzený PUT.
  const ceka = stejny && zapis.put === 'ok' && zapis.predchozi.includes(ulozena);
  const podklad = ceka ? zapis.po : device;
  const odeslani = stejny && (zapis.put !== 'ok' || ceka || zapis.hodnota === ulozena) ? zapis : null;
  const hodnota = odeslani?.put === 'probiha' ? odeslani.hodnota : podklad[pole];

  // Oprava odjinud nesmí oživit dřívější úspěch, ani když se hodnota znovu vrátí na původní.
  useEffect(() => {
    if (!odeslani) {
      if (zapis) setZapis(null);
      return;
    }
    if (odeslani.put !== 'ok' || !odeslani.predchozi.length) return;
    if (!ceka) {
      setZapis({ ...odeslani, predchozi: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      setZapis((aktualni) => aktualni !== odeslani ? aktualni : {
        put: 'chyba', pred: odeslani.pred, hodnota: odeslani.hodnota,
        chyba: 'Živý přehled se po uložení neaktualizoval. Obnovte stránku a zkontrolujte hodnotu.',
      });
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [odeslani, zapis, ceka]);

  function zacatekTahu() {
    tah.current ??= podklad;
  }

  async function poslat(nova: Device[K]) {
    const pred = tah.current ?? podklad;
    tah.current = undefined;
    if (bezi.current || nova === hodnota || pred.mac !== device.mac) return;
    bezi.current = true;
    setZapis({ hodnota: nova, pred, put: 'probiha' });
    try {
      const zmena = upravaZarizeni(pred, { [pole]: nova } as DevicePatch, pohled.navstevaId ?? null);
      const po = await api.ulozit(device.id, zmena);
      const drive = odeslani?.put === 'ok' ? odeslani.predchozi : [];
      const predchozi = [...new Set([...drive, pred[pole]])].filter((v) => v !== po[pole]);
      setZapis({ hodnota: po[pole], pred, put: 'ok', po, predchozi });
    } catch (e) {
      setZapis({ hodnota: nova, pred, put: 'chyba', chyba: textChyby(e, 'Změnu se nepodařilo uložit.') });
    } finally {
      bezi.current = false;
    }
  }

  return { hodnota, odeslani, zacatekTahu, poslat, probiha: odeslani?.put === 'probiha' };
}

function StavPole({ stav }: { stav: StavZmeny | null }) {
  return (
    <p
      role="status"
      className={cn('min-h-5 text-sm', stav?.tone === 'ok' ? 'font-medium text-ok-ink' : stav?.tone === 'danger' ? 'font-medium text-danger-ink' : 'text-text-muted')}
    >
      {stav?.text ?? ''}
    </p>
  );
}

function Sekce({ id, nadpis, popis, children }: { id: string; nadpis: string; popis?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div>
        <h4 id={id} className="text-base font-semibold">{nadpis}</h4>
        {popis ? <p className="mt-0.5 text-text-muted">{popis}</p> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * Nastavení medvídka pro správce na jednom místě. Zvuk, světlo, jazyk a přerušení jdou do medvídka hned
 * (po puštění posuvníku, přepnutí, výběru); Chování rozhovoru se ukládá spodní lištou panelu.
 */
export function NastaveniMedvidka({
  pohled, now, settings, draft, upravaHlasu, technik, onUlozit, onOdparovat, spoustecOdparovani, duvodOdparovani,
}: NastaveniMedvidkaProps) {
  const { device, spojeni, navstevaId = null } = pohled;
  const spojeno = useLive().spojeni === 'pripojeno';
  const toast = useToast();
  const uid = useId();
  const pripojeny = pohled.stav === 'online' || pohled.stav === 'chyba';
  const bezPripojeni = pohled.stav === 'neznamy' ? 'Medvídek není spárovaný.' : 'Medvídek je odpojený.';

  const hlasitost = useZivePole(pohled, 'DEFAULT_VOLUME');
  const jas = useZivePole(pohled, 'LED_BRIGHTNESS');
  const jazyk = useZivePole(pohled, 'jazyk');
  const preruseni = useZivePole(pohled, 'BARGE_IN');
  // palec posuvníku během tažení; odešle se až po puštění
  const [tahHlasitosti, setTahHlasitosti] = useState<number | null>(null);
  const [tahJasu, setTahJasu] = useState<number | null>(null);

  const [zkousim, setZkousim] = useState(false);
  const [hledam, setHledam] = useState(false);
  const [restart, setRestart] = useState(false);
  const [restartuji, setRestartuji] = useState(false);

  const stav = (klic: ZivyKlic, o: Odeslani | null) => stavZmeny(klic, o, spojeni);
  const hlasitostNyni = tahHlasitosti ?? hlasitost.hodnota;
  const jasNyni = tahJasu ?? jasProPosuvnik(jas.hodnota);
  const duvodZkousky = duvodBezZkousky(spojeni);

  async function zkusit() {
    setZkousim(true);
    try {
      toast.show(vyhodnotit(await api.rict(device.id, ZKUSEBNI_VETA, 'hugo', navstevaId), 'Medvídek potvrdil přijetí zkušební věty.'));
    } catch (e) {
      toast.show({ tone: 'danger', text: textChyby(e, 'Zkušební větu se nepodařilo poslat.') });
    } finally {
      setZkousim(false);
    }
  }

  async function najit() {
    setHledam(true);
    try {
      toast.show(vyhodnotit(await api.prikaz(device.id, { prikaz: 'najit' }, navstevaId), 'Medvídek potvrdil pokyn k vyhledání.'));
    } catch (e) {
      toast.show({ tone: 'danger', text: textChyby(e, 'Medvídka se nepodařilo vyhledat.') });
    } finally {
      setHledam(false);
    }
  }

  async function restartovat() {
    setRestartuji(true);
    try {
      const r = await api.prikaz(device.id, { prikaz: 'restart' }, navstevaId);
      // při restartu se spojení často přeruší dřív, než medvídek stihne odpovědět
      toast.show(r.ok
        ? { tone: 'ok', text: `${device.nazev} se restartuje.` }
        : { tone: 'warn', text: 'Příkaz k restartu odešel, medvídek ho nepotvrdil. Ověřte, že se znovu připojí.' });
      setRestart(false);
    } catch (e) {
      toast.show({ tone: 'danger', text: textChyby(e, 'Medvídka se nepodařilo restartovat.') });
    } finally {
      setRestartuji(false);
    }
  }

  const moznostiJazyka = JAZYKY_DITETE.map((j) => ({ value: j, label: JAZYK_POPIS[j] }));
  if (!JAZYKY_DITETE.includes(jazyk.hodnota)) moznostiJazyka.push({ value: jazyk.hodnota, label: JAZYK_POPIS[jazyk.hodnota] });

  const duvodZkouskyId = `${uid}-zkouska`;
  const duvodRestartuId = `${uid}-restart`;

  return (
    <fieldset disabled={!spojeno || !!spojeni?.nepotvrzeno} className="flex min-w-0 max-w-3xl flex-col gap-8">
      {!spojeno || spojeni?.nepotvrzeno ? (
        <p role="status" className="text-text-muted">{!spojeno ? 'Čekám na spojení s Centrem.' : pohled.stavText}</p>
      ) : !pripojeny ? (
        <p className="rounded border border-border bg-surface-2 px-3 py-2 text-text-muted">
          {bezPripojeni} Změny se uloží a použijí, až se připojí.
        </p>
      ) : null}

      <Sekce id={`${uid}-zvuk`} nadpis="Zvuk a světlo">
        <Card padding="lg" className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <Field label="Hlasitost" action={<output className="num font-medium">{hlasitostNyni} %</output>}>
              <Slider
                value={hlasitostNyni}
                min={0}
                max={100}
                step={1}
                valueText={`${hlasitostNyni} %`}
                disabled={hlasitost.probiha}
                onChange={(v) => { hlasitost.zacatekTahu(); setTahHlasitosti(v); }}
                onCommit={(v) => {
                  setTahHlasitosti(null);
                  void hlasitost.poslat(v);
                }}
              />
            </Field>
            <StavPole stav={stav('hlasitost', hlasitost.odeslani)} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button
                icon={<Play className="h-4 w-4" />}
                loading={zkousim}
                disabled={duvodZkousky != null || hlasitost.odeslani?.put === 'probiha'}
                aria-describedby={duvodZkousky ? duvodZkouskyId : undefined}
                onClick={() => void zkusit()}
              >
                Vyzkoušet
              </Button>
              {duvodZkousky ? <span id={duvodZkouskyId} className="text-sm text-text-muted">{duvodZkousky}</span> : null}
            </div>
          </div>

          <div className="flex flex-col gap-1 border-t border-border pt-4">
            <Field label="Jas LED" help="Jak silně svítí srdíčko. Ve tmavé ordinaci stačí méně." action={<output className="num font-medium">{jasNyni} %</output>}>
              <Slider
                value={jasNyni}
                min={0}
                max={100}
                step={1}
                valueText={`${jasNyni} %`}
                disabled={jas.probiha}
                onChange={(p) => { jas.zacatekTahu(); setTahJasu(p); }}
                onCommit={(p) => {
                  setTahJasu(null);
                  void jas.poslat(p === jasProPosuvnik(jas.hodnota) ? jas.hodnota : jasDoMedvidka(p));
                }}
              />
            </Field>
            <StavPole stav={stav('jas', jas.odeslani)} />
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-4">
            <Button
              icon={<LocateFixed className="h-4 w-4" />}
              loading={hledam}
              disabled={!pripojeny}
              title={pripojeny ? 'Medvídek zabliká a zapípá' : bezPripojeni}
              onClick={() => void najit()}
            >
              Najít medvídka
            </Button>
            <span className="text-sm text-text-muted">{pripojeny ? 'Zabliká a zapípá.' : bezPripojeni}</span>
          </div>
        </Card>
      </Sekce>

      <Sekce id={`${uid}-hlas`} nadpis="Hlas a řeč">
        <HlasZalozka pohled={pohled} settings={settings} upravaHlasu={upravaHlasu} />
        <Card padding="lg" className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <Field label="Jazyk" help="Při vydání dítěti se jazyk nastaví podle dítěte.">
              <Select disabled={jazyk.probiha} value={jazyk.hodnota} options={moznostiJazyka} onChange={(v) => void jazyk.poslat(v as Jazyk)} />
            </Field>
            <StavPole stav={stav('jazyk', jazyk.odeslani)} />
          </div>
          <div className="flex flex-col gap-1 border-t border-border pt-4">
            <Field label="Přerušení hlasem" help="Dítě může Huga přerušit tím, že začne mluvit.">
              <Switch disabled={preruseni.probiha} checked={preruseni.hodnota === 1} onChange={(zap) => void preruseni.poslat(zap ? 1 : 0)} />
            </Field>
            <StavPole stav={stav('preruseni', preruseni.odeslani)} />
          </div>
        </Card>
      </Sekce>

      <Sekce id={`${uid}-rozhovor`} nadpis="Chování rozhovoru" popis="Změny uložíte tlačítkem dole.">
        <PoleZalozka zalozka="rozhovor" nazev="Chování rozhovoru" draft={draft} settings={settings} technik={technik} onUlozit={onUlozit} skryt={['BARGE_IN']} />
      </Sekce>

      <Sekce id={`${uid}-o`} nadpis="O medvídkovi">
        <Card padding="md">
          <dl>
            <Radek label="Firmware"><span className="num">{spojeni?.fw || CHYBI}</span></Radek>
            <Radek label="Wi-Fi">
              {device.wifi_profil ? device.wifi_profil : spojeni?.rssi == null ? CHYBI : null}
              {spojeni?.rssi != null ? (
                <span className={device.wifi_profil ? 'text-text-muted' : undefined}>
                  {device.wifi_profil ? ', signál ' : 'Signál '}{signalText(spojeni.rssi)}
                </span>
              ) : null}
            </Radek>
            <Radek label="IP"><span className="num">{spojeni?.ip || CHYBI}</span></Radek>
            <Radek label="Baterie">
              {device.baterie === null ? <span className="text-text-muted">medvídek ji nehlásí</span> : <span className="num">{device.baterie} %</span>}
            </Radek>
            <Radek label="Naposledy viděn"><span className="num">{videnoText(pohled, now)}</span></Radek>
            <Radek label="MAC"><span className="num">{device.mac || CHYBI}</span></Radek>
          </dl>
        </Card>
      </Sekce>

      <section aria-labelledby={`${uid}-nebezpecne`} className="flex flex-col gap-4 rounded-lg border border-danger p-4 sm:p-5">
        <h4 id={`${uid}-nebezpecne`} className="text-base font-semibold text-danger-ink">Nebezpečné</h4>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-60">
            <p className="font-medium">Restartovat</p>
            <p id={duvodRestartuId} className="text-sm text-text-muted">
              {pripojeny ? 'Medvídek se vypne a znovu zapne.' : `${bezPripojeni} Teď ho nelze restartovat.`}
            </p>
          </div>
          <Button icon={<RotateCcw className="h-4 w-4" />} disabled={!pripojeny} aria-describedby={duvodRestartuId} onClick={() => setRestart(true)}>
            Restartovat
          </Button>
        </div>
        {spojeni ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-medium">Odpárovat</p>
              <p className="text-sm text-text-muted">{duvodOdparovani || 'Medvídek ztratí přístup k Centru. Odpárování nepotvrzuje smazání paměti.'}</p>
            </div>
            <Button ref={spoustecOdparovani} icon={<Unlink className="h-4 w-4" />} disabled={!!duvodOdparovani} onClick={onOdparovat}>Odpárovat</Button>
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        open={restart && spojeno && !spojeni?.nepotvrzeno}
        title="Restartovat medvídka?"
        text="Medvídek se restartuje a za chvíli se znovu připojí. Běžící rozhovor skončí."
        confirmLabel="Restartovat"
        danger
        busy={restartuji}
        onCancel={() => setRestart(false)}
        onConfirm={() => void restartovat()}
      />
    </fieldset>
  );
}
