import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button, Card } from '../ui';

export interface SettingsSectionProps {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  /** zobrazí Uložit a Zahodit; bez něj má sekce jen obsah (např. okamžité přepínače) */
  dirty?: boolean;
  saving?: boolean;
  invalid?: boolean;
  error?: string | null;
  onSave?: () => void;
  onCheck?: () => void;
  onReset?: () => void;
}

/** Rámeček jedné sekce Nastavení s vlastním ukládáním. */
export function SettingsSection({ id, title, description, children, dirty, saving, invalid, error, onSave, onCheck, onReset }: SettingsSectionProps) {
  const zprava = useRef<HTMLParagraphElement>(null);
  const cekalo = useRef(false);
  useLayoutEffect(() => {
    if (cekalo.current && !saving && error && document.activeElement === document.body) zprava.current?.focus();
    cekalo.current = !!saving;
  }, [saving, error]);
  return (
    <Card as="section" padding="lg" aria-labelledby={id} className="flex flex-col gap-5">
      <div>
        <h2 id={id} className="text-lg">{title}</h2>
        {description ? <p className="mt-1 max-w-2xl text-text-muted">{description}</p> : null}
      </div>
      {onSave ? <fieldset disabled={saving || !!onCheck} className="flex min-w-0 flex-col gap-5" aria-labelledby={id}>{children}</fieldset> : children}
      {error ? <p ref={zprava} role="alert" tabIndex={-1} className="scroll-mt-24 font-medium text-danger-ink">{error}</p> : null}
      {onSave ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          {onCheck ? (
            <Button key="kontrola" variant="primary" onClick={onCheck} loading={saving} aria-label={`Zkontrolovat změny – ${title}`}>Zkontrolovat změny</Button>
          ) : (
            <Button key="zapis" variant="primary" onClick={onSave} loading={saving} disabled={!dirty || invalid} aria-label={`Uložit změny – ${title}`}>Uložit změny</Button>
          )}
          <Button variant="ghost" onClick={onReset} disabled={!dirty || saving} aria-label={`Zahodit změny – ${title}`}>Zahodit změny</Button>
          {dirty ? <span role="status" className="text-sm text-text-muted">
            {saving ? 'Čekáme na odpověď Centra…' : onCheck ? 'Uložení není ověřené' : 'Neuložené změny'}
          </span> : null}
        </div>
      ) : null}
    </Card>
  );
}
