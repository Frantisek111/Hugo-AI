import { useId, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { Button, Field, TextInput } from '../ui';
import type { HledaniDitete } from './usePacienti';

/** Řízené pole uvnitř dalšího formuláře. Enter vždy jen hledá. Nikdy automaticky nevybere dítě. */
export function VyhledatDite({ hledani: h, zrusitVyber, zpet = 'Zpět k ručnímu zadání', disabled }: {
  hledani: HledaniDitete;
  zrusitVyber?: () => void;
  zpet?: string;
  disabled?: boolean;
}) {
  const obsah = useId();
  if (!h.zapnuto) return null;
  const hledat = () => {
    zrusitVyber?.();
    h.vyhledat();
  };
  const enter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    hledat();
  };
  const prepnout = () => {
    if (h.otevreno) {
      zrusitVyber?.();
      h.zavrit();
    } else h.otevrit();
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Button type="button" className="self-start !min-h-11" disabled={disabled}
        variant={h.otevreno ? 'ghost' : 'secondary'} icon={h.otevreno ? undefined : <Search className="h-4 w-4" />}
        onClick={prepnout} aria-expanded={h.otevreno} aria-controls={obsah}>
        {h.otevreno ? zpet : 'Hledat v nemocničním systému'}
      </Button>
      <div id={obsah} hidden={!h.otevreno}>
        {h.otevreno && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0" disabled={disabled}>
            <legend className="mb-2 font-semibold">Nemocniční systém</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Křestní jméno">
                <TextInput type="search" autoFocus autoComplete="off" autoCorrect="off" spellCheck={false}
                  maxLength={40} enterKeyHint="search" value={h.hledat} onKeyDown={enter}
                  onChange={(e) => { zrusitVyber?.(); h.zmenit({ hledat: e.target.value }); }} />
              </Field>
              <Field label="Datum narození (nepovinné)">
                <TextInput type="text" autoComplete="off" placeholder="např. 7. 3. 2020" maxLength={12}
                  value={h.datum} enterKeyHint="search" onKeyDown={enter}
                  onChange={(e) => { zrusitVyber?.(); h.zmenit({ datum: e.target.value }); }} />
              </Field>
            </div>
            <Button className="self-start !min-h-11" type="button" loading={h.bezi} disabled={!h.hledat.trim()}
              icon={<Search className="h-4 w-4" />} onClick={hledat}>{h.bezi ? 'Hledám…' : 'Vyhledat dítě'}</Button>
            {h.chyba && <p role="alert" className="text-danger-ink">{h.chyba}</p>}
            {h.zprava && <p role="status" className="text-text-muted">{h.zprava}</p>}
          </fieldset>
        )}
      </div>
    </div>
  );
}
