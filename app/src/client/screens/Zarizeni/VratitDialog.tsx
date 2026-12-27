import { useLayoutEffect, useRef, useState } from 'react';
import { ApiChyba } from '../../api';
import { aktualniZiveUdaje, useLive } from '../../hooks/useLive';
import { detiText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, Dialog } from '../../ui';
import { usePredaniMedvidka } from '../../components/PredaniProvider';

/** „Odepnout pacienta“ je nevratné: maže údaje dítěte, proto jako jediná běžná akce sestry chce potvrzení. */
export function VratitDialog({ pohled, onClose }: { pohled: PohledZarizeni | null; onClose: () => void }) {
  return pohled ? <Potvrzeni key={pohled.device.id} puvodni={pohled} onClose={onClose} /> : null;
}

function Potvrzeni({ puvodni, onClose }: { puvodni: PohledZarizeni; onClose: () => void }) {
  const predani = usePredaniMedvidka();
  const otevreno = useRef(false);
  useLayoutEffect(() => {
    otevreno.current = true;
    return () => { otevreno.current = false; };
  }, []);
  const { snapshot, spojeni } = useLive();
  const [pohled] = useState(puvodni);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const { device, navstevaId = null } = pohled;
  const nyni = snapshot?.zarizeni.find((d) => d.id === device.id);
  const zmena = !nyni || nyni.mac !== device.mac || (snapshot?.navstevy?.[device.id]?.id ?? null) !== navstevaId
    || nyni.CHILD_NAME !== device.CHILD_NAME || nyni.CHILD_AGE !== device.CHILD_AGE || nyni.oddeleni !== device.oddeleni;
  const nelze = zmena || spojeni !== 'pripojeno' || predani.blokovane.has(device.id);

  async function vratit() {
    if (busy || nelze) return;
    setBusy(true);
    setChyba('');
    try {
      await predani.predat(device, { vratit: navstevaId });
      if (otevreno.current) onClose();
    } catch (e) {
      if (!otevreno.current) return;
      const ted = aktualniZiveUdaje().snapshot;
      if (e instanceof ApiChyba && e.status === 0 && (ted?.navstevy?.[device.id]?.id ?? null) !== navstevaId) {
        onClose();
        return;
      }
      setChyba(e instanceof ApiChyba ? e.message : 'Centrum nepotvrdilo vrácení. Ověřte smazání údajů u medvídka.');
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
      description={zmena || busy ? undefined : 'Návštěva se uzavře a rodič ztratí přístup. Smaže se paměť medvídka, přepisy rozhovorů a souhrn dne. Údaje o návštěvě zůstanou v záznamech podle nastavené doby uchování.'}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy} autoFocus>Zrušit</Button>
          <Button variant="danger" loading={busy} disabled={nelze} onClick={() => void vratit()}>Odepnout a smazat údaje</Button>
        </>
      }
    >
      {busy ? (
        <p role="status">Čekáme na potvrzení smazání. Medvídka zatím nepředávejte dalšímu dítěti.</p>
      ) : zmena ? (
        <p role="status">Návštěva se mezitím změnila. Zavřete okno a zkontrolujte, kdo má medvídka nyní.</p>
      ) : predani.blokovane.has(device.id) ? (
        <p role="status">Čekáme na aktualizaci přehledu. Pokud se stav nezmění, obnovte stránku a zkontrolujte medvídka.</p>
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
