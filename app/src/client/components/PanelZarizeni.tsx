import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Eraser, MessageSquareText, Minus, Plus, RotateCcw, Search, Settings2, UserPlus } from 'lucide-react';
import { api, ApiChyba } from '../api';
import { useRole } from '../hooks/useRole';
import { detiText, stavVeVete, videnoText, vysetreniText, type PohledZarizeni } from '../lib/zarizeni';
import { Button, ConfirmDialog, SidePanel, StatusDot, useToast } from '../ui';
import { VydatDialog } from './VydatDialog';

function Radek({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b border-border py-2 last:border-b-0">
      <dt className="text-text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const CHYBI = '—';

export interface PanelZarizeniProps {
  pohled: PohledZarizeni | null;
  now: number;
  onClose: () => void;
  /** volní medvídci pro případné přepnutí ve Vydat dialogu (u předvybraného se nepoužije) */
  volni: PohledZarizeni[];
}

/** Boční panel zařízení: stav, dítě a dvě nejčastější akce (vydat, vrátit), dále najít a hlasitost. */
export function PanelZarizeni({ pohled, now, onClose, volni }: PanelZarizeniProps) {
  const toast = useToast();
  const { technik } = useRole();
  const [vydat, setVydat] = useState(false);
  const [vratit, setVratit] = useState(false);
  const [odparovat, setOdparovat] = useState(false);
  const [busy, setBusy] = useState(false);

  const d = pohled?.device;
  const online = pohled?.stav === 'online';

  async function najit() {
    if (!d) return;
    try {
      const r = await api.prikaz(d.id, { prikaz: 'najit' });
      toast.show(r.ok ? { tone: 'ok', text: `${d.nazev} bliká a pípá.` } : { tone: 'warn', text: r.zprava || 'Medvídek příkaz nepotvrdil.' });
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo vyhledat.' });
    }
  }

  async function hlasitost(delta: number) {
    if (!d || !pohled) return;
    const aktualni = pohled.spojeni?.hlasitost ?? d.DEFAULT_VOLUME;
    const nova = Math.max(0, Math.min(100, aktualni + delta));
    if (nova === aktualni) return;
    try {
      if (online) {
        const r = await api.prikaz(d.id, { prikaz: 'hlasitost', hodnota: nova });
        if (!r.ok) toast.show({ tone: 'warn', text: r.zprava || 'Medvídek hlasitost nepotvrdil.' });
      } else {
        await api.ulozit(d.id, { DEFAULT_VOLUME: nova });
      }
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Hlasitost se nepodařilo změnit.' });
    }
  }

  async function potvrditVraceni() {
    if (!d) return;
    setBusy(true);
    try {
      const r = await api.vratit(d.id);
      if (r.ok || r.odlozeno) {
        toast.show({
          tone: r.odlozeno ? 'warn' : 'ok',
          text: r.odlozeno
            ? `${d.nazev} je offline. Údaje o dítěti jsou smazané v aplikaci, medvídek je smaže po připojení. Očistěte ho.`
            : `${d.nazev} je vrácen. Údaje o dítěti jsou smazané. Očistěte medvídka před dalším dítětem.`,
          durationMs: 12000,
        });
        setVratit(false);
      } else {
        toast.show({ tone: 'warn', text: r.zprava || 'Medvídek vrácení nepotvrdil.' });
      }
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo vrátit.' });
    } finally {
      setBusy(false);
    }
  }

  async function potvrditOdparovani() {
    if (!d) return;
    setBusy(true);
    try {
      await api.odparovat(d.id);
      toast.show({ tone: 'ok', text: `${d.nazev} je odpárován. Aby se znovu připojil, musí ho technik spárovat.` });
      setOdparovat(false);
      onClose();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo odpárovat.' });
    } finally {
      setBusy(false);
    }
  }

  const s = pohled?.spojeni;
  const hlasitostHodnota = s?.hlasitost ?? d?.DEFAULT_VOLUME;

  return (
    <>
      <SidePanel
        open={pohled != null}
        onClose={onClose}
        title={d?.nazev ?? ''}
        subtitle={d ? [d.umisteni, d.oddeleni].filter(Boolean).join(', ') || undefined : undefined}
        footer={
          d ? (
            <>
              <Link
                to={`/zarizeni/${encodeURIComponent(d.id)}/rozhovory`}
                className="inline-flex min-h-9 items-center gap-2 rounded px-3 font-medium text-accent-ink underline underline-offset-4 hover:bg-surface-2 coarse:min-h-11"
              >
                <MessageSquareText className="h-4 w-4" aria-hidden />
                Rozhovory
              </Link>
              <Link
                to={`/zarizeni/${encodeURIComponent(d.id)}`}
                className="inline-flex min-h-9 items-center gap-2 rounded border border-border-strong bg-surface-1 px-3.5 font-medium hover:bg-surface-2 coarse:min-h-11"
              >
                <Settings2 className="h-4 w-4" aria-hidden />
                Nastavení medvídka
              </Link>
            </>
          ) : undefined
        }
      >
        {pohled && d ? (
          <div className="flex flex-col gap-5">
            <p>
              <StatusDot tone={pohled.tone} text={stavVeVete(pohled, now)} />
            </p>

            <div className="flex flex-wrap gap-2">
              {pohled.vydan ? (
                <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setVratit(true)}>Vrátit</Button>
              ) : (
                <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setVydat(true)}>Vydat dítěti</Button>
              )}
              <Button icon={<Search className="h-4 w-4" />} onClick={() => void najit()} disabled={!online} title={online ? undefined : 'Medvídek je offline'}>
                Najít medvídka
              </Button>
            </div>
            {!online ? <p className="-mt-2 text-sm text-text-muted">Najít medvídka jde jen u medvídka, který je online.</p> : null}

            <dl>
              <Radek label="Dítě">{detiText(d)}</Radek>
              <Radek label="Vyšetření">{vysetreniText(d)}</Radek>
              <Radek label="Paměť">{d.pamet.length > 0 ? `${d.pamet.length} ${d.pamet.length === 1 ? 'fakt' : d.pamet.length < 5 ? 'fakty' : 'faktů'}` : CHYBI}</Radek>
              <Radek label="Naposledy viděn">
                <time>{videnoText(pohled, now)}</time>
              </Radek>
              <Radek label="Hlasitost">
                <span className="inline-flex items-center gap-1">
                  <Button variant="secondary" className="!min-w-9 !px-2" aria-label="Ztišit o 5 %" onClick={() => void hlasitost(-5)} icon={<Minus className="h-4 w-4" />} />
                  <span className="num w-14 text-center">{hlasitostHodnota != null ? `${hlasitostHodnota} %` : CHYBI}</span>
                  <Button variant="secondary" className="!min-w-9 !px-2" aria-label="Zesílit o 5 %" onClick={() => void hlasitost(5)} icon={<Plus className="h-4 w-4" />} />
                </span>
              </Radek>
              <Radek label="Baterie">{CHYBI}</Radek>
              <Radek label="Firmware">{s?.fw ?? (d.firmware_verze || CHYBI)}</Radek>
              <Radek label="Wi-Fi signál">{s?.rssi != null ? <span className="num">{s.rssi} dBm</span> : CHYBI}</Radek>
              <Radek label="Adresa v síti">{s?.ip ?? CHYBI}</Radek>
              <Radek label="Poslední aktualizace">
                {s?.ota ? `${s.ota.ok ? 'Povedla se' : 'Selhala'}: ${s.ota.zprava}` : CHYBI}
              </Radek>
            </dl>

            {technik ? (
              <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                <Button variant="secondary" icon={<Eraser className="h-4 w-4" />} onClick={() => setOdparovat(true)}>Odpárovat</Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </SidePanel>

      <VydatDialog open={vydat} onClose={() => setVydat(false)} zarizeni={d ?? null} volni={volni} />

      <ConfirmDialog
        open={vratit}
        title="Vrátit medvídka?"
        text={`Smaže se jméno a věk dítěte, paměť medvídka, přepisy rozhovorů a souhrn dne. Údaje nejdou obnovit. Po vrácení medvídka očistěte.`}
        confirmLabel="Vrátit a smazat údaje"
        danger
        busy={busy}
        onCancel={() => setVratit(false)}
        onConfirm={() => void potvrditVraceni()}
      />
      <ConfirmDialog
        open={odparovat}
        title="Odpárovat medvídka?"
        text="Medvídek zapomene token a přestane se aplikaci hlásit. Znovu se připojí, až ho technik spáruje."
        confirmLabel="Odpárovat"
        danger
        busy={busy}
        onCancel={() => setOdparovat(false)}
        onConfirm={() => void potvrditOdparovani()}
      />
    </>
  );
}
