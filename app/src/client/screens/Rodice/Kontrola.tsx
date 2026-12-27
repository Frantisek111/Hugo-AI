import { Button, Dialog } from '../../ui';

/** Po ztraceném potvrzení ani po změně účtu už nelze znovu odeslat původní pokyn. */
export function Kontrola({ text, kontrola, zmena = false }: {
  text: string;
  kontrola: () => void;
  zmena?: boolean;
}) {
  return (
    <Dialog open skrytPozadi title={zmena ? 'Údaje už nejsou aktuální' : 'Změnu je potřeba ověřit'} size="sm" onClose={kontrola}
      footer={<Button variant="primary" autoFocus onClick={kontrola}>Zkontrolovat přehled</Button>}>
      <p role={zmena ? 'status' : 'alert'}>{text}</p>
    </Dialog>
  );
}
