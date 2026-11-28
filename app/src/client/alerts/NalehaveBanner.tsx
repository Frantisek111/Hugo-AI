import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Check, Volume2, VolumeX, X } from 'lucide-react';
import type { Upozorneni } from '@shared/udalosti';
import { ulozeneJmeno } from '../ui/PinGate';
import { Button, TextInput, cn } from '../ui';
import { jenCas, relativniCas } from '../lib/format';
import { popisNeboNahrada, useAlerts } from './AlertsProvider';
import { useZtlumeni } from './ztlumeni';

/** Nejvýš tolik zařízení se ukáže naráz, aby pruh nezabral obrazovku; zbytek je v odkazu. */
const MAX_ZARIZENI = 2;

interface Skupina {
  zarizeni: string;
  /** nejnovější první */
  upozorneni: Upozorneni[];
}

function seskupit(l: Upozorneni[]): Skupina[] {
  const mapa = new Map<string, Upozorneni[]>();
  for (const u of l) mapa.set(u.zarizeni, [...(mapa.get(u.zarizeni) ?? []), u]);
  return [...mapa.entries()]
    .map(([zarizeni, upozorneni]) => ({ zarizeni, upozorneni: [...upozorneni].sort((a, b) => b.cas.localeCompare(a.cas)) }))
    .sort((a, b) => b.upozorneni[0].cas.localeCompare(a.upozorneni[0].cas));
}

function RadekNalehave({ skupina }: { skupina: Skupina }) {
  const { prevzit } = useAlerts();
  const [nejnovejsi, ...dalsi] = skupina.upozorneni;
  const eskalovano = skupina.upozorneni.some((u) => u.eskalovano);
  const [jmeno, setJmeno] = useState(ulozeneJmeno);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState(false);

  async function potvrdit() {
    if (!jmeno.trim()) {
      setChyba(true);
      return;
    }
    setChyba(false);
    setBusy(true);
    // jedno „Převzato“ převezme všechna upozornění tohoto medvídka; první převzetí případně vyžádá PIN
    for (const u of skupina.upozorneni) {
      if (!(await prevzit(u, jmeno.trim()))) break;
    }
    setBusy(false);
  }

  return (
    <div role="alert" className={cn('bg-danger text-danger-fg', eskalovano && 'alert-eskalace')}>
      <div className="mx-auto flex max-w-page flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
        <BellRing className="hidden h-5 w-5 shrink-0 sm:block" aria-hidden />
        <div className="min-w-0 flex-1 basis-72">
          <p className="break-words font-medium">
            {eskalovano ? 'Naléhavé, čeká příliš dlouho: ' : 'Naléhavé: '}
            {nejnovejsi.nazev_zarizeni}
            {nejnovejsi.umisteni ? `, ${nejnovejsi.umisteni}` : ''}
            <span className="num ml-2 font-normal">
              {jenCas(nejnovejsi.cas)} ({relativniCas(nejnovejsi.cas)})
            </span>
            {dalsi.length > 0 ? (
              <>
                {' '}
                <Link to="/upozorneni" className="whitespace-nowrap font-medium underline underline-offset-2">
                  další {dalsi.length} upozornění
                </Link>
              </>
            ) : null}
          </p>
          <p className="line-clamp-1 text-[0.95em]">
            {nejnovejsi.citace ? `„${nejnovejsi.citace}“` : popisNeboNahrada(nejnovejsi)}
          </p>
        </div>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void potvrdit();
          }}
        >
          <label htmlFor={`jmeno-${skupina.zarizeni}`} className="sr-only">Vaše jméno, převzetí podepíše</label>
          <TextInput
            id={`jmeno-${skupina.zarizeni}`}
            value={jmeno}
            onChange={(e) => setJmeno(e.target.value)}
            invalid={chyba}
            maxLength={60}
            autoComplete="name"
            placeholder="Vaše jméno"
            aria-describedby={chyba ? `jmeno-chyba-${skupina.zarizeni}` : undefined}
            className="w-40 border-danger-fg"
          />
          <Button type="submit" loading={busy} icon={<Check className="h-4 w-4" />} className="border-danger-fg bg-surface-1 text-danger-ink hover:bg-surface-2">
            Převzato{dalsi.length > 0 ? ` (${skupina.upozorneni.length})` : ''}
          </Button>
          {chyba ? <span id={`jmeno-chyba-${skupina.zarizeni}`} role="alert" className="basis-full text-sm font-medium">Zadejte své jméno.</span> : null}
        </form>
      </div>
    </div>
  );
}

