import { useEffect, useState } from 'react';
import { api, ApiChyba } from '../../api';
import { detiText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, Dialog, useToast } from '../../ui';
import { vyhodnotit } from './model';

/** „Odepnout pacienta“ je nevratné: maže údaje dítěte, proto jako jediná běžná akce sestry chce potvrzení. */
export function VratitDialog({ pohled, onClose }: { pohled: PohledZarizeni | null; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const id = pohled?.device.id;

  useEffect(() => {
    setChyba('');
  }, [id]);

  async function vratit() {
    if (!pohled) return;
    setBusy(true);
    setChyba('');
    try {
      const v = vyhodnotit(await api.vratit(pohled.device.id), `Pacient je odepnutý od medvídka ${pohled.device.nazev}. Údaje o dítěti jsou smazané.`);
      if (!v.hotovo) {
        setChyba(v.text);
        return;
      }
      toast.show({ tone: v.tone, text: `${v.text} Medvídka očistěte.`, durationMs: 12000 });
      onClose();
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Pacienta se nepodařilo odepnout. Zkuste to znovu.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={pohled != null}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={pohled ? `Odepnout pacienta od medvídka ${pohled.device.nazev}?` : 'Odepnout pacienta?'}
      description="Smaže se jméno a věk dítěte, paměť medvídka, přepisy rozhovorů a souhrn dne. Nejde to vrátit zpět."
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy} autoFocus>Zrušit</Button>
          <Button variant="danger" loading={busy} onClick={() => void vratit()}>Odepnout a smazat údaje</Button>
        </>
      }
    >
      {pohled ? (
        <div className="flex flex-col gap-2">
          <p>
            <span className="text-text-muted">Dítě: </span>
            {detiText(pohled.device)}
          </p>
          <p className="font-medium">Po odepnutí pacienta medvídka očistěte.</p>
          {pohled.stav !== 'online' && pohled.stav !== 'chyba' ? (
            <p className="text-text-muted">Medvídek je offline. Své údaje smaže, až se připojí.</p>
          ) : null}
          {chyba ? <p role="alert" className="font-medium text-danger-ink">{chyba}</p> : null}
        </div>
      ) : null}
    </Dialog>
  );
}
