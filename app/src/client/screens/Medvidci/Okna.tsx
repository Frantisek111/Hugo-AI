import { detiText, klicPredani, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, Dialog } from '../../ui';
import { PredaniKarta } from '../../vysetreni/PredaniKarta';
import { useVysetreni } from '../../vysetreni/useVysetreni';
import { ZpravaDiteti } from '../../vysetreni/VysetreniPanel';

interface AkceMedvidka {
  puvodni: PohledZarizeni | null;
  onClose: () => void;
}

function usePuvodniVysetreni(puvodni: PohledZarizeni | null) {
  const v = useVysetreni(puvodni?.device.id ?? '');
  if (!puvodni || !v) return null;
  const ted = { ...puvodni, device: v.device, navstevaId: v.navsteva?.id ?? null };
  return klicPredani(puvodni) === klicPredani(ted) ? v : null;
}

function ZmenaNavstevy() {
  return <p role="alert">Návštěva se mezitím změnila. Zavřete okno a vyberte dítě v přehledu.</p>;
}

/** „Říct dítěti…“: stejný formulář jako v panelu vyšetření (api.rict), po odeslání se okno zavře. */
export function RictOkno({ puvodni, onClose }: AkceMedvidka) {
  const v = usePuvodniVysetreni(puvodni);
  return (
    <Dialog
      open={puvodni != null}
      onClose={onClose}
      title={v ? `Říct dítěti: ${detiText(v.device)}` : 'Zkontrolujte návštěvu'}
      footer={<Button onClick={onClose}>Zavřít</Button>}
    >
      {v ? <ZpravaDiteti pohled={v} onOdeslano={onClose} /> : <ZmenaNavstevy />}
    </Dialog>
  );
}

/** „Souhrn“: karta Předání z panelu vyšetření (kopírovat, vytisknout, vyžádat nový souhrn). */
export function SouhrnOkno({ puvodni, onClose }: AkceMedvidka) {
  const v = usePuvodniVysetreni(puvodni);
  return (
    <Dialog
      open={puvodni != null}
      onClose={onClose}
      size="lg"
      title={v ? `Souhrn: ${detiText(v.device)}` : 'Zkontrolujte návštěvu'}
      footer={<Button onClick={onClose}>Zavřít</Button>}
    >
      {v ? (
        <PredaniKarta id={v.device.id} navsteva={v.navsteva?.id ?? null} dostupny={v.dostupny} popisek={`${v.device.nazev}, ${detiText(v.device)}`} souhrn={v.souhrn} className="border-0 !p-0" />
      ) : <ZmenaNavstevy />}
    </Dialog>
  );
}
