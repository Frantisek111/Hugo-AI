import { ChevronDown } from 'lucide-react';
import { fieldsFor, type FieldMeta, type Zalozka } from '@shared/fields';
import { ZIVA_POLE } from '@shared/protokol';
import type { Settings } from '@shared/schema';
import { FieldControl } from '../../../components/FieldControl';
import type { useDeviceDraft } from '../../../hooks/useDeviceDraft';

type Draft = ReturnType<typeof useDeviceDraft>;

export interface PoleZalozkaProps {
  zalozka: Zalozka;
  nazev: string;
  draft: Draft;
  settings: Settings;
  technik: boolean;
  onUlozit: () => void;
  /** pole, která už jsou jinde na stejné obrazovce (Nastavení medvídka je posílá živě) */
  skryt?: readonly string[];
}

/** Pole, která v panelu nejsou: stav počítá server ze spojení. Wi-Fi síť a oddělení mění jen správce (server to u sestry odmítne). */
function viditelna(pole: FieldMeta, technik: boolean): boolean {
  if (pole.klic === 'stav') return false;
  if (pole.klic === 'wifi_profil' || pole.klic === 'oddeleni') return technik;
  return true;
}

const zivaPole: readonly string[] = ZIVA_POLE;

/** Formulář jedné záložky se sdíleným rozpracovaným stavem; ukládá se spodní lištou panelu. */
export function PoleZalozka({ zalozka, nazev, draft, settings, technik, onUlozit, skryt = [] }: PoleZalozkaProps) {
  const pole = fieldsFor(zalozka).filter((p) => viditelna(p, technik) && !skryt.includes(p.klic));
  const pokrocila = pole.filter((p) => p.pokrocile);
  // u technických záložek řekni popravdě, co se do běžícího medvídka pošle hned a co ne
  const jenPresConfig = pole.filter((p) => p.firmware && !zivaPole.includes(p.klic));

  const vykreslit = (p: FieldMeta) => (
    <div key={p.klic} data-config-field={p.klic} className="min-w-0 border-b border-border">
      <FieldControl
        meta={p}
        settings={settings}
        value={draft.value(p.klic)}
        error={draft.errors[p.klic]}
        showDefault={technik}
        onChange={(hodnota) => draft.change(p, hodnota)}
        onBlur={() => draft.finishEditing(p)}
      />
    </div>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onUlozit();
      }}
    >
      <fieldset disabled={draft.saving} className="min-w-0">
        <legend className="sr-only">{nazev}</legend>
        {jenPresConfig.length > 0 ? (
          <p className="mb-1 text-text-muted">
            {jenPresConfig.length === pole.length
              ? 'Tyto hodnoty se v medvídkovi projeví až po nahrání souboru config.h (záložka Export).'
              : `Až po nahrání config.h se projeví: ${jenPresConfig.map((p) => p.stitek).join(', ')}. Ostatní se pošlou hned.`}
          </p>
        ) : null}
        <div className="grid gap-x-8 lg:grid-cols-2">{pole.filter((p) => !p.pokrocile).map(vykreslit)}</div>
        {pokrocila.length > 0 ? (
          <details className="group mt-2 rounded border border-border bg-surface-2">
            <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-2 rounded px-3 font-medium">
              Pokročilé
              <ChevronDown className="h-4 w-4 group-open:rotate-180" aria-hidden />
            </summary>
            <div className="grid gap-x-8 px-3 lg:grid-cols-2">{pokrocila.map(vykreslit)}</div>
          </details>
        ) : null}
        {/* Enter v textovém poli uloží i bez viditelného tlačítka ve formuláři */}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </fieldset>
    </form>
  );
}
