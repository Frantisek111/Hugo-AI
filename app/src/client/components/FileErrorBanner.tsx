import { useLive } from '../hooks/useLive';
import { Banner } from '../ui';

/** Červený pruh, když je ručně upravený soubor neplatný. Aplikace drží poslední platný stav a soubor nepřepisuje. */
export function FileErrorBanner() {
  const { snapshot } = useLive();
  const chyby = snapshot?.chybySouboru ?? [];
  if (chyby.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {chyby.map((c) => (
        <Banner
          key={`${c.soubor}-${c.radek ?? 0}-${c.zprava}`}
          tone="danger"
          title={`Soubor ${c.soubor} se nepodařilo přečíst${c.radek ? `, řádek ${c.radek}${c.sloupec ? `, sloupec ${c.sloupec}` : ''}` : ''}`}
        >
          {c.zprava}. Zobrazuje se poslední platný stav a soubor zůstává beze změny. Opravte ho v textovém editoru, aplikace ho načte sama.
        </Banner>
      ))}
    </div>
  );
}