/**
 * Pruh přes celou šířku na každé obrazovce: červený u nepřevzatých (jeden řádek na medvídka, nejnovější
 * upozornění a odkaz na ostatní), klidný zelený po převzetí. Leží mimo kontejner #aplikace, takže zůstává
 * stisknutelný i při otevřeném okně nebo bočním panelu. Výšku zveřejňuje jako --banner-h.
 */
export function NalehaveBanner() {
  const { nalehave, prevzata, skryt, zvuk, zvukZapnut } = useAlerts();
  const zt = useZtlumeni();
  const koren = useRef<HTMLDivElement>(null);
  const skupiny = useMemo(() => seskupit(nalehave), [nalehave]);
  const viditelne = skupiny.slice(0, MAX_ZARIZENI);
  const skryte = skupiny.slice(MAX_ZARIZENI).reduce((n, s) => n + s.upozorneni.length, 0);
  const prazdny = nalehave.length === 0 && prevzata.length === 0;

  // Okna a panely začínají pod pruhem: potřebují znát jeho výšku.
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

  return (
    <div ref={koren} className="sticky top-0 z-40">
      {viditelne.map((s) => (
        <RadekNalehave key={s.zarizeni} skupina={s} />
      ))}
      {skryte > 0 ? (
        <div className="bg-danger text-danger-fg" role="status">
          <div className="mx-auto max-w-page px-4 py-1.5 sm:px-6">
            <Link to="/upozorneni" className="font-medium underline underline-offset-2">Dalších {skryte} naléhavých upozornění u jiných medvídků</Link>
          </div>
        </div>
      ) : null}
      {nalehave.length > 0 && zvukZapnut ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-border bg-surface-1 px-4 py-1 text-sm text-text-muted sm:px-6" role="status">
          {zt.ztlumeno ? (
            <>
              <VolumeX className="h-4 w-4 shrink-0" aria-hidden />
              <span className="font-medium text-text">Zvuk ztlumen do {zt.text}</span>
              <span>Při eskalaci zazní i tak.</span>
              <Button variant="ghost" icon={<Volume2 className="h-4 w-4" />} onClick={zt.zapnout} className="ml-auto !min-h-8">Zapnout</Button>
            </>
          ) : zvuk === 'zablokovano' ? (
            <>
              <VolumeX className="h-4 w-4 shrink-0" aria-hidden />
              <span>Zvuk upozornění je zatím ztlumený prohlížečem. Klikněte kamkoli do stránky a zapne se.</span>
              <Button variant="ghost" icon={<VolumeX className="h-4 w-4" />} onClick={() => zt.ztlumit()} className="ml-auto !min-h-8">Ztlumit na 15 min</Button>
            </>
          ) : (
            <>
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden />
              <span>Zvuk upozornění hraje, dokud není upozornění převzato.</span>
              <Button variant="ghost" icon={<VolumeX className="h-4 w-4" />} onClick={() => zt.ztlumit()} className="ml-auto !min-h-8">Ztlumit na 15 min</Button>
            </>
          )}
        </div>
      ) : null}
      {prevzata.slice(0, 2).map((u) => (
        <div key={u.id} role="status" className="border-b border-ok/30 bg-ok/15 text-ok-ink">
          <div className="mx-auto flex max-w-page items-center gap-3 px-4 py-1 sm:px-6">
            <Check className="h-4 w-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 truncate">
              Upozornění z {u.nazev_zarizeni}
              {u.umisteni ? `, ${u.umisteni}` : ''} převzal(a) <strong>{u.prevzal}</strong>
              {u.prevzato_cas ? ` v ${jenCas(u.prevzato_cas)}` : ''}.
            </p>
            <button
              type="button"
              aria-label="Skrýt potvrzení"
              onClick={() => skryt(u.id)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded hover:bg-ok/15 coarse:h-11 coarse:w-11"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
