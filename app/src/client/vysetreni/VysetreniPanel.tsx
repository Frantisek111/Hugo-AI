import { useEffect, useId, useState } from 'react';
import { FhirStitek, IrisDetail } from '../iris/IrisDetail';
import { Play, Send, UserPlus } from 'lucide-react';
import { JAZYKY, JAZYK_DO, JAZYK_POPIS } from '@shared/protokol';
import { api, ApiChyba } from '../api';
import { Badge, Button, Card, EmptyState, Field, Select, useToast } from '../ui';
import { CONTROL_BASE, controlBorder } from '../ui/Field';
import { detiText } from '../lib/zarizeni';
import { DychaciKruh } from './DychaciKruh';
import { JazykStitek } from './JazykStitek';
import { dalsiKrok, KROK_POPIS, popisCinnosti, textCasoveOsy, trvaniOsy, casSekundy, jeJazyk } from './model';
import { PredaniKarta } from './PredaniKarta';
import { PripravaDitete } from './PripravaDitete';
import { PozvatRodice } from '../screens/Navstevy/PozvankaDialog';
import { Stepper } from './Stepper';
import { StrachPredPo, StrachStitek } from './StrachPredPo';
import { useKroky } from './useKroky';
import { usePosledniRadky, useVysetreni, type PohledVysetreni } from './useVysetreni';

const MAX_ZPRAVA = 500;

/** Co medvídek právě říká, česky: překlad, když dítě nemluví česky. */
function HugoRadek({ id, cinnost }: { id: string; cinnost: string }) {
  const { hugo } = usePosledniRadky(id);
  if (!hugo) return <span>{cinnost}.</span>;
  const cesky = hugo.preklad?.trim();
  return (
    <span>
      <span className="font-medium text-text">{cinnost}:</span> „{cesky || hugo.text}“
      {cesky ? <span className="block text-xs">Původně: {hugo.text}</span> : null}
    </span>
  );
}

function JazykDitete({ pohled }: { pohled: PohledVysetreni }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { device } = pohled;

  async function zmenit(hodnota: string) {
    if (!jeJazyk(hodnota) || hodnota === pohled.jazyk) return;
    setBusy(true);
    try {
      await api.jazyk(device.id, hodnota, pohled.navsteva?.id ?? null);
      toast.show({ tone: 'ok', text: pohled.dostupny ? `Jazyk dítěte: ${JAZYK_POPIS[hodnota]}.` : `Jazyk je uložený. Medvídek ho dostane, až se připojí.` });
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Jazyk se nepodařilo změnit.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Field label="Jazyk dítěte" help="Hugo s dítětem mluví jeho jazykem. Přepis a zprávy zůstávají česky.">
      <Select value={pohled.jazyk} disabled={busy || !!pohled.spojeni?.nepotvrzeno} onChange={(v) => void zmenit(v)} options={JAZYKY.map((j) => ({ value: j, label: JAZYK_POPIS[j] }))} />
    </Field>
  );
}

/** Zpráva dítěti přes Huga. Sdílí ji panel vyšetření i okno „Říct dítěti…“ na obrazovce Medvídci (`onOdeslano` ho zavře). */
export function ZpravaDiteti({ pohled, onOdeslano }: { pohled: PohledVysetreni; onOdeslano?: () => void }) {
  const poleId = useId();
  const toast = useToast();
  const [text, setText] = useState('');
  const [hlas, setHlas] = useState<'sestra' | 'hugo'>('sestra');
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const { device, jazyk } = pohled;
  const prazdny = text.trim() === '';

  async function odeslat() {
    if (prazdny || busy || !pohled.dostupny) return;
    setBusy(true);
    setChyba('');
    try {
      const r = await api.rict(device.id, text.trim(), hlas, pohled.navsteva?.id ?? null);
      if (!r.ok) { setChyba(r.zprava || 'Medvídek zprávu nepřijal.'); return; }
      setText('');
      toast.show({ tone: 'ok', text: r.odlozeno ? 'Zpráva se pošle, až se medvídek připojí.' : 'Medvídek zprávu řekne dítěti.' });
      onOdeslano?.();
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Zprávu se nepodařilo poslat.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex min-w-0 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void odeslat(); }}>
      <Field htmlFor={poleId} label="Zpráva pro dítě" help="Napište česky. Medvídek zprávu řekne nahlas.">
        <textarea
          id={poleId}
          aria-describedby={`${poleId}-help ${poleId}-stav`}
          rows={3}
          maxLength={MAX_ZPRAVA}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`${CONTROL_BASE} ${controlBorder(false)} resize-y py-2`}
        />
      </Field>
      <div id={`${poleId}-stav`} className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm text-text-muted">
        {jazyk !== 'cs' ? <span>Medvídek zprávu přeloží do {JAZYK_DO[jazyk]}.</span> : null}
        <span className="num ms-auto">{text.length} z {MAX_ZPRAVA} znaků</span>
      </div>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Field label="Jak ji medvídek řekne">
          <Select value={hlas} onChange={(v) => setHlas(v === 'hugo' ? 'hugo' : 'sestra')} options={[{ value: 'sestra', label: 'Jako vzkaz od sestřičky' }, { value: 'hugo', label: 'Hugo ji řekne po svém' }]} />
        </Field>
        <Button type="submit" variant="primary" icon={<Send className="h-4 w-4" />} loading={busy} disabled={prazdny || !pohled.dostupny}>Poslat medvídkovi</Button>
      </div>
      {!pohled.dostupny ? <p className="text-sm text-text-muted">Zprávu můžete poslat, až bude medvídek připravený.</p> : null}
      {chyba ? <p role="alert" className="text-sm font-medium text-danger-ink">{chyba}</p> : null}
    </form>
  );
}

