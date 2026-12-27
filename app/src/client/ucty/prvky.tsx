import type { ReactNode } from 'react';
import type { ZodIssue } from 'zod';
import { chybaPole } from '../ui/overeni';
import { Eye, EyeOff } from 'lucide-react';
import { useViditelnostHesla } from './heslo';
import { Znacka } from '../components/Logo';
import { Card, Field, TextInput, cn, type TextInputProps } from '../ui';

/** Obrazovka na střed pro přihlášení, první spuštění a zámek: bez menu, jen karta. */
export function Stranka({ titulek, popis, children, siroka }: { titulek: string; popis?: ReactNode; children: ReactNode; siroka?: boolean }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 py-8 text-text">
      <div className={cn('flex w-full flex-col gap-5', siroka ? 'max-w-lg' : 'max-w-md')}>
        <div className="flex items-center gap-2.5">
          <Znacka />
        </div>
        <Card padding="lg" className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-xl">{titulek}</h1>
            {popis ? <div className="text-text-muted">{popis}</div> : null}
          </div>
          {children}
        </Card>
      </div>
    </main>
  );
}

/** Heslo se dá na přání ukázat: u dočasných hesel z 12 znaků se jinak špatně opisuje. */
export function HesloPole({ label, help, error, value, onChange, autoComplete, autoFocus, disabled, id }: {
  label: string;
  help?: string;
  error?: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: TextInputProps['autoComplete'];
  autoFocus?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  const [viditelne, setViditelne] = useViditelnostHesla(value, onChange);
  return (
    <Field
      label={label}
      help={help}
      error={error}
      htmlFor={id}
      action={
        <button
          type="button"
          disabled={disabled}
          aria-pressed={viditelne}
          onClick={() => setViditelne((v) => !v)}
          aria-label={`${viditelne ? 'Skrýt' : 'Zobrazit'} – ${label}`}
          className="inline-flex min-h-9 items-center gap-1.5 rounded text-sm text-text-muted hover:text-text coarse:min-h-11"
        >
          {viditelne ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
          {viditelne ? 'Skrýt' : 'Zobrazit'}
        </button>
      }
    >
      <TextInput id={id} disabled={disabled} type={viditelne ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} maxLength={200} spellCheck={false} autoCapitalize="none" />
    </Field>
  );
}

/** Zod chyby → { pole: zpráva } (první zpráva u každého pole). */
export function chybyPoli(issues: ZodIssue[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? '');
    if (k && !out[k]) out[k] = chybaPole(i);
  }
  return out;
}
