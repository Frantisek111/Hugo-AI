import { datumCas } from '../../lib/format';
import { Button, Dialog } from '../../ui';
import type { KontrolaRad } from './uceniModel';

interface Props {
  kontrola: KontrolaRad;
  zpet: () => void;
  potvrdit: (kontrola: KontrolaRad) => void;
}

/** Zobrazený text a původní revize patří k sobě po celou dobu kontroly. */
export function PotvrditRady({ kontrola, zpet, potvrdit }: Props) {
  const odvolat = kontrola.druh === 'odvolat';
  const verze = kontrola.stav.schvaleno;
  return (
    <Dialog
      open
      size="lg"
      title={odvolat ? 'Odvolat všechny rady?' : 'Schválit rady pro medvídky?'}
      description={odvolat
        ? 'Centrum odvolá celou schválenou verzi a požádá medvídky v nemocnici o odstranění těchto rad.'
        : 'Centrum uloží tuto verzi a požádá medvídky v nemocnici, aby používali přesně tyto rady.'}
      onClose={zpet}
      footer={
        <>
          <Button autoFocus onClick={zpet} className="w-full sm:w-auto">Zpět k návrhu</Button>
          <Button variant={odvolat ? 'danger' : 'primary'} onClick={() => potvrdit(kontrola)} className="w-full sm:w-auto">
            {odvolat ? 'Odvolat všechny rady' : 'Schválit a poslat'}
          </Button>
        </>
      }
    >
      {odvolat && verze ? (
        <p className="num font-medium">Verze {verze.cislo} · <time dateTime={verze.cas}>{datumCas(verze.cas)}</time></p>
      ) : null}
      <pre
        tabIndex={0}
        role="region"
        aria-label={odvolat ? 'Rady k odvolání' : 'Rady ke schválení'}
        className="max-h-[40dvh] min-w-0 overflow-y-auto whitespace-pre-wrap rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed [overflow-wrap:anywhere]"
      >{kontrola.text}</pre>
      <p className="text-sm text-text-muted">
        Centrum žádost zopakuje při každém připojení. Medvídci přijetí nepotvrzují.
      </p>
    </Dialog>
  );
}
