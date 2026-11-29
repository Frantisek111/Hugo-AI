import { detiText } from '../../lib/zarizeni';
import { Button, Dialog } from '../../ui';
import { PredaniKarta } from '../../vysetreni/PredaniKarta';
import { useVysetreni } from '../../vysetreni/useVysetreni';
import { ZpravaDiteti } from '../../vysetreni/VysetreniPanel';

/** „Říct dítěti…“: stejný formulář jako v panelu vyšetření (api.rict), po odeslání se okno zavře. */
export function RictOkno({ id, onClose }: { id: string | null; onClose: () => void }) {
  const v = useVysetreni(id ?? '');
  return (
    <Dialog
      open={id != null && v != null}
      onClose={onClose}
      title={v ? `Říct dítěti: ${detiText(v.device)}` : 'Říct dítěti'}
      footer={<Button onClick={onClose}>Zavřít</Button>}
    >
      {v ? <ZpravaDiteti pohled={v} onOdeslano={onClose} /> : null}
    </Dialog>
  );
}

/** „Souhrn“: karta Předání z panelu vyšetření (kopírovat, vytisknout, vyžádat nový souhrn). */
export function SouhrnOkno({ id, onClose }: { id: string | null; onClose: () => void }) {
  const v = useVysetreni(id ?? '');
  return (
    <Dialog
      open={id != null && v != null}
      onClose={onClose}
      size="lg"
      title={v ? `Souhrn: ${detiText(v.device)}` : 'Souhrn'}
      footer={<Button onClick={onClose}>Zavřít</Button>}
    >
      {v ? (
        <PredaniKarta id={v.device.id} popisek={`${v.device.nazev}, ${detiText(v.device)}`} souhrn={v.souhrn} className="border-0 !p-0" />
      ) : null}
    </Dialog>
  );
}