/** Časová osa kroků: „Vpich 10:42:15, Hotovo 10:43:02“ a doba celkem. */
function CasovaOsa({ pohled }: { pohled: PohledVysetreni }) {
  if (pohled.osa.length === 0) return null;
  const trvani = trvaniOsy(pohled.osa);
  return (
    <div className="flex flex-col gap-1">
      <h4 className="text-sm font-semibold text-text-muted">Průběh</h4>
      <p className="sr-only">{textCasoveOsy(pohled.osa)}</p>
      <ol aria-hidden className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0">
        {pohled.osa.map((k, i) => (
          <li key={`${k.krok}-${i}`}>{KROK_POPIS[k.krok]} <span className="num text-text-muted">{casSekundy(k.cas)}</span></li>
        ))}
        {trvani ? <li className="text-text-muted">Celkem <span className="num">{trvani}</span></li> : null}
      </ol>
    </div>
  );
}

/**
 * Režim vyšetření pro jednoho medvídka. Používá se v bočním panelu u dítěte; části (Stepper, DychaciKruh,
 * StrachPredPo, PredaniKarta) bere beze změny i obrazovka prezentace.
 */
export function VysetreniPanel({ id }: { id: string }) {
  const pohled = useVysetreni(id);
  const { odesilam, chyba, poslat } = useKroky(id, pohled?.faze ?? null, pohled?.navsteva?.id ?? null);
  const [zahajeno, setZahajeno] = useState(false);
  const faze = pohled?.faze ?? null;

  // po vrácení medvídka a novém vydání začíná průvodce znovu
  const navstevaId = pohled?.navsteva?.id ?? null;
  useEffect(() => { setZahajeno(false); }, [id, navstevaId]);

  if (!pohled) return <p role="status" className="text-text-muted">Načítám…</p>;
  if (!pohled.vydan) {
    return (
      <EmptyState
        icon={<UserPlus className="h-5 w-5" />}
        title="Medvídek není u dítěte"
        text="Režim vyšetření se zapne, až medvídka vydáte dítěti tlačítkem Vydat dítěti."
      />
    );
  }

  const bezi = faze != null || odesilam != null || zahajeno;
  const konec = faze != null && faze === pohled.kroky[pohled.kroky.length - 1];
  const dalsi = dalsiKrok(pohled.kroky, odesilam ?? faze);
  const aktualni = odesilam ?? faze;
  const cinnost = popisCinnosti(pohled.spojeni?.stav);
  const popisek = `${pohled.device.nazev}, ${detiText(pohled.device)}`;
  const zakazano = !pohled.dostupny;

  const predani = <PredaniKarta id={id} navsteva={navstevaId} dostupny={pohled.dostupny} popisek={popisek} souhrn={pohled.souhrn} />;

  function zahajit() {
    setZahajeno(true);
    void poslat(pohled!.kroky[0]);
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-base font-semibold">{pohled.vysetreniText}</p>
        <Badge>{detiText(pohled.device)}</Badge>
        <JazykStitek jazyk={pohled.jazyk} />
        <StrachStitek pred={pohled.pred} po={pohled.po} />
        <FhirStitek stav={pohled.navsteva?.fhir_stav} />
        {pohled.navsteva && pohled.navsteva.stav !== 'uzavreno' && !pohled.navsteva.konec ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:ms-auto">
            {/* novou platnost mezitím drží dialog, pak ji přinese živý snapshot */}
            <PozvatRodice navsteva={pohled.navsteva} onZmena={() => undefined} ukazatPlatnost />
          </div>
        ) : null}
      </div>

      <PripravaDitete navsteva={pohled.navsteva ?? undefined} />

      {konec && pohled.souhrn ? predani : null}

      {pohled.kroky.length > 0 ? (
        <Card as="section" aria-label="Průvodce vyšetřením" className="flex flex-col gap-4">
          {!bezi ? (
            <div className="flex flex-col items-start gap-3">
              <h3 className="text-lg font-semibold">Vyšetření ještě nezačalo</h3>
              <p className="max-w-[60ch] text-text-muted">
                Po zahájení povede medvídek dítě krok za krokem: {pohled.kroky.map((k) => KROK_POPIS[k]).join(', ')}.
                Další krok pošlete tlačítkem nebo mezerníkem.
              </p>
              <Button variant="primary" size="lg" icon={<Play className="h-4 w-4" />} disabled={zakazano} onClick={zahajit}>Zahájit vyšetření</Button>
              {zakazano ? <p className="text-sm text-text-muted">Počkejte, až bude medvídek připravený.</p> : null}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
                <div>
                  <p className="text-sm font-medium text-text-muted" role="status">{konec ? 'Všechny kroky jsou hotové' : odesilam ? 'Odesílá se krok' : 'Aktuální krok'}</p>
                  <h3 className="text-xl font-semibold">{konec ? 'Vyšetření je hotové' : aktualni ? KROK_POPIS[aktualni] : 'Vyšetření probíhá'}</h3>
                </div>
                {dalsi && !zakazano ? <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted">Další krok <span className="font-semibold text-text">{KROK_POPIS[dalsi]}</span><kbd className="rounded border border-border px-2 py-0.5 font-sans">Mezerník</kbd></p> : null}
              </div>
              <Stepper
                kroky={pohled.kroky}
                aktualni={faze}
                osa={pohled.osa}
                odesilam={odesilam}
                onKrok={(k) => void poslat(k)}
                zakazano={zakazano}
                mezernik
                podAktualnim={<HugoRadek id={id} cinnost={cinnost} />}
              />
              {zakazano ? <p role="status" className="text-sm font-medium text-warn-ink">Počkejte, až bude medvídek připravený. Až se připojí, ukáže se jeho aktuální krok.</p> : null}
              {chyba ? <p role="alert" className="text-sm font-medium text-danger-ink">{chyba}</p> : null}
              <DychaciKruh aktivni={pohled.dychani} className="self-center py-2" />
              <CasovaOsa pohled={pohled} />
            </>
          )}
        </Card>
      ) : null}

      <div className={konec && pohled.souhrn ? '' : 'grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'}>
        <Card as="section" aria-label="Strach před a po" className="flex min-w-0 flex-col gap-3">
          <h3 className="text-lg font-semibold">Strach před a po</h3>
          <StrachPredPo pred={pohled.pred} po={pohled.po} konec={konec} />
        </Card>
        {konec && pohled.souhrn ? null : predani}
      </div>

      {pohled.navsteva?.fhir_patient ? (
        <IrisDetail zarizeni={id} navsteva={pohled.navsteva.id} patient={pohled.navsteva.fhir_patient} vysetreni={pohled.vysetreni} dostupny={pohled.dostupny} />
      ) : null}

      <Card as="section" aria-label="Komunikace s dítětem" className="flex flex-col gap-4">
        <h3 className="text-lg font-semibold">Komunikace s dítětem</h3>
        <div className="grid gap-4 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,2fr)] lg:gap-6">
          <JazykDitete pohled={pohled} />
          <div className="min-w-0 border-t border-border pt-4 lg:border-s lg:border-t-0 lg:ps-6 lg:pt-0"><ZpravaDiteti key={navstevaId ?? id} pohled={pohled} /></div>
        </div>
      </Card>
    </div>
  );
}
