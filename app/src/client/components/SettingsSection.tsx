import type { ReactNode } from 'react';
import { Button, Card } from '../ui';

export interface SettingsSectionProps {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  /** zobrazí Uložit a Zahodit; bez něj má sekce jen obsah (např. okamžité přepínače) */
  dirty?: boolean;
  saving?: boolean;
  error?: string | null;
  onSave?: () => void;
  onReset?: () => void;
}

/** Rámeček jedné sekce Nastavení s vlastním ukládáním. */
export function SettingsSection({ id, title, description, children, dirty, saving, error, onSave, onReset }: SettingsSectionProps) {
  return (
    <Card as="section" padding="lg" aria-labelledby={id} className="flex flex-col gap-5">
      <div>
        <h2 id={id} className="text-xl">{title}</h2>
        {description ? <p className="mt-1 max-w-2xl text-text-muted">{description}</p> : null}
      </div>
      {children}
      {error ? <p role="alert" className="font-semibold text-danger-ink">{error}</p> : null}
      {onSave ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button variant="primary" onClick={onSave} loading={saving} disabled={!dirty}>Uložit změny</Button>
          <Button variant="ghost" onClick={onReset} disabled={!dirty || saving}>Zahodit změny</Button>
          {dirty ? <span className="text-sm text-text-muted">Neuložené změny</span> : null}
        </div>
      ) : null}
    </Card>
  );
}
