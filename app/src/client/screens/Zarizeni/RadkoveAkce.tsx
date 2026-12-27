import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Download, LocateFixed, Minus, Plus, RotateCcw, Stethoscope, UserPlus } from 'lucide-react';
import { useLive } from '../../hooks/useLive';
import { api, ApiChyba } from '../../api';
import { duvodNedostupnosti, lzeVydat, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, IconButton, cn, useToast } from '../../ui';
import { useVysetreni } from '../../vysetreni/useVysetreni';
import { KROK_HLASITOSTI, duvodBezAktualizace, omezitHlasitost, vyhodnotit } from './model';

const textChyby = (e: unknown, nahrada: string) => (e instanceof ApiChyba ? e.message : nahrada);
function useDostupny(p: PohledZarizeni) {
  return useLive().spojeni === 'pripojeno' && !p.cekaNaPredani && !p.spojeni?.nepotvrzeno && (p.stav === 'online' || p.stav === 'chyba');
}

/** „Najít medvídka“: bliká a pípá. Jen u připojeného medvídka. */
export function NajitTlacitko({ pohled, popisek = 'Najít' }: { pohled: PohledZarizeni; popisek?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { device } = pohled;
  const dostupny = useDostupny(pohled);

  async function najit() {
    setBusy(true);
    try {
      toast.show(vyhodnotit(await api.prikaz(device.id, { prikaz: 'najit' }, pohled.navstevaId ?? null), 'Medvídek potvrdil pokyn k vyhledání.'));
    } catch (e) {
      toast.show({ tone: 'danger', text: textChyby(e, 'Medvídka se nepodařilo vyhledat.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      icon={<LocateFixed className="h-4 w-4" />}
      loading={busy}
      disabled={!dostupny}
      onClick={() => void najit()}
      aria-label={`${popisek} medvídka ${device.nazev}`}
      title={dostupny ? 'Medvídek zabliká a zapípá' : 'Medvídek není připravený'}
    >
      {popisek}
    </Button>
  );
}

/** Číslo pochází vždy z hlášení medvídka. Při chybějícím hlášení označíme náhradní hodnotu. */
export function Hlasitost({ pohled }: { pohled: PohledZarizeni }) {
  const toast = useToast();
  const { device, spojeni } = pohled;
  const hlasena = spojeni?.hlasitost ?? null;
  const hodnota = hlasena ?? device.DEFAULT_VOLUME;
  const [pozadavek, setPozadavek] = useState<{ cil: number; pred: number | null; prijat: boolean } | null>(null);
  const dostupny = useDostupny(pohled);
  const otevreno = useRef(false);

  useLayoutEffect(() => {
    otevreno.current = true;
    return () => { otevreno.current = false; };
  }, []);
  useLayoutEffect(() => {
    if (!pozadavek?.prijat) return;
    if (hlasena !== pozadavek.pred) {
      setPozadavek(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setPozadavek(null);
      toast.show({ tone: 'warn', text: `${device.nazev} zatím nepotvrdil novou hlasitost. Zkontrolujte medvídka.` });
    }, 8_000);
    return () => window.clearTimeout(timer);
  }, [pozadavek, hlasena, toast, device.nazev]);

  async function zmenit(delta: number) {
    const cil = omezitHlasitost(hodnota + delta);
    if (!dostupny || pozadavek || cil === hodnota) return;
    setPozadavek({ cil, pred: hlasena, prijat: false });
    try {
      const v = vyhodnotit(await api.prikaz(device.id, { prikaz: 'hlasitost', hodnota: cil }, pohled.navstevaId ?? null), '');
      if (!otevreno.current) return;
      if (v.hotovo) setPozadavek({ cil, pred: hlasena, prijat: true });
      else {
        setPozadavek(null);
        toast.show(v);
      }
    } catch (e) {
      if (!otevreno.current) return;
      setPozadavek(null);
      toast.show({ tone: 'danger', text: textChyby(e, 'Hlasitost se nepodařilo změnit.') });
    }
  }

  return (
    <span role="group" aria-label={`Hlasitost, ${device.nazev}`} className="inline-flex items-center">
      <IconButton variant="secondary" label={`Ztišit ${device.nazev}`} icon={<Minus className="h-4 w-4" />} disabled={!dostupny || !!pozadavek || hodnota <= 0} onClick={() => void zmenit(-KROK_HLASITOSTI)} />
      <span className={cn('num inline-flex min-w-14 flex-col text-center', !dostupny && 'text-text-muted')} aria-live="polite">
        {dostupny ? `${hodnota} %` : '—'}
        {dostupny && hlasena === null ? <span className="text-xs text-text-muted">Výchozí</span> : null}
        {pozadavek ? <span className="text-xs text-text-muted">Cíl {pozadavek.cil} %</span> : null}
      </span>
      <IconButton variant="secondary" label={`Zesílit ${device.nazev}`} icon={<Plus className="h-4 w-4" />} disabled={!dostupny || !!pozadavek || hodnota >= 100} onClick={() => void zmenit(KROK_HLASITOSTI)} />
    </span>
  );
}

export interface RadkoveAkceProps {
  pohled: PohledZarizeni;
  pripojeno: boolean;
  technik: boolean;
  onVydat?: (p: PohledZarizeni) => void;
  onVratit: (p: PohledZarizeni) => void;
  onFirmware: (p: PohledZarizeni) => void;
  /** otevře průvodce vyšetřením (u vydaného medvídka); bez něj se tlačítko neukáže */
  onVysetreni?: (p: PohledZarizeni) => void;
  className?: string;
}

/** Klik ani Enter na tlačítku v řádku nesmí zároveň otevřít boční panel. */
const nesiritKlik = (e: MouseEvent) => e.stopPropagation();
const nesiritKlavesy = (e: KeyboardEvent) => {
  if (['Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.stopPropagation();
};

/** „Zahájit vyšetření“, dokud nic neběží; pak „Vyšetření“ (otevře rozběhnutého průvodce). */
function VysetreniTlacitko({ pohled, onVysetreni }: { pohled: PohledZarizeni; onVysetreni: (p: PohledZarizeni) => void }) {
  const v = useVysetreni(pohled.device.id);
  const bezi = v?.faze != null;
  return (
    <Button
      className="min-w-[7.5rem]"
      variant={bezi ? 'secondary' : 'primary'}
      icon={<Stethoscope className="h-4 w-4" />}
      onClick={() => onVysetreni(pohled)}
      aria-label={`${bezi ? 'Průvodce vyšetřením' : 'Zahájit vyšetření'}: ${pohled.device.nazev}`}
    >
      {bezi ? 'Vyšetření' : 'Zahájit vyšetření'}
    </Button>
  );
}

/** Akce na jedno kliknutí v řádku tabulky i na dlaždici: Vydat / Odepnout pacienta, Najít, hlasitost, firmware (technik). */
export function RadkoveAkce({ pohled, pripojeno, technik, onVydat, onVratit, onFirmware, onVysetreni, className }: RadkoveAkceProps) {
  const { device, vydan } = pohled;
  const duvod = duvodBezAktualizace(pohled);
  const duvodId = `ota-duvod-${device.id}`;

  return (
    <div className={cn('flex cursor-default flex-wrap items-center gap-1.5', className)} onClick={nesiritKlik} onKeyDown={nesiritKlavesy}>
      {pohled.cekaNaPredani ? (
        <span className="text-sm text-warn-ink">{duvodNedostupnosti(pohled, pripojeno)}</span>
      ) : vydan ? (
        <Button className="min-w-[7.5rem]" icon={<RotateCcw className="h-4 w-4" />} onClick={() => onVratit(pohled)} aria-label={`Odepnout pacienta od medvídka ${device.nazev}`}>
          Odepnout pacienta
        </Button>
      ) : !pripojeno || !lzeVydat(pohled) ? (
        <span className="text-sm text-text-muted">{duvodNedostupnosti(pohled, pripojeno)}</span>
      ) : !onVydat ? (
        <span className="text-sm text-text-muted">Mimo vybrané oddělení</span>
      ) : (
        <Button className="min-w-[7.5rem]" variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => onVydat(pohled)} aria-label={`Vydat dítěti: ${device.nazev}`}>
          Vydat dítěti
        </Button>
      )}
      {vydan && !pohled.cekaNaPredani && onVysetreni ? <VysetreniTlacitko pohled={pohled} onVysetreni={onVysetreni} /> : null}
      <NajitTlacitko pohled={pohled} />
      <Hlasitost key={JSON.stringify([device.id, device.mac, device.oddeleni, pohled.navstevaId])} pohled={pohled} />
      {technik && (pohled.spojeni?.ota_revize || pohled.spojeni?.nepotvrzeno === 'ota') ? (
        <span className="inline-flex flex-wrap items-center gap-x-2">
          <Button
            icon={<Download className="h-4 w-4" />}
            disabled={duvod != null}
            onClick={() => onFirmware(pohled)}
            aria-label={`Aktualizovat firmware: ${device.nazev}`}
            aria-describedby={duvod ? duvodId : undefined}
          >
            Firmware
          </Button>
          {duvod ? <span id={duvodId} className="text-xs text-text-muted">{duvod}</span> : null}
        </span>
      ) : null}
    </div>
  );
}
