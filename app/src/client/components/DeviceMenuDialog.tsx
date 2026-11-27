import { Copy, Pencil, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Device } from '@shared/schema';
import { Button, Dialog } from '../ui';

export interface DeviceMenuDialogProps {
  device: Device | null;
  onClose: () => void;
  onDuplikovat: (d: Device) => void;
  onSmazat: (d: Device) => void;
}

/** Další akce nad kartou: úpravy, duplikace, smazání. Dialog místo plovoucí nabídky, aby šel ovládat prstem i klávesnicí. */
export function DeviceMenuDialog({ device, onClose, onDuplikovat, onSmazat }: DeviceMenuDialogProps) {
  const nav = useNavigate();
  return (
    <Dialog open={device != null} onClose={onClose} title={device?.nazev ?? ''} description={device?.id} size="sm">
      {device ? (
        <div className="flex flex-col gap-2">
          <Button
            icon={<Pencil className="h-4 w-4" />}
            className="justify-start"
            onClick={() => {
              onClose();
              nav(`/zarizeni/${device.id}`);
            }}
          >
            Upravit nastavení
          </Button>
          <Button icon={<Copy className="h-4 w-4" />} className="justify-start" onClick={() => onDuplikovat(device)}>
            Duplikovat medvídka
          </Button>
          <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} className="justify-start" onClick={() => onSmazat(device)}>
            Smazat medvídka
          </Button>
          <Button variant="ghost" className="mt-1" onClick={onClose}>Zavřít</Button>
        </div>
      ) : null}
    </Dialog>
  );
}
