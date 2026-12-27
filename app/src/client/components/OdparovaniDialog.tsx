import { useLayoutEffect, useRef, useState } from 'react';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { usePohledy } from '../hooks/usePohledy';
import { cilParovani, duvodOdparovani, puvodniZarizeniParovani, ziveParovani, zmenenyCil, type CilParovani } from '../lib/parovani';
import { useUcet } from '../ucty/ucet';
import { Banner, Button, Dialog, useToast } from '../ui';

export const bezSpojeni = 'Čekáme na aktuální seznam z Centra. Párování zatím nelze změnit.';

export function PopisParovani({ cil }: { cil: CilParovani }) {
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <p className="font-medium">{cil.nazev} <span className="font-normal text-text-muted">({cil.id})</span></p>
      <p className="text-text-muted [text-wrap:pretty]">{[cil.oddeleni, cil.umisteni].filter(Boolean).join(', ') || 'Bez oddělení'}</p>
      {cil.sparovany && <p className="num">MAC {cil.mac || '—'}</p>}
    </div>
  );
}

export function OdparovaniDialog({ cil, zavrit, poOdparovani }: {
  cil: CilParovani;
  zavrit: () => void;
  poOdparovani?: () => void;
}) {
  const { vse, snapshot } = usePohledy();
  const { spojeni } = useLive();
  const { uzivatel, zamceno } = useUcet();
  const spravce = !zamceno && uzivatel?.role === 'spravce' && !uzivatel.musi_zmenit_heslo ? uzivatel.id : null;
  const zive = ziveParovani(snapshot, spojeni === 'pripojeno', !!spravce);
  const aktualni = vse.filter((p) => p.device.id === cil.id);
  const zmena = !zive ? bezSpojeni : aktualni.length !== 1 || zmenenyCil(cil, cilParovani(aktualni[0]))
    ? 'Záznam se mezitím změnil. Před odpárováním ho znovu zkontrolujte.'
    : duvodOdparovani(cil, snapshot?.cekajiciNaParovani ?? []);
  const toast = useToast({ mimoPanel: true });
  const [otevrel] = useState(spravce);
  const [chyba, setChyba] = useState('');
  const [busy, setBusy] = useState(false);
  const probiha = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => probiha.current?.abort(), [spravce]);
  const zrusit = useRef<HTMLButtonElement>(null);
  const blokace = chyba || zmena || (otevrel !== spravce ? 'Přihlášený správce se změnil.' : '');
  useLayoutEffect(() => {
    if (blokace && !busy) {
      setChyba(blokace);
      if (!document.querySelector('[role="alertdialog"]')) zrusit.current?.focus();
    }
  }, [blokace, busy]);

  async function potvrdit() {
    if (probiha.current || blokace) return;
    const rizeni = new AbortController();
    probiha.current = rizeni;
    setBusy(true);
    try {
      await api.odparovat(cil.id, cil.mac, puvodniZarizeniParovani(cil), rizeni.signal);
      if (rizeni.signal.aborted) return;
      toast.show({ tone: 'ok', text: `${cil.nazev} už nemá přístup k Centru. Smazání paměti není potvrzené.` });
      zavrit();
      poOdparovani?.();
    } catch (e) {
      if (!rizeni.signal.aborted) setChyba(e instanceof ApiChyba ? e.message : 'Odpárování se nezdařilo. Zkontrolujte seznam medvídků.');
    } finally {
      probiha.current = null;
      setBusy(false);
    }
  }

  if (!spravce) return null;
  return (
    <Dialog open title="Odpárovat medvídka?" size="sm" onClose={() => { if (!probiha.current) zavrit(); }}
      footer={<>
        <Button ref={zrusit} autoFocus disabled={busy} onClick={zavrit}>{blokace && !busy ? 'Zavřít' : 'Zrušit'}</Button>
        {(!blokace || busy) && <Button variant="danger" loading={busy} onClick={potvrdit}>Odpárovat</Button>}
      </>}>
      <PopisParovani cil={cil} />
      {blokace && !busy ? <Banner tone="warn">{blokace}</Banner> : (
        <p>Medvídek ztratí přístup k Centru. {!cil.pripojen && 'Teď je odpojený. '}Odpárování nepotvrzuje smazání paměti.</p>
      )}
    </Dialog>
  );
}
