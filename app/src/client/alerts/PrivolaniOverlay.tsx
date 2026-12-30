import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { BellRing, Check, DoorOpen, HandHelping, Hand, VolumeX } from 'lucide-react';
import type { Device } from '@shared/schema';
import { UROVEN_POPIS, ZMENA_UPOZORNENI, type Upozorneni } from '@shared/udalosti';
import { BEZ_SPOJENI, useLive, vypadek } from '../hooks/useLive';
import { jenCas } from '../lib/format';
import { usePriSkryti } from '../ucty/heslo';
import { chybaOdemknuti, useChybnePole } from '../ucty/prvky';
import { textChyby, ucet, useUcet } from '../ucty/ucet';
import { Badge, Button, Dialog, Field, TextInput, cn } from '../ui';
import { blokovatAplikaci } from '../ui/overlay';
import { useUkoncitPredaniKodu } from '../ui/predaniKodu';
import { useAlerts } from './AlertsProvider';
import { klicAkce, odpovidaVyreseni, stejnaRevize, useReakce } from './reakce';
import { BEZ_ZVUKU } from './zvuk';
import { jakDlouho, jePrivolani, mimoNavstevu, popisMedvidka } from './privolani';
import { ikonaKomponenta, textUpozorneni } from './text';

/** Čas „teď“, který se každou sekundu obnoví (čekací doba a eskalace se mají hýbat před očima). */
function useTed(ms = 1000): number {
  const [ted, setTed] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTed(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return ted;
}

const FOKUSOVATELNE = 'input:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/* ------------------------------------------------------------------ celoobrazovkové přivolání */

function KartaPrivolani({ u, prvni }: { u: Upozorneni; prvni: boolean }) {
  const { snapshot } = useLive();
  const { zamceno, uzivatel } = useUcet();
  const { jduTam } = useAlerts();
  const ted = useTed();
  const [overujiUcet, setOverujiUcet] = useState(false);
  const reakce = useReakce(u.id, 'jdu');
  const busy = overujiUcet || !!reakce?.ceka;
  const [overuji, setOveruji] = useState(false);
  const [kod, setKod] = useState('');
  usePriSkryti(() => setKod(''));
  const [chyba, setChyba] = useState<string | undefined>();
  const popisId = useId();

  // Zamčená obrazovka nesmí ukázat dítě, i kdyby ho server omylem poslal
  const zarizeni = zamceno || mimoNavstevu(u) ? null : snapshot?.zarizeni.find((d) => d.id === u.zarizeni);
  const naleh = u.uroven === 'nalehave' || u.eskalovano;
  const [heslem, setHeslem] = useState(false);
  const jePin = !!uzivatel?.ma_pin && !heslem;
  const { formular, zameritChybu } = useChybnePole();
  // FÁZE 11: velkým krátký text („Chce deku, je mu zima“), plný popis menším pod ním (nic se neztratí)
  const Potvrdit = mimoNavstevu(u) ? Hand : DoorOpen;
  const text = textUpozorneni(u);
  const plny = u.popis?.trim() && u.popis.trim() !== text ? u.popis.trim() : '';
  const Ikona = ikonaKomponenta(u);

  // Přivolání se objeví samo, často uprostřed psaní: stisk klávesy nebo dotek v prvních 800 ms
  // nesmí nikoho omylem „poslat“ k dítěti (pak by nikdo jiný nešel).
  const zobrazeno = useRef(Date.now());
  const prilisBrzy = () => Date.now() - zobrazeno.current < 800;

  async function jit() {
    if (busy || prilisBrzy()) return;
    await jduTam(u);
  }

  async function overitAJit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const chybaVstupu = chybaOdemknuti(kod, jePin);
    if (chybaVstupu) {
      setChyba(chybaVstupu);
      zameritChybu();
      return;
    }
    setOverujiUcet(true);
    setKod('');
    setChyba(undefined);
    try {
      await ucet.odemknout(jePin ? { pin: kod } : { heslo: kod });
    } catch (err) {
      setChyba(textChyby(err, 'Odemknutí se nezdařilo. Přivolání zatím není převzaté.'));
      setOverujiUcet(false);
      return;
    }
    setOveruji(false);
    // po odemčení se nahraje plný snapshot; „Jdu tam“ se podepíše přihlášeným uživatelem
    setOverujiUcet(false);
    await jduTam(u);
  }

  return (
    <article
      aria-describedby={popisId}
      className={cn('rounded-lg border-l-8 bg-surface-1 p-4 text-text sm:p-6', naleh ? 'border-l-danger' : u.uroven === 'dulezite' ? 'border-l-warn' : 'border-l-info')}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge tone={u.uroven === 'nalehave' ? 'danger' : u.uroven === 'dulezite' ? 'warn' : 'info'}>{UROVEN_POPIS[u.uroven]}</Badge>
        {u.eskalovano ? <Badge tone="danger">Čeká příliš dlouho</Badge> : null}
        <span className="num ml-auto text-text-muted">
          {/* živé počítadlo čtečka nehlásí každou sekundu; ta dostane jen čas vzniku */}
          <span className="sr-only">Od {jenCas(u.cas)}</span>
          <span aria-hidden>{jenCas(u.cas)}, čeká {jakDlouho(u.cas, ted)}</span>
        </span>
      </div>

      <h2 id={popisId} tabIndex={-1} data-prvni={prvni || undefined} className="mt-3 text-2xl font-semibold leading-tight outline-none sm:text-3xl">
        {mimoNavstevu(u) ? <>{u.domov ? text : 'Přivolání sestry'}<span className="mt-1 block break-words text-xl">{popisMedvidka(u)}</span></> : `${popisMedvidka(u, zarizeni)} volá sestru`}
      </h2>

      {u.predchozi && !u.neurcene ? <p className="mt-2 text-base font-medium">Ověřte původní místo. Medvídek už může být jinde.</p> : null}
      {u.domov ? (
        <p className="mt-3 text-lg text-text-muted">Po převzetí ostatní uvidí, kdo upozornění řeší.</p>
      ) : zamceno ? (
        <p className="mt-3 text-lg text-text-muted">Podrobnosti uvidíte po odemknutí.</p>
      ) : (
        <>
          {/* FÁZE 8: v okně jen popis (co dítě potřebuje); slova dítěte jsou v detailu (Upozornění, přepis) */}
          <p className="mt-3 flex items-start gap-3 text-2xl font-semibold leading-tight">
            {Ikona ? <Ikona className="mt-0.5 h-7 w-7 shrink-0" aria-hidden /> : null}
            <span className="min-w-0 break-words">{text}</span>
          </p>
          {plny ? <p className="mt-2 break-words text-text-muted">{plny}</p> : null}
        </>
      )}
      {u.eskalovano ? <p className="mt-3 font-medium text-danger-ink">{mimoNavstevu(u) ? 'Upozornění zatím nikdo nepřevzal. Vidí ho i správce a všechna oddělení.' : 'Nikdo zatím nejde. Přivolání vidí i správce a všechna oddělení.'}</p> : null}

      <div className="mt-5">
        {reakce?.ceka === false && <p role="alert" className="mb-3 font-medium text-danger-ink">{reakce.chyba}</p>}
        {overuji ? (
          <form ref={formular} onSubmit={(e) => void overitAJit(e)} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <Field label={jePin ? `PIN: ${uzivatel?.jmeno ?? ''}` : `Heslo: ${uzivatel?.jmeno ?? ''}`} error={chyba} className="min-w-0 flex-1 sm:min-w-[12rem]">
              <TextInput
                type="password"
                key={jePin ? 'pin' : 'heslo'}
                inputMode={jePin ? 'numeric' : undefined}
                autoComplete={jePin ? 'one-time-code' : 'current-password'}
                disabled={busy}
                value={kod}
                onChange={(e) => { setKod(e.target.value); setChyba(undefined); }}
                autoFocus
              />
            </Field>
            <Button type="submit" aria-describedby={popisId} variant={naleh ? 'danger' : 'primary'} size="lg" loading={busy} icon={<Potvrdit className="h-5 w-5" />}>{mimoNavstevu(u) ? 'Potvrdit převzetí' : 'Potvrdit a jít'}</Button>
            {uzivatel?.ma_pin ? (
              <Button size="lg" disabled={busy} onClick={() => { setHeslem(!heslem); setKod(''); setChyba(undefined); }}>
                {jePin ? 'Použít heslo' : 'Použít PIN'}
              </Button>
            ) : null}
            <Button size="lg" disabled={busy} onClick={() => { setOveruji(false); setKod(''); setChyba(undefined); }}>Zpět</Button>
          </form>
        ) : (
          <Button
            aria-describedby={popisId}
            variant={naleh ? 'danger' : 'primary'}
            size="lg"
            loading={busy}
            icon={<Potvrdit className="h-5 w-5" />}
            className="min-h-14 w-full text-lg sm:w-auto sm:min-w-[16rem] coarse:min-h-16"
            onClick={() => { if (prilisBrzy()) return; if (zamceno) setOveruji(true); else void jit(); }}
          >
            {mimoNavstevu(u) ? 'Přebírám' : 'Jdu tam'}
          </Button>
        )}
        {zamceno && !overuji ? <p className="mt-2 text-text-muted">Obrazovka je zamčená. {mimoNavstevu(u) ? 'Převzetí' : '„Jdu tam“'} potvrdíte {jePin ? 'PINem' : 'heslem'}.</p> : null}
      </div>
    </article>
  );
}

