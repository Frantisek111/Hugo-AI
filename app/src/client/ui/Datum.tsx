import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { datumText, posunDne, tydnyMesice, vyberData } from '../lib/termin';
import { Button } from './Button';
import { cn } from './cn';
import { Dialog } from './Dialog';
import { IconButton } from './IconButton';
import { TextInput } from './TextInput';

interface Vlastnosti {
  value: string;
  onChange: (text: string) => void;
  kalendar: string;
  min?: string;
  dnes?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

const privolani = () => document.querySelector('[role="alertdialog"]');

/** Štítek a chybu poskytuje Field. Při psaní zachováme i neúplné a neplatné údaje. */
export function Datum({ value, onChange, kalendar, min, dnes, disabled, autoFocus }: Vlastnosti) {
  const [casOtevreni, nastavitCas] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (disabled) nastavitCas(null);
  }, [disabled]);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <TextInput value={value} onChange={(e) => onChange(e.target.value)}
        autoFocus={autoFocus} disabled={disabled} inputMode="numeric" autoComplete="off" placeholder="DD. MM. RRRR" className="num" />
      <IconButton label={kalendar} icon={<CalendarDays className="h-5 w-5" />} variant="secondary"
        disabled={disabled} aria-haspopup="dialog" aria-expanded={casOtevreni !== null}
        onClick={(e) => {
          if (privolani()) return;
          e.currentTarget.focus();
          nastavitCas(Date.now());
        }} />
      {casOtevreni !== null && !disabled && (
        <Kalendar {...vyberData(value, dnes, min, casOtevreni)} zavrit={() => nastavitCas(null)} onChange={onChange} />
      )}
    </div>
  );
}

const MESICE = ['Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen', 'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec'];
const V_DATU = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince'];
const DNY = ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'];

type Volba = ReturnType<typeof vyberData> & { zavrit: () => void; onChange: (text: string) => void };

function Kalendar({ vybrany, dnesni, minimum, zacatek, zavrit, onChange }: Volba) {
  const nadpis = useId();
  const prepinani = useRef<HTMLDivElement>(null);
  const tlacitko = useRef<HTMLButtonElement>(null);
  const [fokus, nastavit] = useState(zacatek);
  const den = minimum && (!fokus || fokus < minimum) ? minimum : fokus;

  useLayoutEffect(() => {
    // Další Enter na šipce má znovu změnit měsíc, ne rovnou potvrdit datum.
    const cil = document.activeElement;
    if (privolani() || (prepinani.current?.contains(cil) && !cil?.matches(':disabled'))) return;
    tlacitko.current?.focus();
  }, [den?.getTime()]);

  function zvolit(d: Date) {
    if ((minimum && d < minimum) || privolani()) return;
    onChange(datumText(d, true));
    zavrit();
  }

  function posunout(e: KeyboardEvent<HTMLButtonElement>) {
    if (!den || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing || e.defaultPrevented) return;
    const cil = posunDne(den, e.key, e.shiftKey, minimum);
    if (!cil || privolani()) return;
    e.preventDefault();
    nastavit(cil);
  }

  const zrusit = <Button onClick={zavrit}>Zrušit</Button>;
  if (!den) {
    return (
      <Dialog open title="Vyberte datum" onClose={zavrit} size="sm" footer={zrusit}>
        <p>Dnešní datum v Praze nelze ověřit. Zadejte datum ručně.</p>
      </Dialog>
    );
  }

  const mesic = den.getUTCMonth();
  const rok = String(den.getUTCFullYear()).padStart(4, '0');
  const predchozi = posunDne(den, 'PageUp', false, minimum);
  const dalsi = posunDne(den, 'PageDown', false, minimum);

  return (
    <Dialog open title="Vyberte datum" onClose={zavrit} size="sm"
      footer={<>
        <Button className="mr-auto" variant="ghost" disabled={!dnesni || (!!minimum && dnesni < minimum)}
          onClick={() => dnesni && zvolit(dnesni)}>Dnes</Button>
        {zrusit}
      </>}>
      <div className="-mx-3 sm:mx-0">
        <div ref={prepinani} className="mb-2 flex items-center justify-between gap-1">
          <IconButton label="Předchozí měsíc" icon={<ChevronLeft className="h-5 w-5" />}
            disabled={predchozi?.getUTCMonth() === mesic} onClick={() => nastavit(predchozi)} />
          <h3 id={nadpis} aria-live="polite" aria-atomic="true" className="text-center text-base">
            {MESICE[mesic]} {rok}
          </h3>
          <IconButton label="Další měsíc" icon={<ChevronRight className="h-5 w-5" />}
            disabled={dalsi?.getUTCMonth() === mesic} onClick={() => nastavit(dalsi)} />
        </div>
        <table role="grid" aria-labelledby={nadpis} className="num w-full table-fixed text-center">
          <thead>
            <tr>{DNY.map((nazev) => (
              <th key={nazev} scope="col" abbr={nazev} className="border-b border-border pb-2 text-sm font-medium text-text-muted">
                {nazev.slice(0, 2)}
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {tydnyMesice(den).map((tyden, radek) => (
              <tr key={radek}>
                {tyden.map((d, sloupec) => {
                  if (!d) return <td key={sloupec} />;
                  const aktivni = den.getTime() === d.getTime();
                  const nedostupny = !!minimum && d < minimum;
                  const zvoleny = !nedostupny && vybrany?.getTime() === d.getTime();
                  const dnes = dnesni?.getTime() === d.getTime();
                  return (
                    <td key={sloupec} aria-selected={zvoleny} className="p-0">
                      <button type="button" ref={aktivni ? tlacitko : undefined} tabIndex={aktivni ? 0 : -1}
                        aria-label={d.getUTCDate() + '. ' + V_DATU[mesic] + ' ' + rok} aria-current={dnes ? 'date' : undefined}
                        disabled={nedostupny} onKeyDown={posunout} onClick={() => zvolit(d)}
                        className={cn(
                          'w-full rounded border min-h-9 coarse:min-h-11 focus-visible:relative focus-visible:z-10 disabled:opacity-50',
                          dnes ? 'border-accent font-semibold' : 'border-transparent',
                          zvoleny ? 'bg-accent font-semibold text-accent-fg' : 'enabled:hover:bg-accent-soft',
                        )}>
                        {d.getUTCDate()}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}
