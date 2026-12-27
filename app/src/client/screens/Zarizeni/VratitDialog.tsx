import { useState } from 'react';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { detiText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, Dialog, useToast } from '../../ui';
import { vyhodnotit } from './model';

/** „Odepnout pacienta“ je nevratné: maže údaje dítěte, proto jako jediná běžná akce sestry chce potvrzení. */
export function VratitDialog({ pohled, onClose }: { pohled: PohledZarizeni | null; onClose: () => void }) {
  return pohled ? <Potvrzeni key={pohled.device.id} puvodni={pohled} onClose={onClose} /> : null;
}

function Potvrzeni({ puvodni, onClose }: { puvodni: PohledZarizeni; onClose: () => void }) {
  const toast = useToast({ mimoPanel: true });
  const { snapshot, spojeni } = useLive();
  const [pohled] = useState(puvodni);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const { device, navstevaId = null } = pohled;
  const nyni = snapshot?.zarizeni.find((d) => d.id === device.id);
  const zmena = !nyni || (snapshot?.navstevy?.[device.id]?.id ?? null) !== navstevaId
    || nyni.CHILD_NAME !== device.CHILD_NAME || nyni.CHILD_AGE !== device.CHILD_AGE || nyni.oddeleni !== device.oddeleni;
  const nelze = zmena || spojeni !== 'pripojeno';

  async function vratit() {
    if (busy || nelze) return;
    setBusy(true);
    setChyba('');
    try {
      const v = vyhodnotit(await api.vratit(device.id, navstevaId), `Medvídek ${device.nazev} je vrácený. Údaje dítěte byly z medvídka smazány.`);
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
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={zmena && !busy ? 'Zkontrolujte návštěvu' : `Odepnout pacienta od medvídka ${device.nazev}?`}
      description={zmena ? undefined : 'Návštěva se uzavře a rodič ztratí přístup. Smaže se paměť medvídka, přepisy rozhovorů a souhrn dne. Údaje o návštěvě zůstanou v záznamech podle nastavené doby uchování.'}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy} autoFocus>Zrušit</Button>
          <Button variant="danger" loading={busy} disabled={nelze} onClick={() => void vratit()}>Odepnout a smazat údaje</Button>
        </>
      }
    >
      {zmena ? (
        <p role="status">{busy ? 'Čekáme na potvrzení vrácení…' : 'Návštěva se mezitím změnila. Zavřete okno a zkontrolujte, kdo má medvídka nyní.'}</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">
          <p>
            <span className="text-text-muted">Dítě: </span>
            {detiText(pohled.device)}
          </p>
          <p className="font-medium">Po odepnutí pacienta medvídka očistěte.</p>
          {spojeni !== 'pripojeno' ? (
            <p role="alert">Čekáme na spojení s Centrem. Vrácení zatím nelze potvrdit.</p>
          ) : !snapshot?.spojeni?.[device.id]?.pripojeno ? (
            <p className="text-warn-ink">Medvídek je odpojený. Údaje smaže až po připojení. Do té doby ho nepředávejte dalšímu dítěti.</p>
          ) : null}
        </div>
      )}
      {chyba ? <p role="alert" className="font-medium text-danger-ink">{chyba}</p> : null}
    </Dialog>
  );
}
