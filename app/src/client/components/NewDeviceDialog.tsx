import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Device } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { Button, Dialog, Field, Select, TextInput, useToast } from '../ui';

export interface NewDeviceDialogProps {
  open: boolean;
  onClose: () => void;
  /** když je zadán, vytvoří se kopie tohoto medvídka */
  zdroj?: Device;
}

/** Přidání nového medvídka (z výchozích hodnot) nebo duplikace existujícího. */
export function NewDeviceDialog({ open, onClose, zdroj }: NewDeviceDialogProps) {
  const { snapshot } = useLive();
  const nav = useNavigate();
  const toast = useToast();
  const [nazev, setNazev] = useState('');
  const [oddeleni, setOddeleni] = useState('');
  const [chyba, setChyba] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNazev(zdroj ? `${zdroj.nazev} (kopie)` : '');
    setOddeleni(zdroj?.oddeleni ?? '');
    setChyba(undefined);
  }, [open, zdroj]);

  const oddeleniMoznosti = (snapshot?.nastaveni.oddeleni ?? []).map((o) => ({ value: o, label: o }));

  async function ulozit() {
    if (!nazev.trim()) {
      setChyba('Zadejte název medvídka.');
      return;
    }
    setBusy(true);
    try {
      const novy = await api.pridat({ zdroj: zdroj?.id, nazev: nazev.trim(), oddeleni });
      toast.show({ tone: 'ok', text: zdroj ? `Medvídek „${novy.nazev}“ byl vytvořen jako kopie.` : `Medvídek „${novy.nazev}“ byl přidán.` });
      onClose();
      nav(`/zarizeni/${novy.id}`);
    } catch (e) {
      setChyba(e instanceof ApiChyba ? (e.data.pole?.nazev ?? e.message) : 'Medvídka se nepodařilo vytvořit.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={zdroj ? 'Duplikovat medvídka' : 'Přidat medvídka'}
      description={zdroj ? `Nový medvídek převezme všechna nastavení z „${zdroj.nazev}“. Údaje o dítěti a vzpomínky se nekopírují.` : 'Nový medvídek dostane výchozí hodnoty z Nastavení. Identifikátor se vytvoří sám.'}
      footer={
        <>
          <Button onClick={onClose}>Zrušit</Button>
          <Button variant="primary" loading={busy} onClick={ulozit}>{zdroj ? 'Vytvořit kopii' : 'Přidat medvídka'}</Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ulozit();
        }}
      >
        <Field label="Název" help="Jméno, podle kterého medvídka poznáte v přehledu." error={chyba}>
          <TextInput value={nazev} onChange={(e) => setNazev(e.target.value)} autoFocus maxLength={60} placeholder="Například Medvídek Ťapka" />
        </Field>
        <Field label="Oddělení" help="Kde bude medvídek sloužit. Seznam upravíte v Nastavení.">
          <Select value={oddeleni} onChange={setOddeleni} options={oddeleniMoznosti} placeholder="Bez oddělení" />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}
