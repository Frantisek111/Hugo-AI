import { api, type FiltrVysledku } from '../../api';
import { StazeniCsv } from '../../components/StazeniCsv';
import { nazevVysetreni } from './Graf';
import { OBDOBI } from './model';

export function ExportVysledku({ filtr, pocet }: { filtr: FiltrVysledku; pocet: number }) {
  return (
    <StazeniCsv
      url={api.vysledkyCsvUrl(filtr)}
      soubor="vysledky.csv"
      className="print:hidden"
      titulek="Stáhnout výsledky s údaji o dětech?"
      popis="Soubor může obsahovat jména, věk dětí a text předání pro sestru. Uložte ho jen na zabezpečené místo a sdílejte pouze s oprávněnými osobami."
    >
      <p className="break-words font-medium">
        {OBDOBI.find((o) => o.id === filtr.obdobi)?.label} · {filtr.oddeleni || 'Všechna dostupná oddělení'} · {filtr.vysetreni ? nazevVysetreni(filtr.vysetreni) : 'Všechna vyšetření'}
      </p>
      <p>CSV zahrne celý výběr ze všech stránek. Nyní je ve výběru <strong className="num">{pocet}</strong> vyšetření.
        Centrum při stažení výběr znovu načte a export zaznamená. Počet se může změnit.</p>
    </StazeniCsv>
  );
}
