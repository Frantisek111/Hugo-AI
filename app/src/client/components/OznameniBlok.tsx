import { useState } from 'react';
import { BellRing } from 'lucide-react';
import { povoleniOznameni, pozadatOPovoleni, ukazOznameni, type PovoleniOznameni } from '../alerts/oznameni';
import { Badge, Button, useToast } from '../ui';

const POPIS_POVOLENI: Record<PovoleniOznameni, { text: string; tone: 'ok' | 'warn' | 'neutral' | 'danger' }> = {
  granted: { text: 'Povoleno', tone: 'ok' },
  denied: { text: 'Zakázáno v prohlížeči', tone: 'danger' },
  default: { text: 'Zatím nepovoleno', tone: 'warn' },
  nepodporovano: { text: 'Prohlížeč oznámení nepodporuje', tone: 'neutral' },
};

/** Oznámení prohlížeče: nastavení patří tomuto počítači, proto ho smí změnit každý (sestra i technik). */
export function OznameniBlok() {
  const toast = useToast();
  const [povoleni, setPovoleni] = useState<PovoleniOznameni>(povoleniOznameni());
  async function povolit() {
    const v = await pozadatOPovoleni();
    setPovoleni(v);
    if (v === 'granted') {
      toast.show({ tone: 'ok', text: 'Oznámení v prohlížeči jsou povolená.' });
    } else if (v === 'denied') {
      toast.show({ tone: 'warn', text: 'Prohlížeč oznámení zakázal. Povolíte je ikonou zámku vedle adresy.', durationMs: 9000 });
    }
  }

  const popis = POPIS_POVOLENI[povoleni];

  return (
      <div className="flex flex-col gap-1 rounded border border-border bg-surface-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Oznámení v prohlížeči</p>
            <p className="text-sm text-text-muted">Při naléhavém upozornění se ozve i okno systému. Obsahuje jen medvídka a místnost, ne slova dítěte.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={popis.tone}>{popis.text}</Badge>
            {povoleni === 'default' ? <Button icon={<BellRing className="h-4 w-4" />} onClick={() => void povolit()}>Povolit oznámení</Button> : null}
            {povoleni === 'granted' ? (
              <Button
                onClick={() =>
                  ukazOznameni({ id: 'zkouska', zarizeni: '', nazev_zarizeni: 'Zkouška', umisteni: 'Oznámení funguje', cas: new Date().toISOString(), uroven: 'info', popis: '', citace: '', zdroj: 'medvidek', stav: 'nove', eskalovano: false, ponechat: false })
                }
              >
                Vyzkoušet
              </Button>
            ) : null}
          </div>
        </div>
      </div>
  );
}
