/** Předávací list jednoho dítěte: vlevo co se dnes dělo, vpravo důležité momenty. */
import { useId } from 'react';
import { useRole } from '../../hooks/useRole';
import { Link } from 'react-router-dom';
import { CloudRain, KeyRound, Leaf, MessageSquareText, RefreshCw, Smile, Waves, type LucideIcon } from 'lucide-react';
import type { DnesKarta, SouhrnDne } from '@shared/udalosti';
import { Badge, Button, Card, cn, TONE_SOFT, type Tone } from '../../ui';
import { BUTTON_SIZE, BUTTON_VARIANT } from '../../ui/Button';
import { cestaDoPrepisu, jeChybaKlice, kratkyCas, neprevzateNalehave, popisDitete, slozMomenty } from './model';
import { Momenty } from './Momenty';

/* Klidné tóny – červená patří jen naléhavým upozorněním. */
const NALADA: Record<SouhrnDne['nalada'], { ton: Tone; Ikona: LucideIcon; popis: string }> = {
  'klidná': { ton: 'ok', Ikona: Leaf, popis: 'Klidná nálada' },
  'veselá': { ton: 'accent', Ikona: Smile, popis: 'Veselá nálada' },
  'nervózní': { ton: 'info', Ikona: Waves, popis: 'Nervózní nálada' },
  'vystrašená': { ton: 'warn', Ikona: CloudRain, popis: 'Vystrašená nálada' },
};

const odkazTlacitko = cn(
  'inline-flex items-center justify-center gap-2 rounded font-semibold transition-colors duration-150',
  BUTTON_SIZE.md,
);

