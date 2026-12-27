import { useId, useRef } from 'react';
import { CalendarPlus } from 'lucide-react';
import { datumOddeleni, type moznostiTerminu } from '../../lib/termin';
import { Button, Field, TextInput } from '../../ui';
import { Datum } from '../../ui/Datum';

export type ZadaniTerminu = {
  datum: string;
  cas: string;
  poradi?: 'prvni' | 'druhy';
};

interface Vlastnosti {
  zadani: ZadaniTerminu | null;
  moznosti: ReturnType<typeof moznostiTerminu>;
  iso?: string;
  chyba?: string;
  disabled: boolean;
  onChange: (zadani: ZadaniTerminu | null) => void;
}

function popis(iso: string) {
  return new Date(iso).toLocaleString('cs-CZ', {
    timeZone: 'Europe/Prague', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
}

export function TerminNavstevy({ zadani, moznosti, iso, chyba, disabled, onChange }: Vlastnosti) {
  const id = useId();
  const cas = useRef<HTMLInputElement>(null);
  const opakovani = moznosti.typ === 'dva';
  const chybaPole = moznosti.typ === 'bez' ? 'datum' : moznosti.typ === 'chyba' ? moznosti.pole
    : opakovani && !zadani?.poradi ? 'poradi' : 'cas';

  function zvolitDen(posun: 0 | 1) {
    onChange({ datum: datumOddeleni(Date.now(), posun), cas: zadani?.cas ?? '' });
    cas.current?.focus();
  }

  return (
    <div className="min-w-0 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          aria-expanded={Boolean(zadani)} aria-controls={id} disabled={disabled}
          icon={zadani ? undefined : <CalendarPlus className="h-4 w-4" aria-hidden />}
          variant={zadani ? 'ghost' : 'secondary'}
          onClick={() => onChange(zadani ? null : { datum: '', cas: '' })}
        >{zadani ? 'Odebrat termín' : 'Přidat termín'}</Button>
        {zadani && <div className="flex gap-2">
          <Button disabled={disabled} onClick={() => zvolitDen(0)}>Dnes</Button>
          <Button disabled={disabled} onClick={() => zvolitDen(1)}>Zítra</Button>
        </div>}
      </div>
      <div id={id} hidden={!zadani}>
        {zadani && <div className="mt-3 grid gap-3">
          <div className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <Field label="Datum" error={chybaPole === 'datum' ? chyba : undefined} className="min-w-0">
              <Datum autoFocus kalendar="Kalendář návštěvy" disabled={disabled}
                value={zadani.datum} onChange={(datum) => onChange({ datum, cas: zadani.cas })} />
            </Field>
            <Field label="Čas v Česku" error={chybaPole === 'cas' ? chyba : undefined} className="min-w-0">
              <TextInput ref={cas} inputMode="numeric" autoComplete="off" placeholder="09:30" className="num" disabled={disabled}
                value={zadani.cas} onChange={(e) => onChange({ datum: zadani.datum, cas: e.target.value })} />
            </Field>
          </div>
          {opakovani && (
            <fieldset className="min-w-0" disabled={disabled}>
              <legend className="font-medium">Tento čas nastane dvakrát. Který platí?</legend>
              {(['prvni', 'druhy'] as const).map((poradi) => (
                <label key={poradi} className="flex min-h-11 cursor-pointer items-center gap-2">
                  <input type="radio" name={id} value={poradi} className="h-5 w-5 accent-accent"
                    checked={zadani.poradi === poradi} onChange={() => onChange({ ...zadani, poradi })}
                    aria-invalid={Boolean(chyba && chybaPole === 'poradi') || undefined}
                    aria-describedby={chyba && chybaPole === 'poradi' ? id + '-chyba' : undefined} />
                  {poradi === 'prvni' ? 'Poprvé – letní čas' : 'Podruhé – zimní čas'}
                </label>
              ))}
              {chyba && chybaPole === 'poradi' && <p id={id + '-chyba'} role="alert" className="text-sm font-medium text-danger-ink">{chyba}</p>}
            </fieldset>
          )}
          <p role="status" className="text-sm text-text-muted empty:hidden">
            {iso ? <time dateTime={iso}>{popis(iso)}{zadani.poradi === 'prvni' ? ' · letní čas' : zadani.poradi === 'druhy' ? ' · zimní čas' : ''}</time>
              : !chyba && !opakovani ? 'Můžete psát i bez oddělovačů, například 06052027 a 0930.' : null}
          </p>
        </div>}
      </div>
    </div>
  );
}
