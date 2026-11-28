import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Banner, Button, Dialog } from '../../ui';

/** Zkopíruje text do schránky; když to prohlížeč nedovolí (http bez https), vybere text, ať ho jde zkopírovat ručně. */
async function kopirovat(text: string, vyber: () => void): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    vyber();
    return false;
  }
}

/**
 * Dočasné heslo se ukáže JEDNOU: server si pamatuje jen hash, takže ho nikdo nedohledá.
 * Po zavření okna zmizí z paměti stránky. Uživatel si ho při prvním přihlášení musí změnit.
 */
export function DocasneHesloDialog({ heslo, jmeno, onClose }: { heslo: string | null; jmeno: string; onClose: () => void }) {
  const [zkopirovano, setZkopirovano] = useState<'ano' | 'rucne' | null>(null);
  const pole = useRef<HTMLInputElement>(null);

  useEffect(() => setZkopirovano(null), [heslo]);

  return (
    <Dialog
      open={heslo != null}
      onClose={onClose}
      title="Dočasné heslo"
      description={`Heslo pro ${jmeno}. Předejte ho osobně. Zobrazí se jen teď, potom už ho nikdo nezjistí.`}
      size="sm"
      footer={<Button variant="primary" onClick={onClose}>Hotovo</Button>}
    >
      <div className="flex flex-col gap-3">
        <input
          ref={pole}
          readOnly
          value={heslo ?? ''}
          aria-label="Dočasné heslo"
          onFocus={(e) => e.currentTarget.select()}
          spellCheck={false}
          className="min-h-12 w-full select-all rounded border border-border-strong bg-surface-2 px-3 text-center font-mono text-xl tracking-wider"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            icon={zkopirovano === 'ano' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            onClick={() => void kopirovat(heslo ?? '', () => pole.current?.select()).then((ok) => setZkopirovano(ok ? 'ano' : 'rucne'))}
          >
            Kopírovat
          </Button>
          <span role="status" className="text-text-muted">
            {zkopirovano === 'ano' ? 'Zkopírováno.' : zkopirovano === 'rucne' ? 'Prohlížeč kopírování nedovolil. Text je vybraný, zkopírujte ho Ctrl+C.' : ''}
          </span>
        </div>
        <Banner tone="info">Při prvním přihlášení si uživatel musí zvolit vlastní heslo.</Banner>
      </div>
    </Dialog>
  );
}
