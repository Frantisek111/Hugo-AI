import { useState } from 'react';
import { QrCode } from 'lucide-react';
import { kodProCteni, type PozvankaRodice } from '@shared/rodic';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../../api';
import { Button, Dialog, type ButtonVariant } from '../../ui';

const formatVyprsi = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' });

/** Platnost kódu, který rodič ještě může použít; jinak null. */
export function platnyKodDo(rodic: Navsteva['rodic'], ted: number = Date.now()): string | null {
  const platnaDo = rodic?.vyprsi;
  return rodic?.pozvan && platnaDo && Date.parse(platnaDo) > ted ? platnaDo : null;
}

export interface PozvatRodiceProps {
  navsteva: Navsteva;
  onZmena: (vyprsi: string | null) => void;
  /** vzhled tlačítka, které dialog otevře (výchozí secondary) */
  variant?: ButtonVariant;
  className?: string;
  /** vedle tlačítka ukáže „Kód platí do …“, dokud je kód platný */
  ukazatPlatnost?: boolean;
}

export function PozvatRodice({ navsteva, onZmena, variant, className, ukazatPlatnost }: PozvatRodiceProps) {
  const [open, setOpen] = useState(false);
  /** poslední změna z tohoto dialogu, než ji přinese server (jen pro tutéž návštěvu) */
  const [lokalne, setLokalne] = useState<{ id: string; vyprsi: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const [oznameni, setOznameni] = useState('');
  const [vyprsi, setVyprsi] = useState<string | null>(null);
  const [pozvanka, setPozvanka] = useState<PozvankaRodice | null>(null);
  const [qr, setQr] = useState('');

  async function vytvorit() {
    setBusy(true);
    setChyba('');
    setOznameni('');
    try {
      const data = await api.navstevy.pozvat(navsteva.id);
      setPozvanka(data);
      setVyprsi(data.vyprsi);
      setQr('');
      try {
        const { default: QRCode } = await import('qrcode');
        const svg = await QRCode.toString(JSON.stringify({ url: data.qr.url, kod: data.qr.kod }), { type: 'svg' });
        setQr(`data:image/svg+xml,${encodeURIComponent(svg)}`);
      } catch {
        setChyba('QR kód se nepodařilo vytvořit. Rodič může zadat kód ručně.');
      }
      setLokalne({ id: navsteva.id, vyprsi: data.vyprsi });
      onZmena(data.vyprsi);
    } catch (error) {
      setChyba(error instanceof ApiChyba ? error.message : 'Pozvánku se nepodařilo vytvořit.');
    } finally {
      setBusy(false);
    }
  }

  function otevrit() {
    setOpen(true);
    setChyba('');
    setOznameni('');
    const platnaDo = aktualniPlatnost();
    setVyprsi(platnaDo);
    if (!platnaDo) void vytvorit();
  }

  async function zneplatnit() {
    setBusy(true);
    setChyba('');
    try {
      await api.navstevy.zneplatnit(navsteva.id);
      setPozvanka(null);
      setQr('');
      setVyprsi(null);
      setOznameni('Kód i přístup rodiče jsou zneplatněné.');
      setLokalne({ id: navsteva.id, vyprsi: null });
      onZmena(null);
    } catch (error) {
      setChyba(error instanceof ApiChyba ? error.message : 'Kód se nepodařilo zneplatnit.');
    } finally {
      setBusy(false);
    }
  }

  function zavrit() {
    if (busy) return;
    setOpen(false);
    setPozvanka(null);
    setQr('');
  }

  function aktualniPlatnost(): string | null {
    if (lokalne?.id === navsteva.id) return lokalne.vyprsi && Date.parse(lokalne.vyprsi) > Date.now() ? lokalne.vyprsi : null;
    return platnyKodDo(navsteva.rodic);
  }

  const platnost = ukazatPlatnost ? aktualniPlatnost() : null;

  return (
    <>
      <Button variant={variant} className={className} icon={<QrCode className="h-4 w-4" aria-hidden />} onClick={otevrit}>Pozvat rodiče</Button>
      {platnost && (
        <span className="text-sm text-text-muted">
          Kód platí do <time dateTime={platnost} className="num">{formatVyprsi.format(new Date(platnost))}</time>
        </span>
      )}
      <Dialog open={open} onClose={zavrit} title="Pozvat rodiče" size="sm"
        description="Rodič uvidí jen průběh vyšetření, nikdy přepis rozhovoru."
        footer={<>
          {vyprsi && <Button disabled={busy} onClick={() => void zneplatnit()}>Zneplatnit</Button>}
          <Button disabled={busy} onClick={zavrit}>Zavřít</Button>
          <Button variant="primary" loading={busy} onClick={() => void vytvorit()}>Nový kód</Button>
        </>}
      >
        {pozvanka && <div className="flex flex-col items-center gap-3">
          <p className="text-sm text-text-muted">Kód pro rodiče</p>
          <p className="num text-4xl font-semibold tracking-wider sm:text-5xl" aria-label={`Kód ${pozvanka.kod.split('').join(' ')}`}>
            {kodProCteni(pozvanka.kod)}
          </p>
          {qr && <img src={qr} width={208} height={208} alt="QR kód pro připojení rodiče" className="max-w-full" />}
        </div>}
        {vyprsi && <p className="text-sm text-text-muted">Platnost do <time dateTime={vyprsi}>{formatVyprsi.format(new Date(vyprsi))}</time>. Nový kód zruší předchozí přístup.</p>}
        {vyprsi && !pozvanka && <p>Pro opětovné zobrazení pozvánky vytvořte nový kód.</p>}
        {busy && <p role="status" className="text-text-muted">Pracuji s pozvánkou…</p>}
        {oznameni && <p role="status">{oznameni}</p>}
        {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
      </Dialog>
    </>
  );
}
