import { useLayoutEffect, useReducer, useRef, type ReactNode } from 'react';
import type { ZodIssue } from 'zod';
import { CHYBNY_PIN, DLOUHE_HESLO, Pin, prilisDlouheHeslo } from '@shared/ucty';
import { chybaPole } from '../ui/overeni';
import { Eye, EyeOff } from 'lucide-react';
import { useViditelnostHesla } from './heslo';
import { Znacka } from '../components/Logo';
import { Card, Field, TextInput, cn, type TextInputProps } from '../ui';

/** Po každém neplatném odeslání počkáme na aria-invalid i popis chyby v témže formuláři. */
export function useChybnePole() {
  const formular = useRef<HTMLFormElement>(null);
  const [odmitnuti, zameritChybu] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    if (!odmitnuti || document.hidden) return;
    const pole = formular.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    if (!pole || pole.closest('[hidden], [inert]')) return;
    pole.focus();
    // Field řadí nápovědu před chybu. Při odeslání klávesnicí už může být pole zaměřené.
    const popis = pole.getAttribute('aria-describedby')?.split(' ').at(-1);
    if (popis) document.getElementById(popis)?.scrollIntoView({ block: 'nearest' });
  }, [odmitnuti]);
  return { formular, zameritChybu, odmitnuti };
}

/** U stávajících hesel nevyžadujeme dnešní minimum pro nové heslo. */
export function chybaHesla(heslo: string, prazdne = 'Zadejte heslo.') {
  if (!heslo) return prazdne;
  return prilisDlouheHeslo(heslo) ? DLOUHE_HESLO : undefined;
}

export function chybaOdemknuti(kod: string, jePin: boolean) {
  if (!jePin) return chybaHesla(kod);
  return Pin.safeParse(kod).success ? undefined : CHYBNY_PIN;
}

/** Obrazovka na střed pro přihlášení, první spuštění a zámek: bez menu, jen karta. */
export function Stranka({ titulek, popis, children, siroka }: { titulek: string; popis?: ReactNode; children: ReactNode; siroka?: boolean }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 py-8 text-text">
      <div className={cn('flex w-full min-w-0 flex-col gap-5', siroka ? 'max-w-lg' : 'max-w-md')}>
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
export function HesloPole({ label, help, error, odmitnuti, value, onChange, autoComplete, autoFocus, disabled, id }: {
  label: string;
  help?: string;
  error?: string;
  odmitnuti: number;
  value: string;
  onChange: (v: string) => void;
  autoComplete: TextInputProps['autoComplete'];
  autoFocus?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  const [viditelne, setViditelne] = useViditelnostHesla(value, onChange);
  // Stejná chyba se může opakovat nebo patřit jinému poli. Skryjeme všechna hesla v tomto formuláři.
  useLayoutEffect(() => { setViditelne(false); }, [odmitnuti, setViditelne]);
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
      <TextInput id={id} disabled={disabled} type={viditelne ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} spellCheck={false} autoCapitalize="none" />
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