function Stitky({ nadpis, polozky, ton, prazdne }: { nadpis: string; polozky: string[]; ton: Tone; prazdne: string }) {
  return (
    <div>
      <h3 className="font-sans text-sm font-semibold tracking-normal text-text-muted">{nadpis}</h3>
      {polozky.length === 0 ? (
        <p className="mt-1.5 text-sm text-text-muted">{prazdne}</p>
      ) : (
        <ul className="mt-1.5 flex flex-wrap gap-2">
          {polozky.map((p, i) => (
            <li key={`${i}-${p}`} className="min-w-0">
              <Badge tone={ton} className="max-w-full break-words py-1.5 font-medium leading-snug">
                {p}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Nehybná kostra místo textu, který se teprve píše (bez třpytu a pulzování). */
function Kostra() {
  return (
    <div role="status" className="flex flex-col gap-3">
      <p className="text-text-muted">Připravuji souhrn rozhovorů. Chvíli to potrvá.</p>
      <div aria-hidden className="flex flex-col gap-2.5">
        <div className="h-4 w-full rounded-sm bg-surface-3" />
        <div className="h-4 w-11/12 rounded-sm bg-surface-3" />
        <div className="h-4 w-3/5 rounded-sm bg-surface-3" />
      </div>
      <div aria-hidden className="mt-2 flex gap-2">
        <div className="h-7 w-28 rounded-sm bg-surface-2" />
        <div className="h-7 w-20 rounded-sm bg-surface-2" />
      </div>
    </div>
  );
}

function BezKlice() {
  const { spravce } = useRole();
  return (
    <div className={cn('flex flex-col items-start gap-3 rounded border p-4', TONE_SOFT.warn)}>
      <p className="flex items-center gap-2 font-semibold">
        <KeyRound className="h-5 w-5 shrink-0" aria-hidden />
        Chybí klíč pro vytváření souhrnů
      </p>
      <p className="text-[0.95rem] text-text">
        {spravce
          ? 'V obecném nastavení v části „Klíče a hesla“ doplňte klíč Anthropic. Poté zkuste souhrn vytvořit znovu.'
          : 'Požádejte správce o nastavení klíče Anthropic.'} Přepis rozhovoru a upozornění zůstávají dostupné.
      </p>
      {spravce ? <Link to="/nastaveni" className={cn(odkazTlacitko, BUTTON_VARIANT.secondary)}>
        Otevřít nastavení
      </Link> : null}
    </div>
  );
}

export interface DiteKartaProps {
  karta: DnesKarta;
  bezKlice: boolean;
  /** právě běží přegenerování spuštěné z této obrazovky */
  generujiTady: boolean;
  /** chyba posledního pokusu z této obrazovky; chyba ze serveru je v karta.chyba */
  chyba?: string;
  onPregenerovat: () => void;
}

export function DiteKarta({ karta, bezKlice: klicChybiVNastaveni, generujiTady, chyba: chybaTady, onPregenerovat }: DiteKartaProps) {
  const nadpisId = useId();
  const { souhrn } = karta;
  const generuje = generujiTady || karta.generuje_se;
  // dokud se generuje, stará chyba už neplatí
  const chyba = generuje ? undefined : (chybaTady ?? karta.chyba);
  const bezKlice = !generuje && (chyba ? jeChybaKlice(chyba) : klicChybiVNastaveni);
  const momenty = slozMomenty(souhrn, karta.upozorneni);
  const horiPocet = neprevzateNalehave(karta).length;
  const jmeno = karta.dite.jmeno.trim() || 'Dítě beze jména';
  const nalada = souhrn ? NALADA[souhrn.nalada] : undefined;
  const misto = [karta.oddeleni, karta.umisteni].filter(Boolean).join(', ');

  return (
    <Card as="article" aria-labelledby={nadpisId} aria-busy={generuje || undefined} padding="none" className={cn(horiPocet > 0 && 'border-danger')}>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 id={nadpisId} className="min-w-0 break-words text-2xl">{jmeno}</h2>
            {nalada ? (
              <Badge tone={nalada.ton} icon={<nalada.Ikona className="h-4 w-4" />}>
                {nalada.popis}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1">{popisDitete(karta.dite)}</p>
        </div>
        <div className="min-w-0 sm:text-right">
          <p className="break-words font-semibold">{karta.nazev}</p>
          {misto ? <p className="break-words text-sm text-text-muted">{misto}</p> : null}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-x-8 gap-y-6 px-5 py-5 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          {chyba && !bezKlice ? (
            <div role="alert" className="rounded border border-danger/35 bg-danger/10 px-4 py-3 text-[0.95rem] text-danger-ink">
              <p className="font-semibold">{souhrn ? 'Nový souhrn se nepovedlo vytvořit.' : 'Souhrn se nepovedlo vytvořit.'}</p>
              <p className="text-text">{souhrn ? 'Zobrazuje se předchozí souhrn. ' : ''}Ověřte údaje v přepisu a zkuste to znovu.</p>
            </div>
          ) : null}
          {bezKlice && (!souhrn || chyba) ? <BezKlice /> : null}

          {souhrn ? (
            <>
              {generuje ? (
                <p role="status" className="rounded bg-surface-2 px-4 py-2.5 text-sm">
                  Připravuji nový souhrn. Zatím vidíte ten předchozí.
                </p>
              ) : null}
              <p className="max-w-[65ch] break-words text-lg leading-relaxed">{souhrn.souhrn}</p>
              <Stitky nadpis="Co pomohlo" polozky={souhrn.co_pomohlo} ton="ok" prazdne="Zatím nic výrazného." />
              <Stitky nadpis="O čem si povídali" polozky={souhrn.temata} ton="neutral" prazdne="Žádná témata." />
              {souhrn.doporuceni_pro_personal ? (
                <div className="rounded bg-surface-2 px-4 py-3">
                  <h3 className="font-sans text-sm font-semibold tracking-normal text-text-muted">Doporučení pro personál</h3>
                  <p className="mt-1 max-w-[65ch] break-words">{souhrn.doporuceni_pro_personal}</p>
                </div>
              ) : null}
            </>
          ) : generuje ? (
            <Kostra />
          ) : bezKlice || chyba ? null : (
            <div>
              <p className="font-semibold">Souhrn zatím není.</p>
              <p className="mt-1 max-w-[60ch] text-text-muted">
                {karta.repliky > 0
                  ? 'Po skončení rozhovoru se souhrn vytvoří automaticky. Můžete ho vytvořit i nyní.'
                  : 'Souhrn se vytvoří po prvním dnešním rozhovoru.'}
              </p>
            </div>
          )}
        </div>

        <section aria-label={`Důležité momenty: ${jmeno}`} className="min-w-0">
          <h3 className="mb-3 text-lg">Důležité momenty</h3>
          {momenty.length > 0 ? (
            <Momenty momenty={momenty} zarizeni={karta.zarizeni} />
          ) : (
            <p className="text-text-muted">
              {souhrn ? 'Souhrn neuvádí žádné důležité momenty.' : 'Žádné upozornění zatím nepřišlo.'}
            </p>
          )}
        </section>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border px-5 py-3 sm:px-6">
        <p className="min-w-0 max-w-[60ch] text-sm text-text-muted">
          {souhrn
            ? `Souhrn z ${kratkyCas(souhrn.vygenerovano)} napsala umělá inteligence a může se mýlit. Důležité věci si ověřte v přepisu.`
            : 'Přesná slova dítěte najdete v přepisu.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link to={cestaDoPrepisu(karta.zarizeni)} className={cn(odkazTlacitko, BUTTON_VARIANT.ghost)}>
            <MessageSquareText className="h-4 w-4" aria-hidden />
            Celý přepis
            <span className="sr-only">: {jmeno}</span>
          </Link>
          <Button
            icon={<RefreshCw className="h-4 w-4" aria-hidden />}
            loading={generuje}
            // bez jediné repliky není z čeho psát
            disabled={!souhrn && karta.repliky === 0}
            onClick={onPregenerovat}
          >
            {souhrn ? 'Vytvořit souhrn znovu' : 'Vytvořit souhrn'}
            <span className="sr-only">: {jmeno}</span>
          </Button>
        </div>
      </footer>
    </Card>
  );
}
