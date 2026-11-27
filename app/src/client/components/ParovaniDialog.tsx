import { useEffect, useState } from 'react';
import type { CekajiciMedvidek } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { useRole } from '../hooks/useRole';
import { Button, Dialog, Field, PinForm, Select, TextInput, useToast } from '../ui';

export interface ParovaniDialogProps {
  open: boolean;
  onClose: () => void;
  medvidek: CekajiciMedvidek | null;
}

/** Spárování nového medvídka: technik zadá název, oddělení a místnost, nebo ho přiřadí existujícímu zařízení. */
export function ParovaniDialog({ open, onClose, medvidek }: ParovaniDialogProps) {
  const { snapshot } = useLive();
  const { technik } = useRole();
  const toast = useToast();
  const [nazev, setNazev] = useState('');
  const [oddeleni, setOddeleni] = useState('');
  const [umisteni, setUmisteni] = useState('');
  const [existujici, setExistujici] = useState('');
  const [chyby, setChyby] = useState<{ nazev?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNazev('');
    setOddeleni('');
    setUmisteni('');
    setExistujici('');
    setChyby({});
  }, [open, medvidek?.mac]);

  // Existující zařízení, která teď nejsou připojená: dává smysl je přivázat k novému medvídkovi (výměna kusu).
  const kPripojeni = (snapshot?.zarizeni ?? []).filter((d) => !snapshot?.spojeni?.[d.id]?.pripojeno);

  function vybratExistujici(id: string) {
    setExistujici(id);
    const d = snapshot?.zarizeni.find((x) => x.id === id);
    if (d) {
      setNazev(d.nazev);
      setOddeleni(d.oddeleni);
      setUmisteni(d.umisteni);
    }
  }

  async function sparovat() {
    if (!medvidek) return;
    if (!nazev.trim()) {
      setChyby({ nazev: 'Zadejte název medvídka, např. „Medvídek Bruno“.' });
      return;
    }
    setBusy(true);
    setChyby({});
    try {
      const d = await api.sparovat({ mac: medvidek.mac, id: existujici || undefined, nazev: nazev.trim(), oddeleni, umisteni: umisteni.trim() });
      toast.show({ tone: 'ok', text: `${d.nazev} je spárován a pošle se mu nastavení.` });
      onClose();
    } catch (e) {
      setChyby({ server: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo spárovat. Zkuste to znovu.' });
    } finally {
      setBusy(false);
    }
  }

  async function odmitnout() {
    if (!medvidek) return;
    setBusy(true);
    try {
      await api.odmitnout(medvidek.mac);
      toast.show({ tone: 'neutral', text: 'Medvídek byl odmítnut. Při dalším zapnutí se znovu nabídne ke spárování.' });
      onClose();
    } catch (e) {
      setChyby({ server: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo odmítnout.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Spárovat medvídka"
      description={medvidek ? `MAC ${medvidek.mac}, firmware ${medvidek.fw || '—'}, adresa ${medvidek.ip || '—'}` : undefined}
      size="md"
      footer={
        technik ? (
          <>
            <Button onClick={() => void odmitnout()} disabled={busy}>Odmítnout</Button>
            <Button variant="primary" loading={busy} onClick={() => void sparovat()}>Spárovat</Button>
          </>
        ) : (
          <Button onClick={onClose}>Zavřít</Button>
        )
      }
    >
      {technik ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void sparovat();
          }}
        >
          {kPripojeni.length > 0 ? (
            <Field label="Nahradit existující zařízení" help="Použijte, když jste vyměnili medvídka. Nastavení a historie zůstanou.">
              <Select value={existujici} onChange={vybratExistujici} options={kPripojeni.map((d) => ({ value: d.id, label: `${d.nazev} (${d.id})` }))} placeholder="Ne, je to nový medvídek" />
            </Field>
          ) : null}
          <Field label="Název" error={chyby.nazev}>
            <TextInput value={nazev} onChange={(e) => setNazev(e.target.value)} maxLength={60} autoFocus placeholder="Například Medvídek Bruno" />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Oddělení">
              <Select value={oddeleni} onChange={setOddeleni} options={(snapshot?.nastaveni.oddeleni ?? []).map((o) => ({ value: o, label: o }))} placeholder="Bez oddělení" />
            </Field>
            <Field label="Místnost">
              <TextInput value={umisteni} onChange={(e) => setUmisteni(e.target.value)} maxLength={80} />
            </Field>
          </div>
          {chyby.server ? <p role="alert" className="font-medium text-danger-ink">{chyby.server}</p> : null}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <p>Spárovat medvídka může jen technik. Přihlaste se PINem technika.</p>
          <PinForm role="technik" potvrzeni="Přihlásit technika" onHotovo={() => undefined} />
        </div>
      )}
    </Dialog>
  );
}
