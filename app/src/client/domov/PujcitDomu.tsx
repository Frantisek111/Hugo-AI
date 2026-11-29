/**
 * HUGO DOMŮ na kartě medvídka a v panelu zařízení: „Půjčit domů“ (dialog: účet rodiče + do kdy),
 * a když je doma, štítek „Doma · Tomáš · do 12. 12.“ s tlačítkem „Ukončit zápůjčku“.
 */
import { useState } from 'react';
import { Home } from 'lucide-react';
import { ZAPUJCKA_VYCHOZI_DNI } from '@shared/domov';
import { ApiChyba } from '../api';
import { Badge, Button, ConfirmDialog, Dialog, Field, Select, TextInput, useToast } from '../ui';
import { denMesic, domovApi, useUcty, useZapujcky } from './api';

const naDatum = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function PujcitDomu({ zarizeni, nazev, kompaktni }: { zarizeni: string; nazev: string; kompaktni?: boolean }) {
  const { zapujcky } = useZapujcky();
  const z = zapujcky[zarizeni];
  const [otevreno, setOtevreno] = useState(false);
  const [konec, setKonec] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  if (z) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="accent" icon={<Home className="h-3.5 w-3.5" aria-hidden />}>
          Doma · {z.dite} · do {denMesic(z.do)}
        </Badge>
        <Button onClick={() => setKonec(true)}>Ukončit zápůjčku</Button>
        <ConfirmDialog
          open={konec} title={`Ukončit zápůjčku: ${nazev}?`} busy={busy}
          text={`Hugo bude zase v nemocnici a ${z.jmeno} k němu ztratí přístup v aplikaci. Upozornění se vrátí sestrám.`}
          confirmLabel="Ukončit zápůjčku" onCancel={() => setKonec(false)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await domovApi.ukoncit(zarizeni);
              toast.show({ text: `${nazev} je zpět v nemocnici.`, tone: 'ok' });
              setKonec(false);
            } catch (e) {
              toast.show({ text: e instanceof ApiChyba ? e.message : 'Zápůjčku se nepodařilo ukončit.', tone: 'danger' });
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
    );
  }
  return (
    <>
      <Button variant={kompaktni ? 'ghost' : 'secondary'} icon={<Home className="h-4 w-4" aria-hidden />} onClick={() => setOtevreno(true)}>
        Půjčit domů
      </Button>
      {otevreno && <PujcitDialog zarizeni={zarizeni} nazev={nazev} onClose={() => setOtevreno(false)} />}
    </>
  );
}

function PujcitDialog({ zarizeni, nazev, onClose }: { zarizeni: string; nazev: string; onClose: () => void }) {
  const { ucty } = useUcty();
  const [ucet, setUcet] = useState('');
  const [doKdy, setDoKdy] = useState(() => naDatum(new Date(Date.now() + ZAPUJCKA_VYCHOZI_DNI * 86_400_000)));
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const toast = useToast();
  const volne = (ucty ?? []).filter((u) => !u.zarizeni);

  async function pujcit() {
    if (!ucet) return setChyba('Vyberte rodiče.');
    setBusy(true);
    setChyba('');
    try {
      const z = await domovApi.pujcit(zarizeni, ucet, doKdy);
      toast.show({ text: `${nazev} jde domů k ${z.dite}, do ${denMesic(z.do)}.`, tone: 'ok' });
      onClose();
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo půjčit.');
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={() => !busy && onClose()} title={`Půjčit domů: ${nazev}`} size="sm"
      description="Prosby a upozornění pak půjdou rodiči do aplikace. Naléhavé uvidíte i vy."
      footer={<>
        <Button disabled={busy} onClick={onClose}>Zrušit</Button>
        <Button variant="primary" loading={busy} disabled={!volne.length} onClick={() => void pujcit()}>Půjčit domů</Button>
      </>}
    >
      {ucty && !volne.length ? (
        <p>Nejdřív vytvořte účet rodiče v menu <a className="underline" href="/rodice">Rodiče</a>.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Rodič" htmlFor="pujcit-rodic">
            <Select id="pujcit-rodic" value={ucet} onChange={setUcet} placeholder={ucty ? 'Vyberte rodiče' : 'Načítám…'}
              options={volne.map((u) => ({ value: u.id, label: `${u.jmeno} (${u.dite})${u.pripojen ? '' : ', telefon zatím nepřipojený'}` }))} />
          </Field>
          <Field label="Do kdy" htmlFor="pujcit-do" help={`Výchozí ${ZAPUJCKA_VYCHOZI_DNI} dní.`}>
            <TextInput id="pujcit-do" type="date" value={doKdy} min={naDatum(new Date())} onChange={(e) => setDoKdy(e.target.value)} />
          </Field>
        </div>
      )}
      {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
    </Dialog>
  );
}
