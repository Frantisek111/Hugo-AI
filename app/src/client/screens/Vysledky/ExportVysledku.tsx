import { useLayoutEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { api, type FiltrVysledku } from '../../api';
import { obnovitUcet } from '../../ucty/ucet';
import { Banner, Button, Dialog } from '../../ui';
import { nazevVysetreni } from './Graf';
import { OBDOBI } from './model';

/** Zobrazuje se jen u aktuální odpovědi. Změna výběru nebo zámek zavře okno i rozpracované stahování. */
export function ExportVysledku({ filtr, pocet }: { filtr: FiltrVysledku; pocet: number }) {
  const [otevreno, setOtevreno] = useState(false);
  const [stahuji, setStahuji] = useState(false);
  const [chyba, setChyba] = useState('');
  const pozadavek = useRef<AbortController | null>(null);

  useLayoutEffect(() => () => pozadavek.current?.abort(), []);

  function zavrit() {
    pozadavek.current?.abort();
    pozadavek.current = null;
    setOtevreno(false);
    setStahuji(false);
    setChyba('');
  }

  async function stahnout() {
    if (pozadavek.current) return;
    const rizeni = new AbortController();
    pozadavek.current = rizeni;
    setStahuji(true);
    setChyba('');
    try {
      // Soubor sestaví a zaeviduje server. Odpověď s chybou se nesmí uložit jako CSV.
      const odpoved = await fetch(api.vysledkyCsvUrl(filtr), {
        credentials: 'same-origin', cache: 'no-store', signal: rizeni.signal,
      });
      if (rizeni.signal.aborted) return;
      if (odpoved.status === 401 || odpoved.status === 423) {
        zavrit();
        void obnovitUcet();
        return;
      }
      if (odpoved.status !== 200 || odpoved.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/csv') {
        setChyba(odpoved.status === 403 ? 'K těmto výsledkům nemáte přístup.' : 'Centrum nemohlo připravit soubor. Zkuste to znovu.');
        return;
      }
      const soubor = await odpoved.blob();
      if (rizeni.signal.aborted || document.hidden) return;
      if (!soubor.size) {
        setChyba('Soubor je prázdný. Zkuste to znovu.');
        return;
      }
      const odkaz = document.createElement('a');
      odkaz.href = URL.createObjectURL(soubor);
      odkaz.download = 'vysledky.csv';
      window.setTimeout(() => URL.revokeObjectURL(odkaz.href), 1000);
      odkaz.click();
      zavrit();
    } catch {
      if (!rizeni.signal.aborted) setChyba('Soubor se nepodařilo stáhnout. Zkontrolujte připojení k Centru.');
    } finally {
      if (pozadavek.current === rizeni) {
        pozadavek.current = null;
        setStahuji(false);
      }
    }
  }

  return (
    <>
      <Button className="print:hidden" icon={<Download className="h-4 w-4" aria-hidden />} aria-haspopup="dialog" onClick={() => setOtevreno(true)}>
        Stáhnout CSV
      </Button>
      <Dialog
        open={otevreno}
        onClose={zavrit}
        title="Stáhnout výsledky s údaji o dětech?"
        description="Soubor může obsahovat jména, věk dětí a text předání pro sestru. Uložte ho jen na zabezpečené místo a sdílejte pouze s oprávněnými osobami."
        footer={
          <>
            <Button onClick={zavrit}>Zrušit</Button>
            <Button variant="primary" loading={stahuji} onClick={stahnout}>Potvrdit a stáhnout</Button>
          </>
        }
      >
        <p className="break-words font-medium">
          {OBDOBI.find((o) => o.id === filtr.obdobi)?.label} · {filtr.oddeleni || 'Všechna dostupná oddělení'} · {filtr.vysetreni ? nazevVysetreni(filtr.vysetreni) : 'Všechna vyšetření'}
        </p>
        <p>Aktuální počet vyšetření je <strong className="num">{pocet}</strong>. Centrum stažení zaznamená.</p>
        {chyba && <Banner tone="danger">{chyba}</Banner>}
      </Dialog>
    </>
  );
}
