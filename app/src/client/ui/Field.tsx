import { createContext, useContext, useId, type ReactNode } from 'react';
import { cn } from './cn';

export interface FieldCtx {
  id: string;
  label: string;
  /** id nápovědy a chyby pro aria-describedby */
  describedBy?: string;
  invalid: boolean;
}

const Ctx = createContext<FieldCtx | null>(null);

/** Ovládací prvky z ui/ si z kontextu pole vezmou id, aria-describedby a aria-invalid. */
export function useFieldCtx(): FieldCtx | null {
  return useContext(Ctx);
}

export interface FieldProps {
  label: string;
  /** jedna věta lidsky, co pole dělá */
  help?: string;
  /** česká chyba validace; zobrazí se červeně pod polem */
  error?: string;
  /** přepíše automaticky vytvořené id (když ovládací prvek má své id) */
  htmlFor?: string;
  /** vpravo od štítku, typicky tlačítko „Výchozí" */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Štítek + nápověda + ovládací prvek + chyba. Ovládací prvek vlož jako dítě. */
export function Field({ label, help, error, htmlFor, action, children, className }: FieldProps) {
  const auto = useId();
  const id = htmlFor ?? auto;
  const helpId = `${id}-help`;
  const errId = `${id}-err`;
  const describedBy = [help ? helpId : '', error ? errId : ''].filter(Boolean).join(' ') || undefined;

  return (
    <Ctx.Provider value={{ id, label, describedBy, invalid: Boolean(error) }}>
      <div className={cn('flex flex-col gap-1.5', className)}>
        <div className="flex min-h-6 items-center justify-between gap-3">
          <label htmlFor={id} className="font-medium">{label}</label>
          {action}
        </div>
        {help ? <p id={helpId} className="-mt-0.5 text-sm text-text-muted">{help}</p> : null}
        {children}
        {error ? <p id={errId} role="alert" className="text-sm font-medium text-danger-ink">{error}</p> : null}
      </div>
    </Ctx.Provider>
  );
}

/** Společné třídy textových prvků (vstup, select). */
export const CONTROL_BASE =
  'min-h-9 w-full rounded border bg-surface-1 px-3 text-text placeholder:text-text-muted/70 coarse:min-h-11 ' +
  'transition-colors duration-150 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60';

export function controlBorder(invalid: boolean): string {
  return invalid ? 'border-danger' : 'border-border-strong hover:border-text-muted';
}
