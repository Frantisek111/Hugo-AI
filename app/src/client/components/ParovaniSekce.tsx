import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link2, Unlink } from 'lucide-react';
import type { CekajiciMedvidek } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { usePohledy } from '../hooks/usePohledy';
import { useUcet } from '../ucty/ucet';
import { relativniCas } from '../lib/format';
import { stavVeVete } from '../lib/zarizeni';
import {
  cilParovani, duvodOdparovani, overitZadost, puvodniZaznam, ziveParovani, zmenenyCil, type CilParovani,
} from '../lib/parovani';
import { Banner, Button, Dialog, StatusDot, useToast } from '../ui';
import { ParovaniDialog } from './ParovaniDialog';
import { SettingsSection } from './SettingsSection';

const bezSpojeni = 'Čekáme na aktuální seznam z Centra. Párování zatím nelze změnit.';

function Popis({ cil }: { cil: CilParovani }) {
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <p className="font-medium">{cil.nazev} <span className="font-normal text-text-muted">({cil.id})</span></p>
      <p className="text-text-muted [text-wrap:pretty]">{[cil.oddeleni, cil.umisteni].filter(Boolean).join(', ') || 'Bez oddělení'}</p>
      {cil.sparovany && <p className="num">MAC {cil.mac || '—'}</p>}
    </div>
  );
}

export function ParovaniSekce() {
  const { vse, now, snapshot } = usePohledy();
  const { spojeni } = useLive();
  const { uzivatel, zamceno } = useUcet();
  const [parovat, setParovat] = useState<CekajiciMedvidek | null>(null);
  const [odparovat, setOdparovat] = useState<CilParovani | null>(null);
  const popis = useId();
  if (zamceno || uzivatel?.role !== 'spravce' || uzivatel.musi_zmenit_heslo) return null;
  const zive = ziveParovani(snapshot, spojeni === 'pripojeno', true);
  const cekajici = snapshot?.cekajiciNaParovani ?? [];
  const cile = vse.map(cilParovani);
  const sparovani = vse.filter((p) => p.spojeni);
  const volne = cile.filter((c) => !c.sparovany);
  const aktualni = cile.find((c) => c.id === odparovat?.id);
  const duvod = (c: CilParovani) => duvodOdparovani(c, cekajici);

  return (
    <SettingsSection
      id="s-parovani"
      title="Párování medvídků"
      description="Před spárováním porovnejte adresu MAC na medvídkovi s adresou v žádosti."
    >
      {!zive && <Banner tone="warn">{bezSpojeni}</Banner>}
      {snapshot?.spojeni && <>
        <div className="flex flex-col gap-2">
          <h3 className="text-base">Čekají na spárování ({cekajici.length})</h3>
          {!cekajici.length ? (
            <p className="text-text-muted">Žádný medvídek nečeká. Zapněte ho a připojte ke stejné síti jako HUGO Centrum.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {cekajici.map((c) => {
                const puvodni = puvodniZaznam(cile, c.mac);
                return (
                  <li key={c.mac + c.od} className="grid items-center gap-2 px-3 py-3 sm:grid-cols-[1fr_auto]">
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <p className="font-semibold num">MAC {c.mac}</p>
                      <p className="text-text-muted">IP {c.ip || '—'} · Firmware {c.fw || '—'} · Připojen {relativniCas(c.od, now).toLocaleLowerCase('cs')}</p>
                      {puvodni && <p>Obnovení pro {puvodni.nazev} ({puvodni.id})</p>}
                    </div>
                    <Button variant="primary" icon={<Link2 className="h-4 w-4" />}
                      disabled={!zive || !!overitZadost(c, cekajici)} aria-label={`Spárovat medvídka ${c.mac}`}
                      onClick={() => setParovat(c)}>Spárovat</Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-base">Spárovaní medvídci ({sparovani.length})</h3>
          {!sparovani.length ? <p className="text-text-muted">Zatím žádný spárovaný medvídek.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {sparovani.map((p) => {
                const cil = cilParovani(p);
                const prekazka = duvod(cil);
                return (
                  <li key={cil.id} className="grid items-center gap-2 px-3 py-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:gap-4">
                    <Popis cil={cil} />
                    <div id={popis + cil.id} className="min-w-0">
                      <StatusDot tone={p.tone} text={stavVeVete(p, now)} />
                      {prekazka && prekazka !== p.stavText + '.' && <p className="text-sm text-text-muted">{prekazka}</p>}
                    </div>
                    <Button icon={<Unlink className="h-4 w-4" />} disabled={!zive || !!prekazka}
                      aria-describedby={popis + cil.id} aria-label={`Odpárovat medvídka ${cil.nazev}`}
                      onClick={() => setOdparovat(cil)}>Odpárovat</Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {!!volne.length && (
          <div className="flex flex-col gap-2">
            <h3 className="text-base">Nespárované záznamy ({volne.length})</h3>
            <p className="text-text-muted">Volný záznam můžete vybrat při párování nového medvídka.</p>
            <ul className="divide-y divide-border">
              {volne.map((c) => (
                <li key={c.id} className="py-2">
                  <Popis cil={c} />
                  {c.vydan && <p className="text-sm text-warn-ink">Nejdřív vraťte medvídka a ověřte smazání paměti.</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </>}
      <ParovaniDialog open={!!parovat} onClose={() => setParovat(null)} medvidek={parovat} />
      {odparovat && <Odparovani cil={odparovat} spravce={uzivatel.id} zavrit={() => setOdparovat(null)}
        zmena={!zive ? bezSpojeni : zmenenyCil(odparovat, aktualni)
          ? 'Záznam se mezitím změnil. Před odpárováním ho znovu zkontrolujte.' : duvod(odparovat)} />}
    </SettingsSection>
  );
}

function Odparovani({ cil, spravce, zmena, zavrit }: {
  cil: CilParovani; spravce: string; zmena: string; zavrit: () => void;
}) {
  const toast = useToast();
  const [otevrel] = useState(spravce);
  const [chyba, setChyba] = useState('');
  const [busy, setBusy] = useState(false);
  const probiha = useRef(false);
  const zrusit = useRef<HTMLButtonElement>(null);
  const blokace = chyba || zmena || (otevrel !== spravce ? 'Přihlášený správce se změnil.' : '');
  useLayoutEffect(() => {
    if (blokace && !busy) {
      setChyba(blokace);
      zrusit.current?.focus();
    }
  }, [blokace, busy]);

  async function potvrdit() {
    if (probiha.current || blokace) return;
    probiha.current = true;
    setBusy(true);
    try {
      await api.odparovat(cil.id);
      toast.show({ tone: 'ok', text: `${cil.nazev} už nemá přístup k Centru. Smazání paměti není potvrzené.` });
      zavrit();
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Odpárování se nezdařilo. Zkontrolujte seznam medvídků.');
    } finally {
      probiha.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open title="Odpárovat medvídka?" size="sm" onClose={() => { if (!probiha.current) zavrit(); }}
      footer={<>
        <Button ref={zrusit} autoFocus disabled={busy} onClick={zavrit}>{blokace && !busy ? 'Zavřít' : 'Zrušit'}</Button>
        {(!blokace || busy) && <Button variant="danger" loading={busy} onClick={potvrdit}>Odpárovat</Button>}
      </>}>
      <Popis cil={cil} />
      {blokace && !busy ? <Banner tone="warn">{blokace}</Banner> : (
        <p>Medvídek ztratí přístup k Centru. {!cil.pripojen && 'Teď je offline. '}Odpárování nepotvrzuje smazání paměti.</p>
      )}
    </Dialog>
  );
}
