import { useLayoutEffect, useRef, useState } from 'react';
import { ApiChyba } from '../../api';
import { aktualniZiveUdaje, useLive } from '../../hooks/useLive';
import { detiText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, Dialog } from '../../ui';
import { usePredaniMedvidka } from '../../components/PredaniProvider';

/** Při vrácení se mažou údaje. Potvrdit lze jen přístroj a dítě z okamžiku otevření. */
export function VratitDialog({ pohled, onClose }: { pohled: PohledZarizeni | null; onClose: () => void }) {
  return pohled ? <Potvrzeni key={pohled.device.id} puvodni={pohled} onClose={onClose} /> : null;
}

function Potvrzeni({ puvodni, onClose }: { puvodni: PohledZarizeni; onClose: () => void }) {
  const predani = usePredaniMedvidka();
  const { spojeni } = useLive();
  const [pohled] = useState(puvodni);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const [zastaveno, setZastaveno] = useState(false);
  const otevreno = useRef(false);
  const zavrit = useRef<HTMLButtonElement>(null);
  const { device, navstevaId = null, revizeVraceni } = pohled;
  const nyni = predani.vse.find((p) => p.device.id === device.id);
  const zmena = !nyni || (nyni.navstevaId ?? null) !== navstevaId || nyni.revizeVraceni !== revizeVraceni
    || nyni.device.mac !== device.mac || nyni.device.oddeleni !== device.oddeleni || nyni.device.nazev !== device.nazev
    || nyni.device.umisteni !== device.umisteni || nyni.device.CHILD_NAME !== device.CHILD_NAME || nyni.device.CHILD_AGE !== device.CHILD_AGE;
  const neplatne = zastaveno || zmena || !revizeVraceni;
  const ceka = nyni?.spojeni?.nepotvrzeno;
  const blokace = predani.blokovane.has(device.id) || ceka === 'ota' || ceka === 'odparovat';
  const nelze = neplatne || spojeni !== 'pripojeno' || blokace;

  useLayoutEffect(() => {
    otevreno.current = true;
    return () => { otevreno.current = false; };
  }, []);
  useLayoutEffect(() => {
    // Ani návrat ke stejnému názvu místnosti neobnoví staré potvrzení.
    if (!busy && neplatne) {
      setZastaveno(true);
      zavrit.current?.focus();
    }
  }, [busy, neplatne]);

  async function vratit() {
    if (busy || nelze || !revizeVraceni) return;
    setBusy(true);
    try {
      await predani.predat(device, { vratit: navstevaId, revize: revizeVraceni });
      if (otevreno.current) onClose();
    } catch (e) {
      if (!otevreno.current) return;
      const ted = aktualniZiveUdaje().snapshot;
      if (e instanceof ApiChyba && e.status === 0 && (ted?.navstevy?.[device.id]?.id ?? null) !== navstevaId) {
        onClose();
        return;
      }
      setZastaveno(true);
      setChyba(e instanceof ApiChyba ? e.message : 'Centrum nepotvrdilo vrácení. Ověřte smazání údajů u medvídka.');
    } finally {
      if (otevreno.current) setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={() => { if (!busy) onClose(); }}
      title={busy ? 'Vrácení medvídka' : neplatne ? 'Zkontrolujte návštěvu' : `Vrátit medvídka „${device.nazev}“?`}
      description={neplatne || busy ? undefined : navstevaId
        ? 'Návštěva skončí a rodiče k ní ztratí přístup. Smazání údajů nelze vzít zpět.'
        : 'K medvídkovi není přiřazená návštěva. Smazání údajů nelze vzít zpět.'}
      footer={
        <>
          <Button ref={zavrit} className="min-h-11 w-full sm:w-auto" onClick={onClose} disabled={busy} autoFocus>
            {neplatne && !busy ? 'Zavřít' : navstevaId ? 'Nechat u dítěte' : 'Zrušit'}
          </Button>
          <Button variant="danger" className="min-h-11 w-full sm:w-auto" loading={busy} disabled={nelze} onClick={() => void vratit()}>
            Vrátit a smazat údaje
          </Button>
        </>
      }
    >
      {busy ? (
        <p role="status">Čekáme na potvrzení smazání. Medvídka zatím nepředávejte dalšímu dítěti.</p>
      ) : neplatne ? (
        <p role="alert" className="font-medium text-danger-ink">
          {chyba || (!revizeVraceni
            ? 'Vrácení nelze ověřit. Obnovte stránku a zkontrolujte medvídka.'
            : 'Návštěva se mezitím změnila. Zavřete okno a znovu zkontrolujte dítě, medvídka a místo.')}
        </p>
      ) : blokace ? (
        <p role="status">Čekáme na potvrzení předchozího příkazu. Před vrácením zkontrolujte stav medvídka.</p>
      ) : (
        <>
          <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-y border-border py-3 [overflow-wrap:anywhere]">
            <dt className="text-text-muted">Dítě</dt>
            <dd className="font-semibold">{device.CHILD_NAME || device.CHILD_AGE ? detiText(device) : 'Neuvedeno'}</dd>
            <dt className="text-text-muted">Oddělení</dt>
            <dd>{device.oddeleni || 'Neuvedeno'}</dd>
            <dt className="text-text-muted">Místo</dt>
            <dd>{device.umisteni || 'Neuvedeno'}</dd>
            <dt className="text-text-muted">ID přístroje</dt>
            <dd className="num">{device.id}</dd>
          </dl>
          <p>Vymaže se paměť medvídka, přepisy rozhovorů a souhrn dne.
            {navstevaId ? ' Záznam o návštěvě zůstane uložený po nastavenou dobu.' : ''}</p>
          {spojeni !== 'pripojeno' ? (
            <p role="alert">Čekáme na spojení s Centrem. Vrácení zatím nelze potvrdit.</p>
          ) : !nyni?.spojeni?.pripojeno ? (
            <p className="text-warn-ink">Medvídek je odpojený. Údaje smaže až po připojení. Do té doby ho nepředávejte dalšímu dítěti.</p>
          ) : null}
          <p className="font-medium">Po potvrzení smazání medvídka očistěte podle pokynů oddělení.</p>
        </>
      )}
    </Dialog>
  );
}
