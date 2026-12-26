import { useState } from 'react';
import { Link2, Unlink } from 'lucide-react';
import type { CekajiciMedvidek } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { usePohledy } from '../hooks/usePohledy';
import { relativniCas } from '../lib/format';
import { stavVeVete, type PohledZarizeni } from '../lib/zarizeni';
import { Button, ConfirmDialog, StatusDot, useToast } from '../ui';
import { ParovaniDialog } from './ParovaniDialog';
import { SettingsSection } from './SettingsSection';

/** Správce: medvídci čekající na spárování a seznam spárovaných s možností odpárovat. */
export function ParovaniSekce() {
  const { vse, now, snapshot } = usePohledy();
  const toast = useToast();
  const [parovat, setParovat] = useState<CekajiciMedvidek | null>(null);
  const [odparovat, setOdparovat] = useState<PohledZarizeni | null>(null);
  const [busy, setBusy] = useState(false);
  const cekajici = snapshot?.cekajiciNaParovani ?? [];

  async function potvrditOdparovani() {
    if (!odparovat) return;
    setBusy(true);
    try {
      await api.odparovat(odparovat.device.id);
      toast.show({ tone: 'ok', text: `${odparovat.device.nazev} je odpárován.` });
      setOdparovat(null);
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo odpárovat.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      id="s-parovani"
      title="Párování medvídků"
      description="Nový medvídek se po připojení k síti objeví v seznamu čekajících. Před potvrzením zkontrolujte jeho adresu MAC."
    >
      <div className="flex flex-col gap-2">
        <h3 className="text-base">Čekají na spárování ({cekajici.length})</h3>
        {cekajici.length === 0 ? (
          <p className="text-text-muted">Žádný medvídek nečeká. Zapněte nového medvídka a připojte ho ke stejné síti jako HUGO Centrum.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {cekajici.map((c) => (
              <li key={c.mac} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="font-medium num">{c.mac}</p>
                  <p className="text-text-muted">
                    Firmware {c.fw || '—'}. Adresa {c.ip || '—'}. Signál {c.rssi ? `${c.rssi} dBm` : '—'}. Připojen {relativniCas(c.od, now)}.
                  </p>
                </div>
                <Button variant="primary" icon={<Link2 className="h-4 w-4" />} aria-label={`Spárovat medvídka ${c.mac}`} onClick={() => setParovat(c)}>Spárovat</Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-base">Spárovaní medvídci ({vse.length})</h3>
        {vse.length === 0 ? (
          <p className="text-text-muted">Zatím žádný spárovaný medvídek.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {vse.map((p) => (
              <li key={p.device.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="font-medium">{p.device.nazev} <span className="font-normal text-text-muted">({p.device.id})</span></p>
                  <p className="text-text-muted">{[p.device.oddeleni, p.device.umisteni].filter(Boolean).join(', ') || '—'}</p>
                </div>
                <StatusDot tone={p.tone} text={stavVeVete(p, now)} />
                <Button icon={<Unlink className="h-4 w-4" />} aria-label={`Odpárovat medvídka ${p.device.nazev}`} onClick={() => setOdparovat(p)}>Odpárovat</Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ParovaniDialog open={parovat != null} onClose={() => setParovat(null)} medvidek={parovat} />
      <ConfirmDialog
        open={odparovat != null}
        title="Odpárovat medvídka?"
        text={`${odparovat?.device.nazev ?? 'Medvídek'} ztratí přístup k HUGO Centru. Znovu se připojí, až ho správce spáruje.`}
        confirmLabel="Odpárovat"
        danger
        busy={busy}
        onCancel={() => setOdparovat(null)}
        onConfirm={() => void potvrditOdparovani()}
      />
    </SettingsSection>
  );
}
