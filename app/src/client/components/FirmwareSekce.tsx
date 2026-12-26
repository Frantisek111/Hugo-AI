import { useId, useRef, useState } from 'react';
import { RefreshCw, Trash2, Upload } from 'lucide-react';
import { api } from '../api';
import { usePohledy } from '../hooks/usePohledy';
import { BEZ_SPOJENI, VYPNUTO, cilAktualizace, duvodBezAktualizace, najitVerzi, platnaVerze, type Verze, type Vyber } from '../lib/firmware';
import { datumCas } from '../lib/format';
import { KontrolaFirmwaru, Otisk, chybaZapisuFirmwaru, usePrehledFirmwaru } from '../screens/Zarizeni/FirmwareDialog';
import { Banner, Button, IconButton, StatusDot, cn, useToast } from '../ui';
import { SettingsSection } from './SettingsSection';

const MAX_BAJTU = 3 * 1024 * 1024;

/** Přehled pro správce. Před každou změnou projde výběr samostatnou kontrolou. */
export function FirmwareSekce() {
  const toast = useToast();
  const { pohledy } = usePohledy();
  const { spravce, zive, prehled, chyba, obnovit } = usePrehledFirmwaru();
  const vstup = useRef<HTMLInputElement>(null);
  const popis = useId();
  const [volba, setVolba] = useState<Verze | null>(null);
  const [vyber, setVyber] = useState<Vyber | null>(null);
  const [nahravam, setNahravam] = useState(false);
  const [chybaNahrani, setChybaNahrani] = useState('');
  const soubory = prehled?.soubory ?? [];
  const verze = najitVerzi(soubory, volba);
  const cile = pohledy.map(cilAktualizace).filter((c) => c !== null);

  async function nahrat(soubor: File | undefined) {
    if (!soubor || !prehled?.povoleno || nahravam || vyber) return;
    if (vstup.current) vstup.current.value = '';
    if (!soubor.name.toLowerCase().endsWith('.bin') || !soubor.size || soubor.size > MAX_BAJTU) {
      toast.show({ tone: 'warn', text: 'Vyberte neprázdný soubor .bin o velikosti nejvýše 3 MB.' });
      return;
    }
    setChybaNahrani('');
    setNahravam(true);
    try {
      const s = await api.firmwareNahrat(soubor);
      if (!vstup.current) return;
      setVolba(platnaVerze(s) ? s : null);
      obnovit();
      toast.show({ tone: 'ok', text: `Soubor ${s.soubor} je uložený v Centru.` });
    } catch (e) {
      if (vstup.current) setChybaNahrani(chybaZapisuFirmwaru(e, 'nahrat'));
    } finally {
      setNahravam(false);
    }
  }

  if (!spravce) return null;
  return (
    <SettingsSection id="s-firmware-ota" title="Firmware">
      {!zive ? <p role="status">{BEZ_SPOJENI}</p>
        : chyba ? <Banner tone="danger" action={<Button onClick={obnovit}>Zkusit znovu</Button>}>{chyba}</Banner>
        : !prehled ? <p role="status">Načítám přehled firmwaru…</p>
        : !prehled.povoleno ? <p role="status" className="text-text-muted">{VYPNUTO}</p>
        : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={vstup} type="file" accept=".bin" hidden aria-label="Soubor s firmwarem" onChange={(e) => void nahrat(e.target.files?.[0])} />
              <Button icon={<Upload className="h-4 w-4" />} loading={nahravam} onClick={() => vstup.current?.click()}>
                Nahrát soubor .bin
              </Button>
              <span className="text-text-muted">Nejvýše 3 MB</span>
              <Button className="sm:ml-auto" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} disabled={nahravam}
                onClick={() => { setChybaNahrani(''); obnovit(); }}>
                Obnovit seznam
              </Button>
            </div>
            {chybaNahrani && <Banner tone="warn">{chybaNahrani}</Banner>}
            {soubory.length === 0 ? <p className="text-text-muted">Zatím tu není žádný firmware. Nahrajte první soubor .bin.</p> : (
              <fieldset disabled={nahravam} className="flex min-w-0 flex-col gap-3">
                <legend className="mb-2 font-medium">Vyberte soubor pro aktualizaci</legend>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {soubory.map((s) => {
                    const vybrano = verze?.soubor === s.soubor;
                    const obraz = platnaVerze(s) ? s : null;
                    return (
                      <li key={s.soubor} className={cn('flex items-center gap-2 px-3 py-2', vybrano && 'bg-accent-soft')}>
                        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <input type="radio" name="firmware" disabled={!obraz} checked={vybrano} onChange={() => setVolba(obraz)}
                            className="h-4 w-4 shrink-0 accent-accent" />
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            <span className="block font-medium">{s.soubor}</span>
                            <span className="block text-sm text-text-muted num">{s.velikost.toLocaleString('cs-CZ')} B · {datumCas(s.nahrano)}</span>
                            {!obraz && <span className="text-warn-ink">Chybí platný otisk SHA-256</span>}
                          </span>
                        </label>
                        <IconButton label={`Smazat ${s.soubor}`} icon={<Trash2 className="h-4 w-4" />} disabled={!obraz}
                          onClick={() => obraz && setVyber({ druh: 'smazat', soubor: obraz, cile: [] })} />
                      </li>
                    );
                  })}
                </ul>
                {verze && <Otisk verze={verze} podrobnosti={false} />}
              </fieldset>
            )}
            {volba && !verze && <Banner tone="warn">Vybraný soubor se změnil nebo už není dostupný. Vyberte soubor znovu.</Banner>}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base">Medvídci na oddělení</h3>
                <Button variant="primary" disabled={nahravam || !verze || !cile.length}
                  onClick={() => verze && setVyber({ druh: 'davka', soubor: verze, cile })}>
                  Zkontrolovat všechny ({cile.length})
                </Button>
              </div>
              <p className="text-sm text-text-muted">Aktualizovat lze jen připojené medvídky v klidu bez aktivní návštěvy. Před odesláním zkontrolujete seznam i verzi.</p>
              {!pohledy.length ? <p>V tomto výběru nejsou žádní medvídci.</p> : (
                <ul aria-label="Dostupnost pro aktualizaci" className="divide-y divide-border rounded-lg border border-border">
                  {pohledy.map((p) => {
                    const cil = cilAktualizace(p);
                    const duvod = duvodBezAktualizace(p);
                    return (
                      <li key={p.device.id} className="grid items-center gap-2 p-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:gap-4">
                        <div className="min-w-0">
                          <p className="font-medium">{p.device.nazev}</p>
                          <p className="text-sm text-text-muted num">{[p.device.oddeleni, p.device.umisteni].filter(Boolean).join(' · ')}</p>
                          <p className="text-sm text-text-muted num">Firmware {p.spojeni?.fw || '—'}</p>
                        </div>
                        <div id={popis + p.device.id}>
                          <StatusDot tone={duvod && p.tone === 'ok' ? 'warn' : p.tone} text={duvod ?? 'Připraven'} />
                        </div>
                        <Button aria-label={`Aktualizovat – ${p.device.nazev}`} aria-describedby={popis + p.device.id} disabled={nahravam || !verze || !cil}
                          onClick={() => cil && verze && setVyber({ druh: 'jeden', soubor: verze, cile: [cil] })}>
                          Aktualizovat
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      {vyber && <KontrolaFirmwaru vyber={vyber} onClose={() => setVyber(null)} poSmazani={() => {
        setVyber(null);
        if (volba?.soubor === vyber.soubor?.soubor) setVolba(null);
        obnovit();
        toast.show({ tone: 'ok', text: 'Soubor byl smazán z Centra.' });
      }} />}
    </SettingsSection>
  );
}
