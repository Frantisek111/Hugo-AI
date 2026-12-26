import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import type { FirmwareSoubor } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { usePohledy } from '../hooks/usePohledy';
import { datumCas } from '../lib/format';
import { stavVeVete } from '../lib/zarizeni';
import { Banner, Button, ConfirmDialog, IconButton, StatusDot, useToast } from '../ui';
import { SettingsSection } from './SettingsSection';

const MAX_BAJTU = 3 * 1024 * 1024;
const kb = (n: number) => `${(n / 1024).toLocaleString('cs-CZ', { maximumFractionDigits: 0 })} kB`;

/** Správce: nahrání zkompilovaného .bin a aktualizace medvídků přes Wi-Fi (OTA). */
export function FirmwareSekce() {
  const toast = useToast();
  const { vse, now } = usePohledy();
  const vstup = useRef<HTMLInputElement>(null);
  const [soubory, setSoubory] = useState<FirmwareSoubor[] | null>(null);
  const [vybrany, setVybrany] = useState('');
  const [chyba, setChyba] = useState<string | null>(null);
  const [nahravam, setNahravam] = useState(false);
  const [vsechny, setVsechny] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const nacist = useCallback(async () => {
    try {
      const l = await api.firmwareSeznam();
      setSoubory(l);
      setChyba(null);
      setVybrany((v) => (l.some((s) => s.soubor === v) ? v : (l[0]?.soubor ?? '')));
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Seznam firmwaru se nepodařilo načíst.');
    }
  }, []);

  useEffect(() => {
    void nacist();
  }, [nacist]);

  async function nahrat(soubor: File | undefined) {
    if (!soubor) return;
    if (!soubor.name.toLowerCase().endsWith('.bin')) {
      toast.show({ tone: 'warn', text: 'Vyberte soubor s příponou .bin.' });
      return;
    }
    if (soubor.size > MAX_BAJTU) {
      toast.show({ tone: 'warn', text: 'Soubor je větší než 3 MB, to se do medvídka nevejde.' });
      return;
    }
    setNahravam(true);
    try {
      const s = await api.firmwareNahrat(soubor);
      toast.show({ tone: 'ok', text: `Firmware ${s.soubor} je nahraný.` });
      await nacist();
      setVybrany(s.soubor);
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Soubor se nepodařilo nahrát.' });
    } finally {
      setNahravam(false);
      if (vstup.current) vstup.current.value = '';
    }
  }

  async function smazat(s: FirmwareSoubor) {
    try {
      await api.firmwareSmazat(s.soubor);
      await nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Soubor se nepodařilo smazat.' });
    }
  }

  async function aktualizovat(id: string, nazev: string) {
    if (!vybrany) return;
    setBusy(id);
    try {
      const r = await api.aktualizovat(id, vybrany);
      toast.show(r.ok ? { tone: 'ok', text: `${nazev}: aktualizace začala. Medvídek se restartuje.` } : { tone: 'warn', text: `${nazev}: ${r.zprava || 'medvídek aktualizaci nepotvrdil.'}` });
    } catch (e) {
      toast.show({ tone: 'danger', text: `${nazev}: ${e instanceof ApiChyba ? e.message : 'aktualizace se nepodařila.'}` });
    } finally {
      setBusy(null);
    }
  }

  const zpusobile = vse.filter((p) => p.stav === 'online' && !p.vRozhovoru);

  async function aktualizovatVse() {
    setBusy('vse');
    let ok = 0;
    const selhalo: string[] = [];
    for (const p of zpusobile) {
      try {
        const r = await api.aktualizovat(p.device.id, vybrany);
        if (r.ok) ok += 1;
        else selhalo.push(p.device.nazev);
      } catch {
        selhalo.push(p.device.nazev);
      }
    }
    setBusy(null);
    setVsechny(false);
    toast.show({
      tone: selhalo.length ? 'warn' : 'ok',
      text: `Aktualizace začala u ${ok} medvídků.${selhalo.length ? ` Nepodařila se u: ${selhalo.join(', ')}.` : ''}`,
      durationMs: 12000,
    });
  }

  return (
    <SettingsSection
      id="s-firmware-ota"
      title="Firmware"
      description="Nahrajte soubor .bin s novou verzí programu pro medvídka. Při aktualizaci si ho medvídek stáhne přes Wi-Fi a restartuje se. Během rozhovoru aktualizaci nelze spustit."
    >
      <div className="flex flex-wrap items-center gap-3">
        <input ref={vstup} id="firmware-soubor" type="file" accept=".bin" hidden aria-label="Soubor s firmwarem" onChange={(e) => void nahrat(e.target.files?.[0])} />
        <Button icon={<Upload className="h-4 w-4" />} loading={nahravam} onClick={() => vstup.current?.click()}>
          Nahrát soubor .bin
        </Button>
        <span className="text-text-muted">Největší velikost 3 MB.</span>
      </div>

      {chyba ? <Banner tone="danger" title="Firmware se nenačetl">{chyba}</Banner> : null}

      {soubory == null && !chyba ? (
        <p role="status" className="text-text-muted">Načítám…</p>
      ) : soubory && soubory.length === 0 ? (
        <p className="text-text-muted">Zatím není nahraný žádný firmware. Nahrajte první soubor .bin.</p>
      ) : soubory ? (
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Nahrané soubory firmwaru">
          {soubory.map((s) => (
            <li key={s.soubor} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5">
              <label className="flex min-w-0 flex-1 basis-60 cursor-pointer items-center gap-3">
                <input type="radio" name="firmware" checked={vybrany === s.soubor} onChange={() => setVybrany(s.soubor)} className="h-4 w-4 accent-[rgb(var(--accent))]" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{s.soubor}</span>
                  <span className="block text-text-muted num">{kb(s.velikost)}, MD5 {s.md5.slice(0, 8)}…, nahráno {datumCas(s.nahrano)}</span>
                </span>
              </label>
              <IconButton label={`Smazat ${s.soubor}`} icon={<Trash2 className="h-4 w-4" />} variant="secondary" onClick={() => void smazat(s)} />
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base">Aktualizovat medvídky</h3>
          <Button
            variant="primary"
            icon={<Download className="h-4 w-4" />}
            disabled={!vybrany || zpusobile.length === 0}
            loading={busy === 'vse'}
            onClick={() => setVsechny(true)}
          >
            Aktualizovat vše ({zpusobile.length})
          </Button>
        </div>
        {vse.length === 0 ? (
          <p className="text-text-muted">Zatím žádný spárovaný medvídek.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {vse.map((p) => {
              const muze = p.stav === 'online' && !p.vRozhovoru && Boolean(vybrany);
              return (
                <li key={p.device.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-medium">{p.device.nazev}</p>
                    <p className="text-text-muted num">Firmware {p.spojeni?.fw ?? (p.device.firmware_verze || '—')}</p>
                  </div>
                  <StatusDot tone={p.tone} text={p.vRozhovoru ? 'V rozhovoru' : stavVeVete(p, now)} />
                  <Button aria-label={`Aktualizovat – ${p.device.nazev}`} disabled={!muze} loading={busy === p.device.id} onClick={() => void aktualizovat(p.device.id, p.device.nazev)}>
                    Aktualizovat
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={vsechny}
        title="Aktualizovat všechny medvídky?"
        text={`Firmware ${vybrany} se nahraje do ${zpusobile.length} medvídků, kteří jsou online a nemluví s dítětem. Každý se restartuje, nejde to vrátit zpět.`}
        confirmLabel="Aktualizovat"
        danger
        busy={busy === 'vse'}
        onCancel={() => setVsechny(false)}
        onConfirm={() => void aktualizovatVse()}
      />
    </SettingsSection>
  );
}