/** Při čtení kódu je obrazovka otočená k rodině. Zobrazit podrobnosti a převzít volání jsou dvě různé akce. */
function ZpetProPersonal({ ukoncit, velke }: { ukoncit: () => void; velke?: boolean }) {
  const [chraneno, nastavit] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => nastavit(false), 800);
    return () => clearTimeout(t);
  }, []);
  return (
    <Button size={velke ? 'lg' : 'md'} variant="primary" disabled={chraneno} onClick={ukoncit}
      className={velke ? 'min-h-14 text-lg' : undefined}>
      {velke ? 'Zobrazit přivolání' : 'Zobrazit pro personál'}
    </Button>
  );
}

/**
 * Přivolání sestry přes celou obrazovku. Zůstane, dokud na každé přivolání někdo neklikne „Jdu tam“; zvuk hraje celou dobu
 * a nejde ztlumit. Leží mimo kontejner #aplikace i mimo okna, takže ho nic nezakryje ani nezablokuje. Běží i na zamčené obrazovce.
 */
export function PrivolaniOverlay() {
  const { privolani, zvuk } = useAlerts();
  const ukoncitPredani = useUkoncitPredaniKodu();
  const zive = useLive();
  const koren = useRef<HTMLDivElement>(null);
  const otevreno = privolani.length > 0;
  const naleh = privolani.some((u) => u.uroven === 'nalehave' || u.eskalovano);
  const eskalace = privolani.some((u) => u.eskalovano);

  // Stránka pod přivoláním se nedá ovládat (ani klávesnicí); fokus zůstává uvnitř
  useEffect(() => {
    if (!otevreno) return;
    const uvolnit = blokovatAplikaci();
    // React nepředá autoFocus na nadpis. První fokus nesmí potvrdit přivolání klávesou Enter.
    koren.current?.querySelector<HTMLElement>('[data-prvni]')?.focus();
    const hlidatFokus = (e: FocusEvent) => {
      const el = koren.current;
      if (!el || (e.target instanceof Node && el.contains(e.target))) return;
      // na dialog, ne na první tlačítko: zbloudilý Enter nesmí stisknout „Jdu tam“
      el.focus();
    };
    const tab = (e: KeyboardEvent) => {
      const el = koren.current;
      if (e.key !== 'Tab' || !el) return;
      const prvky = [...el.querySelectorAll<HTMLElement>(FOKUSOVATELNE)];
      if (prvky.length === 0) return;
      const prvni = prvky[0];
      const posledni = prvky[prvky.length - 1];
      if (e.shiftKey && document.activeElement === prvni) {
        e.preventDefault();
        posledni.focus();
      } else if (!e.shiftKey && document.activeElement === posledni) {
        e.preventDefault();
        prvni.focus();
      }
    };
    document.addEventListener('focusin', hlidatFokus);
    document.addEventListener('keydown', tab, true);
    return () => {
      document.removeEventListener('focusin', hlidatFokus);
      document.removeEventListener('keydown', tab, true);
      uvolnit();
    };
  }, [otevreno, ukoncitPredani]);

  if (!otevreno) return null;

  return (
    <div
      ref={koren}
      tabIndex={-1}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="privolani-nadpis"
      className={cn('fixed inset-0 z-[80] flex flex-col overflow-y-auto', naleh ? 'bg-danger text-danger-fg' : 'bg-bg text-text', eskalace && 'privolani-eskalace')}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-3 py-4 sm:justify-center sm:px-6 sm:py-6">
        <div className="flex items-center gap-3">
          <BellRing className="h-7 w-7 shrink-0" aria-hidden />
          <h1 id="privolani-nadpis" className="text-2xl font-semibold">
            {privolani.some(mimoNavstevu) ? `Čeká na převzetí (${privolani.length})` : privolani.length === 1 ? 'Medvídek volá sestru' : `Medvídci volají sestru (${privolani.length})`}
          </h1>
        </div>
        {vypadek(zive) && <p role="alert" className="font-semibold">Poslední známý stav. {BEZ_SPOJENI}</p>}
        {ukoncitPredani ? (
          <section className="flex flex-col gap-3 rounded-lg bg-surface-1 p-4 text-text sm:p-6">
            <h2 tabIndex={-1} data-prvni className="text-xl">
              {naleh ? 'Naléhavé přivolání' : 'Čeká přivolání'}
            </h2>
            <p>Otočte obrazovku zpět k personálu. Zobrazením podrobností skryjete kód pro rodiče.</p>
            <ZpetProPersonal velke ukoncit={ukoncitPredani} />
          </section>
        ) : privolani.map((u, i) => (
          <KartaPrivolani key={`${u.id}:${mimoNavstevu(u)}`} u={u} prvni={i === 0} />
        ))}
        {zvuk !== 'pripraven' ? (
          <p role="status" className={cn('flex items-center gap-2 font-medium', naleh && 'text-danger-fg')}>
            <VolumeX className="h-5 w-5 shrink-0" aria-hidden />
            {zvuk === 'nepodporovano' ? BEZ_ZVUKU : 'Zvuk je pozastavený. Klepnutím na obrazovku ho zkuste zapnout.'}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ „Jde: Novotná, 10:42“ */

interface VyreseniProps {
  /** Přesná položka, u které obsluha zvolila „Vyřešeno“. */
  u: Upozorneni;
  aktualni?: Upozorneni | null;
  onClose: () => void;
}

export function VyreseniDialog({ u, ...props }: Omit<VyreseniProps, 'u'> & { u: Upozorneni | null }) {
  const { zamceno, revizePohledu } = useUcet();
  return u && !zamceno && revizePohledu
    ? <PotvrzeniVyreseni key={JSON.stringify([revizePohledu, u.id, u.revize_vyreseni])} u={u} {...props} />
    : null;
}

function PotvrzeniVyreseni({ u, aktualni = u, onClose }: VyreseniProps) {
  const { vyresit, privolani } = useAlerts();
  const { revizePohledu } = useUcet();
  const zive = useLive();
  const [poznamka, setPoznamka] = useState('');
  const [zastaveno, setZastaveno] = useState(false);
  const reakce = useReakce(u.id, 'vyreseno', u.revize_vyreseni);
  const chyba = reakce?.ceka === false ? reakce.chyba : undefined;
  const zmena = zastaveno || chyba === ZMENA_UPOZORNENI || !stejnaRevize(u, aktualni ?? undefined)
    || !odpovidaVyreseni(u, revizePohledu, zive);
  const busy = !!reakce?.ceka;
  const zavrit = useRef<HTMLButtonElement>(null);
  const aktivni = useRef(false);
  const zakryto = privolani.length > 0;

  // Ani návrat ke starému znění neobnoví poznámku. Přivolání má přednost před fokusem okna.
  useLayoutEffect(() => {
    aktivni.current = !zmena && !zakryto;
    if (zmena) {
      setZastaveno(true);
      setPoznamka('');
      if (!zakryto && !zavrit.current?.closest('[inert]')) zavrit.current?.focus();
    }
    return () => { aktivni.current = false; };
  }, [zmena, zakryto]);

  async function potvrdit() {
    if (!aktivni.current || busy || zmena) return;
    if (await vyresit(u, poznamka) && aktivni.current) onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={zmena ? 'Zkontrolujte upozornění' : u.domov ? 'Vyřešit upozornění z domova'
        : jePrivolani(u) ? 'Vyřešit přivolání' : 'Vyřešit upozornění'}
      description={zmena ? undefined : popisMedvidka(u)}
      size="sm"
      footer={
        <>
          <Button ref={zavrit} onClick={onClose}>{zmena ? 'Zavřít' : 'Zrušit'}</Button>
          {!zmena && (
            <Button variant="primary" loading={busy} icon={<Check className="h-4 w-4" />} onClick={() => void potvrdit()}>Vyřešeno</Button>
          )}
        </>
      }
    >
      {zmena ? (
        <p role="alert" className="font-medium text-warn-ink">{ZMENA_UPOZORNENI}</p>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void potvrdit(); }}>
          {!u.predchozi && <p className="font-semibold [overflow-wrap:anywhere]">{textUpozorneni(u)}</p>}
          {chyba && <p role="alert" className="font-medium text-danger-ink">{chyba}</p>}
          <Field label="Poznámka" help="Nepovinná poznámka se uloží k upozornění.">
            <TextInput readOnly={busy} value={poznamka} onChange={(e) => setPoznamka(e.target.value)} maxLength={300} autoFocus autoComplete="off" />
          </Field>
        </form>
      )}
    </Dialog>
  );
}

/**
 * Pruh nad celou aplikací, dokud někdo ze sester jde k dítěti: ostatní vidí, že se o přivolání ví.
 * Po návratu sestra klikne „Vyřešeno“. Výšku zveřejňuje jako --banner-h (okna a panely začínají pod ním).
 */
export function PrubehPrivolani() {
  const { probihajici, prosby } = useAlerts();
  const ukoncitPredani = useUkoncitPredaniKodu();
  const { zamceno } = useUcet();
  const { snapshot } = useLive();
  const koren = useRef<HTMLDivElement>(null);
  const [vyresit, setVyresit] = useState<Upozorneni | null>(null);
  const vybrane = !zamceno && vyresit
    ? probihajici.find((u) => u.id === vyresit.id) ?? prosby.find((u) => u.id === vyresit.id)
    : undefined;
  useEffect(() => {
    if (!vybrane || ukoncitPredani) setVyresit(null);
  }, [vybrane, ukoncitPredani]);
  const prazdny = probihajici.length === 0 && prosby.length === 0;

  useEffect(() => {
    const el = koren.current;
    const nastav = (v: number) => document.documentElement.style.setProperty('--banner-h', `${v}px`);
    if (!el) {
      nastav(0);
      return;
    }
    nastav(el.offsetHeight);
    const ro = new ResizeObserver(() => nastav(el.offsetHeight));
    ro.observe(el);
    return () => {
      ro.disconnect();
      nastav(0);
    };
  }, [prazdny]);

  if (prazdny) return null;

  const nove = prosby.filter((u) => u.stav === 'nove').length;
  return (
    <>
      {/* Průsvitné stavové barvy karet potřebují neprůhledný podklad nad obsahem stránky. */}
      <div ref={koren} data-prubeh-privolani className="sticky top-0 z-40 bg-surface-1 max-md:max-h-[32dvh] max-md:overflow-y-auto max-md:overscroll-contain">
        {ukoncitPredani ? (
          <div className={cn('flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2',
            nove ? 'border-warn bg-warn/15' : 'border-border bg-surface-2')}>
            <p role={nove ? 'alert' : 'status'} className="font-medium">
              {nove === 1 ? 'Nová prosba' : nove ? 'Nové prosby (' + nove + ')' : 'Řeší se (' + (prosby.length + probihajici.length) + ')'}
            </p>
            <ZpetProPersonal ukoncit={ukoncitPredani} />
          </div>
        ) : <>
          {prosby.map((u) => (
            <ProsbaKarta key={klicAkce(u)} u={u} zarizeni={mimoNavstevu(u) ? undefined : snapshot?.zarizeni.find((d) => d.id === u.zarizeni)} onVyresit={() => setVyresit(u)} />
          ))}
          <div role="status">
            {probihajici.map((u) => {
              const zarizeni = zamceno || mimoNavstevu(u) ? null : snapshot?.zarizeni.find((d) => d.id === u.zarizeni);
              const Ikona = mimoNavstevu(u) ? Hand : DoorOpen;
              return (
                <div key={u.id} className="border-b border-ok/30 bg-ok/15 text-ok-ink">
                  <div className="mx-auto flex max-w-page flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
                    <Ikona className="hidden h-5 w-5 shrink-0 sm:block" aria-hidden />
                    <p className="min-w-0 flex-1 basis-72 break-words">
                      <strong>{mimoNavstevu(u) ? 'Převzal/a' : 'Jde'}: {u.jde_kdo ?? u.prevzal ?? 'někdo ze sester'}{u.jde_cas ? `, ${jenCas(u.jde_cas).slice(0, 5)}` : ''}.</strong>{' '}
                      {u.domov ? `${textUpozorneni(u)} – ${popisMedvidka(u)}` : u.predchozi ? popisMedvidka(u) : <>{popisMedvidka(u, zarizeni)} volal sestru{zamceno ? '.' : `: ${textUpozorneni(u)}`}</>}
                    </p>
                    {zamceno ? (
                      <span>Po odemknutí obrazovky potvrdíte „Vyřešeno“.</span>
                    ) : (
                      <Button icon={<Check className="h-4 w-4" />} onClick={() => setVyresit(u)} className="border-ok bg-surface-1 text-ok-ink hover:bg-surface-2">
                        Vyřešeno
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>}
      </div>
      {!ukoncitPredani && vybrane && <VyreseniDialog u={vyresit} aktualni={vybrane} onClose={() => setVyresit(null)} />}
    </>
  );
}

/** Ochrana jako u přivolání: tlačítko se nestiskne omylem hned, jak se karta objeví (mezerník, Enter, rychlé kliknutí). */
const OCHRANA_PROSBY_MS = 800;

/**
 * FÁZE 6: „Dítě prosí“ – dítě samo o něco požádalo (deka, pití, maminka). Vzkaz velkým písmem, slova dítěte menším.
 * „Vyřizuji“ = stejné potvrzení jako „Jdu tam“; pak karta zešedne a čeká na „Vyřešeno“.
 */
function ProsbaKarta({ u, zarizeni, onVyresit }: { u: Upozorneni; zarizeni: Device | undefined; onVyresit: () => void }) {
  const { jduTam, vyresit } = useAlerts();
  const vola = jePrivolani(u);
  const ted = useTed();
  const zobrazeno = useRef(Date.now());
  const [busy, setBusy] = useState(false);
  const ceka = u.stav === 'nove';
  // FÁZE 11: krátký text a ikona druhu prosby (deka, pití…); plný popis zůstává menším pod ním
  const vzkaz = textUpozorneni(u);
  const Ikona = ikonaKomponenta(u) ?? HandHelping;
  const kdo = popisMedvidka(u, zarizeni);

  async function vyrizuji() {
    if (busy || Date.now() - zobrazeno.current < OCHRANA_PROSBY_MS) return;
    setBusy(true);
    if (vola) await jduTam(u);
    else await vyresit(u);
    setBusy(false);
  }

  if (!ceka) {
    return (
      <section aria-label={`Dítě prosí: ${vzkaz}`} className="border-b border-border bg-surface-2 text-text-muted">
        <div className="mx-auto flex max-w-page flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <Ikona className="hidden h-5 w-5 shrink-0 sm:block" aria-hidden />
          <p className="min-w-0 flex-1 basis-72 break-words">
            <span className="font-medium text-text">Dítě prosí: {vzkaz}</span>{' '}
            <span>({kdo}). Vyřizuje {u.jde_kdo ?? 'někdo ze sester'}{u.jde_cas ? `, ${jenCas(u.jde_cas).slice(0, 5)}` : ''}.</span>
          </p>
          <Button icon={<Check className="h-4 w-4" />} onClick={onVyresit}>Vyřešeno</Button>
        </div>
      </section>
    );
  }

  return (
    <section role="alert" aria-label={`Dítě prosí: ${vzkaz}`} className="border-b-2 border-warn bg-warn/15 text-text">
      <div className="mx-auto flex max-w-page flex-wrap items-start gap-x-3 gap-y-3 px-4 py-3 sm:items-center sm:gap-x-5 sm:px-6">
        <Ikona className="h-6 w-6 shrink-0 text-warn-ink sm:h-10 sm:w-10" aria-hidden />
        <div className="min-w-0 flex-1 basis-0 sm:basis-80">
          <p className="text-sm font-semibold text-warn-ink">
            Dítě prosí <span aria-hidden="true">·</span> {kdo} <span aria-hidden="true">·</span>{' '}
            <time dateTime={u.cas}>{jenCas(u.cas).slice(0, 5)}</time>{' '}
            {/* odpočet se mění každou sekundu: čtečka by kartu (role alert) předčítala pořád dokola */}
            <span className="font-normal" aria-hidden="true">(před {jakDlouho(u.cas, ted)})</span>
          </p>
          <p className="mt-1 break-words text-2xl font-semibold leading-tight">{vzkaz}</p>
          {u.popis?.trim() && u.popis.trim() !== vzkaz ? <p className="mt-1 break-words text-text-muted">{u.popis.trim()}</p> : null}
        </div>
        <Button variant="primary" size="lg" className="max-sm:w-full" icon={<HandHelping className="h-5 w-5" />} loading={busy} onClick={() => void vyrizuji()}>
          {vola ? 'Vyřizuji' : 'Přečteno'}
        </Button>
      </div>
    </section>
  );
}
