import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FirmwareSoubor } from '@shared/udalosti';
import { api, ApiChyba } from '../../api';
import { datumCas } from '../../lib/format';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { Button, Dialog, Field, Select, Skeleton, useToast } from '../../ui';
import { duvodBezAktualizace, vyhodnotit } from './model';

const textChyby = (e: unknown, nahrada: string) => (e instanceof ApiChyba ? e.message : nahrada);
const kb = (n: number) => `${Math.round(n / 1024).toLocaleString('cs-CZ')} kB`;

/** Technik: aktualizace firmwaru jednoho medvídka přes Wi-Fi. Nevratné, proto samostatné potvrzení. */
export function FirmwareDialog({ pohled, onClose }: { pohled: PohledZarizeni | null; onClose: () => void }) {
  const toast = useToast();
  const [soubory, setSoubory] = useState<FirmwareSoubor[] | null>(null);
  const [vybrany, setVybrany] = useState('');
  const [chyba, setChyba] = useState('');
  const [busy, setBusy] = useState(false);
  const [pokus, setPokus] = useState(0);
  const id = pohled?.device.id;

  useEffect(() => {
    if (!id) return;
    let plati = true;
    setSoubory(null);
    setChyba('');
    api.firmwareSeznam().then(
      (seznam) => {
        if (!plati) return;
        setSoubory(seznam);
        setVybrany(seznam[0]?.soubor ?? '');
      },
      (e: unknown) => {
        if (plati) setChyba(textChyby(e, 'Seznam firmwaru se nepodařilo načíst.'));
      },
    );
    return () => {
      plati = false;
    };
  }, [id, pokus]);

  // stav se mění živě i s otevřeným oknem: medvídek mohl začít mluvit
  const duvod = pohled ? duvodBezAktualizace(pohled) : null;

  async function aktualizovat() {
    if (!pohled || !vybrany || duvod) return;
    setBusy(true);
    setChyba('');
    try {
      const v = vyhodnotit(await api.aktualizovat(pohled.device.id, vybrany), `${pohled.device.nazev}: aktualizace začala, medvídek se restartuje.`);
      if (!v.hotovo) {
        setChyba(v.text);
        return;
      }
      toast.show(v);
      onClose();
    } catch (e) {
      setChyba(textChyby(e, 'Aktualizace se nepodařila.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={pohled != null}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={pohled ? `Aktualizovat firmware: ${pohled.device.nazev}` : 'Aktualizovat firmware'}
      description="Medvídek si soubor stáhne přes Wi-Fi, ověří ho, nahraje a restartuje se. Nejde to vrátit zpět."
      footer={
        <>
          <Button onClick={onClose} disabled={busy} autoFocus>Zrušit</Button>
          <Button variant="primary" loading={busy} disabled={!vybrany || duvod != null} onClick={() => void aktualizovat()}>
            Aktualizovat firmware
          </Button>
        </>
      }
    >
      {pohled ? (
        <div className="flex flex-col gap-3">
          <p>
            <span className="text-text-muted">Teď v medvídkovi: </span>
            <span className="num">{pohled.spojeni?.fw || '—'}</span>
          </p>
          {soubory === null && !chyba ? (
            <div role="status" aria-label="Načítám seznam firmwaru">
              <Skeleton className="h-9 w-full" />
            </div>
          ) : soubory && soubory.length === 0 ? (
            <p>
              Není nahraný žádný firmware. Soubor .bin nahrajte v{' '}
              <Link to="/nastaveni" className="font-medium text-accent-ink underline underline-offset-4">Nastavení, část Firmware</Link>.
            </p>
          ) : soubory ? (
            <Field label="Nahraný soubor">
              <Select
                value={vybrany}
                onChange={setVybrany}
                options={soubory.map((s) => ({ value: s.soubor, label: `${s.soubor} (${kb(s.velikost)}, ${datumCas(s.nahrano)})` }))}
              />
            </Field>
          ) : null}
          {duvod ? <p role="status" className="font-medium text-warn-ink">{duvod}, aktualizace teď nejde.</p> : null}
          {chyba ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="font-medium text-danger-ink">{chyba}</p>
              {soubory === null ? <Button onClick={() => setPokus((n) => n + 1)}>Zkusit znovu</Button> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
