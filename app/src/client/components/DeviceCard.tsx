import { Link } from 'react-router-dom';
import { Battery, BatteryCharging, BatteryLow, BatteryMedium, Clock, Ellipsis, Minus, Pencil, Plus, UserRoundX, Wrench } from 'lucide-react';
import { PROCEDURA_POPIS, ledBarva, type Device, type LedBarva } from '@shared/schema';
import { Badge, Button, Card, IconButton, StatusDot, cn } from '../ui';
import { relativniCas } from '../lib/format';

const TOP: Record<LedBarva, string> = {
  klid: 'border-t-led-klid',
  posloucha: 'border-t-led-posloucha',
  premysli: 'border-t-led-premysli',
  mluvi: 'border-t-led-mluvi',
  chyba: 'border-t-led-chyba',
  offline: 'border-t-led-offline',
};

function Baterie({ d }: { d: Device }) {
  if (d.baterie === null) return <span className="tabular-nums" aria-label="Baterie neznámá">—</span>;
  const nabijeni = d.stav === 'nabíjí';
  const Icon = nabijeni ? BatteryCharging : d.baterie < 20 ? BatteryLow : d.baterie < 60 ? BatteryMedium : Battery;
  const nizka = d.baterie < 20 && !nabijeni;
  return (
    <span className={cn('inline-flex items-center gap-1.5', nizka && 'font-semibold text-danger-ink')}>
      <Icon className="h-4 w-4" aria-hidden />
      <span className="sr-only">Baterie </span>
      {d.baterie} %
      {nabijeni ? <span className="text-text-muted">se nabíjí</span> : null}
    </span>
  );
}

export interface DeviceCardProps {
  device: Device;
  onNoveDite: (d: Device) => void;
  onHlasitost: (d: Device, delta: number) => void;
  onVice: (d: Device) => void;
  /** aktuální čas pro „před 3 minutami"; ať se karty překreslí společně */
  now: number;
}

export function DeviceCard({ device: d, onNoveDite, onHlasitost, onVice, now }: DeviceCardProps) {
  const barva = ledBarva(d);
  const maDite = d.CHILD_NAME !== '' || d.CHILD_AGE !== '';
  const procedura = PROCEDURA_POPIS[d.PROCEDURE];

  return (
    <Card as="article" padding="none" aria-labelledby={`dev-${d.id}`} className={cn('flex flex-1 flex-col border-t-4', TOP[barva])}>
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={`dev-${d.id}`} className="truncate text-xl">
              <Link to={`/zarizeni/${d.id}`} className="rounded hover:underline">{d.nazev}</Link>
            </h2>
            <p className="truncate text-sm text-text-muted">{d.oddeleni || 'Bez oddělení'}</p>
            {d.umisteni ? <p className="truncate text-sm text-text-muted">{d.umisteni}</p> : null}
          </div>
          <IconButton label={`Další akce pro ${d.nazev}`} icon={<Ellipsis className="h-5 w-5" />} onClick={() => onVice(d)} className="-mr-2 -mt-1" />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StatusDot barva={barva} popisek size={14} />
          {d.stav === 'údržba' ? <Badge tone="warn" icon={<Wrench className="h-3.5 w-3.5" />}>V údržbě</Badge> : null}
          <span className="text-sm text-text-muted"><Baterie d={d} /></span>
        </div>

        <div className="rounded bg-surface-2 px-3.5 py-3">
          {maDite ? (
            <>
              <p className="font-semibold">
                {d.CHILD_NAME || 'Dítě bez jména'}
                {d.CHILD_AGE ? <span className="font-normal text-text-muted">, {d.CHILD_AGE} {Number(d.CHILD_AGE) === 1 ? 'rok' : Number(d.CHILD_AGE) >= 2 && Number(d.CHILD_AGE) <= 4 ? 'roky' : 'let'}</span> : null}
              </p>
              <p className="text-sm text-text-muted">{procedura}</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-text-muted">Bez dítěte</p>
              <p className="text-sm text-text-muted">{d.PROCEDURE ? `Připraven na: ${procedura.toLowerCase()}` : 'Vyšetření není zvoleno'}</p>
            </>
          )}
        </div>

        <p className="inline-flex items-center gap-1.5 text-sm text-text-muted">
          <Clock className="h-4 w-4" aria-hidden />
          Aktivita: {relativniCas(d.posledni_aktivita, now)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
        <Button icon={<UserRoundX className="h-4 w-4" />} onClick={() => onNoveDite(d)}>Nové dítě</Button>
        <div role="group" aria-label={`Hlasitost, ${d.DEFAULT_VOLUME} %`} className="ml-auto flex items-center">
          <IconButton label="Ztišit o 5 %" icon={<Minus className="h-4 w-4" />} variant="secondary" onClick={() => onHlasitost(d, -5)} disabled={d.DEFAULT_VOLUME <= 0} />
          <span aria-hidden className="w-14 text-center text-sm font-semibold tabular-nums">{d.DEFAULT_VOLUME} %</span>
          <IconButton label="Zesílit o 5 %" icon={<Plus className="h-4 w-4" />} variant="secondary" onClick={() => onHlasitost(d, 5)} disabled={d.DEFAULT_VOLUME >= 100} />
        </div>
        <Link
          to={`/zarizeni/${d.id}`}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded border border-border-strong bg-surface-1 px-4 font-semibold transition-colors duration-150 hover:bg-surface-2"
        >
          <Pencil className="h-4 w-4" aria-hidden />
          Upravit
        </Link>
      </div>
    </Card>
  );
}
