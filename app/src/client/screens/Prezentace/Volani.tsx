/** Plátno ukazuje běžnou prosbu, převzetí nebo historii. Čekající přivolání obsluhuje PrivolaniOverlay. */
import { useEffect, useRef, useState } from 'react';
import { Check, HandHelping } from 'lucide-react';
import { UPOZORNENI_Z_DOMOVA, UROVEN_POPIS, type Upozorneni } from '@shared/udalosti';
import type { Device } from '@shared/schema';
import { popisNeboNahrada, useAlerts } from '../../alerts/AlertsProvider';
import { VyreseniDialog } from '../../alerts/PrivolaniOverlay';
import { klicAkce, useReakce } from '../../alerts/reakce';
import { jakDlouho, jePrivolani, mimoNavstevu, popisMedvidka } from '../../alerts/privolani';
import { jenCas } from '../../lib/format';
import { Button, TONE_SOFT, cn } from '../../ui';
import type { KartaUpozorneni } from './model';

/** Nechtěné klepnutí těsně po objevení prosby nesmí potvrdit její převzetí. */
const OCHRANA_MS = 800;

const velkeTlacitko = 'min-h-[3.6rem] min-w-[14rem] px-[1.5rem] text-[1.6rem]';
const kratce = (iso: string) => jenCas(iso).slice(0, 5);

function useTed(ms = 1000): number {
  const [ted, setTed] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTed(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return ted;
}

const RAMECEK = 'flex shrink-0 flex-col gap-[0.35rem] rounded-lg border bg-surface-1 p-[0.9rem_1.1rem]';

/** Běžnou prosbu sestra převezme tlačítkem „Vyřizuji“. */
function ProsbaVelka({ u, dite, dalsich }: { u: Upozorneni; dite: Device | undefined; dalsich: number }) {
  const { jduTam, vyresit } = useAlerts();
  const ted = useTed();
  const vola = jePrivolani(u);
  const reakce = useReakce(u.id, vola ? 'jdu' : 'vyreseno', u.revize_vyreseni);
  const busy = !!reakce?.ceka;
  const zobrazeno = useRef(Date.now());

  async function vyrizuji() {
    if (busy || Date.now() - zobrazeno.current < OCHRANA_MS) return;
    if (vola) await jduTam(u);
    else await vyresit(u);
  }

  return (
    <article aria-label="Dítě prosí" className={cn(RAMECEK, 'border-4 border-warn bg-warn/15')}>
      <p className="flex flex-wrap items-center gap-[0.8rem] text-[1.5rem] font-semibold text-warn-ink">
        <HandHelping className="h-[2rem] w-[2rem]" aria-hidden />
        <span>Dítě prosí</span>
        <span className="min-w-0 break-words font-normal text-text-muted">{popisMedvidka(u, dite)}</span>
      </p>
      <p className="break-words text-[2.4rem] font-semibold leading-tight">{popisNeboNahrada(u)}</p>
      {reakce?.ceka === false && <p role="alert" className="break-words text-[1.4rem] font-semibold text-danger-ink">{reakce.chyba}</p>}

      <div className="flex flex-wrap items-center gap-[1rem]">
        <Button variant="primary" size="lg" icon={<HandHelping className="h-[1.5rem] w-[1.5rem]" />} className={velkeTlacitko} loading={busy} onClick={() => void vyrizuji()}>
          {vola ? 'Vyřizuji' : 'Přečteno'}
        </Button>
        <span className="text-[1.4rem] text-text-muted">čeká {jakDlouho(u.cas, ted)}{dalsich > 0 ? `, další prosby: ${dalsich}` : ''}</span>
      </div>
    </article>
  );
}

/** Kartu převzetí lze otevřít i samostatně pro dřívější návštěvu. */
export function KartaDole({ karta, zarizeni }: { karta: KartaUpozorneni; zarizeni: Device[] }) {
  const [vyresit, setVyresit] = useState<Upozorneni | null>(null);
  const aktualni = karta.typ === 'jde' && karta.u.id === vyresit?.id ? karta.u : null;
  useEffect(() => { if (!aktualni) setVyresit(null); }, [aktualni]);
  const diteU = (u: Upozorneni) => mimoNavstevu(u) ? undefined : zarizeni.find((d) => d.id === u.zarizeni);

  let obsah;
  if (karta.typ === 'prosba') {
    obsah = <ProsbaVelka key={klicAkce(karta.u)} u={karta.u} dite={diteU(karta.u)} dalsich={karta.dalsich} />;
  } else if (karta.typ === 'jde') {
    const u = karta.u;
    obsah = (
      <article aria-label={u.domov ? UPOZORNENI_Z_DOMOVA : 'Přivolání sestry'} className={cn(RAMECEK, 'border-ok')}>
        <p className="text-[1.9rem] font-semibold leading-tight text-ok-ink">
          {mimoNavstevu(u) ? 'Převzal/a' : 'Jde'}: {u.jde_kdo ?? u.prevzal ?? 'někdo ze sester'}
          {u.jde_cas ? `, ${kratce(u.jde_cas)}` : ''}
        </p>
        <p className="line-clamp-2 text-[1.5rem] leading-snug">{u.domov ? `Upozornění z domova – ${popisMedvidka(u)}` : u.predchozi ? popisMedvidka(u) : popisNeboNahrada(u)}</p>
        <div>
          <Button size="lg" icon={<Check className="h-[1.5rem] w-[1.5rem]" />} className={velkeTlacitko} onClick={() => setVyresit(u)}>
            Vyřešeno
          </Button>
        </div>
      </article>
    );
  } else if (karta.typ === 'posledni') {
    const u = karta.u;
    obsah = (
      <article aria-label="Poslední upozornění" className={cn(RAMECEK, 'border-border')}>
        <p className="flex flex-wrap items-center gap-[0.8rem] text-[1.4rem] text-text-muted">
          <span>Poslední upozornění</span>
          <span className={cn('rounded-sm border px-[0.5rem] font-medium leading-snug', TONE_SOFT[u.uroven === 'nalehave' ? 'danger' : u.uroven === 'dulezite' ? 'warn' : 'info'])}>
            {UROVEN_POPIS[u.uroven]}
          </span>
          <time dateTime={u.cas} className="ml-auto">{kratce(u.cas)}</time>
        </p>
        <p className="line-clamp-2 shrink-0 text-[1.7rem] font-semibold leading-snug">{popisNeboNahrada(u)}</p>

        <p className="text-[1.4rem] text-text-muted">
          {u.stav === 'vyreseno'
            ? `Vyřešeno${u.vyreseno_kdo ? `: ${u.vyreseno_kdo}` : ''}${u.vyreseno_cas ? `, ${kratce(u.vyreseno_cas)}` : ''}`
            : jePrivolani(u) ? '' : 'Poznámka pro sestru, medvídek nikoho nevolal.'}
        </p>
      </article>
    );
  } else {
    obsah = (
      <article aria-label="Upozornění" className={cn(RAMECEK, 'border-dashed border-border-strong')}>
        <p className="text-[1.7rem] font-semibold">Zatím žádné upozornění</p>
        <p className="text-[1.4rem] leading-snug text-text-muted">Když Hugo zavolá sestru, otevře se okno s přivoláním.</p>
      </article>
    );
  }

  return (
    <>
      {obsah}
      {aktualni && <VyreseniDialog u={vyresit} aktualni={aktualni} onClose={() => setVyresit(null)} />}
    </>
  );
}
