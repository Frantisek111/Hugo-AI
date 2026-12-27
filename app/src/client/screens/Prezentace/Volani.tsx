/**
 * Přivolání sestry na plátně: krátké červené bliknutí přes celou obrazovku a karta, která zůstane, dokud někdo
 * neklikne „Jdu tam“. Zvuk hraje z AlertsProvider (nejde ztlumit). Celoobrazovkové přivolání by prezentaci zakrylo,
 * proto se tady neukazuje; na zamčené obrazovce ho ale PrezentaceScreen vrátí.
 */
import { useEffect, useRef, useState } from 'react';
import { BellRing, Check, DoorOpen, Hand, HandHelping } from 'lucide-react';
import { UPOZORNENI_Z_DOMOVA, UROVEN_POPIS, type Upozorneni } from '@shared/udalosti';
import type { Device } from '@shared/schema';
import { popisNeboNahrada, useAlerts } from '../../alerts/AlertsProvider';
import { VyreseniDialog } from '../../alerts/PrivolaniOverlay';
import { useReakce } from '../../alerts/reakce';
import { jakDlouho, jePrivolani, mimoNavstevu, popisMedvidka } from '../../alerts/privolani';
import { jenCas } from '../../lib/format';
import { Button, TONE_SOFT, cn } from '../../ui';
import type { KartaUpozorneni } from './model';

export const ZABLESK_MS = 2600;
/** stisk těsně po objevení karty nikoho neposílá (stejně jako u celoobrazovkového přivolání) */
const OCHRANA_MS = 800;

const velkeTlacitko = 'min-h-[3.6rem] min-w-[14rem] px-[1.5rem] text-[1.6rem]';
const kratce = (iso: string) => jenCas(iso).slice(0, 5);

/** Celá obrazovka na okamžik zčervená. Nic nezachytává: klepnutí i mezerník projdou skrz. */
export function Zablesk({ kdo, onKonec }: { kdo: string; onKonec: () => void }) {
  const koren = useRef<HTMLDivElement>(null);
  const konec = useRef(onKonec);
  konec.current = onKonec;

  useEffect(() => {
    const el = koren.current;
    // rychlý nástup, jedno mírné pohasnutí a zmizení (žádné rychlé blikání); při omezeném pohybu jen stálá červená plocha
    if (el && typeof el.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.animate(
        [{ opacity: 0 }, { opacity: 1, offset: 0.07 }, { opacity: 1, offset: 0.4 }, { opacity: 0.86, offset: 0.5 }, { opacity: 1, offset: 0.6 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }],
        { duration: ZABLESK_MS, easing: 'linear', fill: 'forwards' },
      );
    }
    const t = window.setTimeout(() => konec.current(), ZABLESK_MS);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div ref={koren} role="alert" className="pointer-events-none fixed inset-0 z-[90] flex flex-col items-center justify-center gap-[1.5rem] bg-danger px-[3rem] text-center text-danger-fg">
      <BellRing className="h-[8rem] w-[8rem]" aria-hidden />
      <p className="text-[8rem] font-semibold leading-none">Volá sestru</p>
      <p className="text-[3.5rem] font-medium leading-tight">{kdo}</p>
    </div>
  );
}

function useTed(ms = 1000): number {
  const [ted, setTed] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTed(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return ted;
}

function Vola({ u, dite, dalsich }: { u: Upozorneni; dite: Device | undefined; dalsich: number }) {
  const { jduTam } = useAlerts();
  const ted = useTed();
  const reakce = useReakce(u.id, 'jdu');
  const busy = !!reakce?.ceka;
  const zobrazeno = useRef(Date.now());
  const cervena = u.uroven === 'nalehave' || u.eskalovano;
  const Ikona = mimoNavstevu(u) ? Hand : DoorOpen;

  async function jit() {
    if (busy || Date.now() - zobrazeno.current < OCHRANA_MS) return;
    await jduTam(u);
  }

  return (
    <article
      aria-label={u.domov ? UPOZORNENI_Z_DOMOVA : 'Přivolání sestry'}
      className={cn(
        'flex shrink-0 flex-col gap-[0.5rem] rounded-lg p-[0.9rem_1.1rem]',
        cervena ? 'bg-danger text-danger-fg' : 'border-4 border-warn bg-surface-1 text-text',
        u.eskalovano && 'privolani-eskalace',
      )}
    >
      <p className="flex items-start gap-[0.7rem] text-[1.9rem] font-semibold leading-tight">
        <BellRing className="mt-[0.15rem] h-[1.9rem] w-[1.9rem] shrink-0" aria-hidden />
        <span>{u.domov ? UPOZORNENI_Z_DOMOVA : `${popisMedvidka(u, dite)} volá sestru`}</span>
      </p>
      <p className="line-clamp-2 text-[1.5rem] leading-snug">{u.domov ? popisMedvidka(u) : popisNeboNahrada(u)}</p>
      {u.eskalovano ? <p className="text-[1.4rem] font-semibold leading-snug">{mimoNavstevu(u) ? 'Upozornění zatím nikdo nepřevzal.' : 'Nikdo zatím nejde.'} Vidí to i správce a všechna oddělení.</p> : null}
      {reakce?.ceka === false && <p role="alert" className="text-[1.4rem] font-semibold">{reakce.chyba}</p>}
      <div className="mt-[0.2rem] flex flex-wrap items-center gap-x-[1.2rem] gap-y-[0.5rem]">
        {/* vlastní tlačítko: na červené kartě musí být bílé; fokus se na něj sám nikdy nepřesune */}
        <button
          type="button"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={() => void jit()}
          className={cn(
            'inline-flex items-center justify-center gap-[0.5rem] rounded font-semibold disabled:opacity-60',
            velkeTlacitko,
            cervena ? 'bg-surface-1 text-danger-ink hover:bg-surface-2' : 'bg-accent text-accent-fg hover:bg-accent-hover',
          )}
        >
          <Ikona className="h-[1.6rem] w-[1.6rem]" aria-hidden />
          {mimoNavstevu(u) ? 'Přebírám' : 'Jdu tam'}
        </button>
        <span className="num text-[1.4rem]">
          {UROVEN_POPIS[u.uroven]}, čeká {jakDlouho(u.cas, ted)}
          {dalsich > 0 ? `, další přivolání: ${dalsich}` : ''}
        </span>
      </div>
    </article>
  );
}

const RAMECEK = 'flex shrink-0 flex-col gap-[0.35rem] rounded-lg border bg-surface-1 p-[0.9rem_1.1rem]';

/** FÁZE 6: „Dítě prosí“ na plátně – oranžově, vzkaz velkým písmem, bez červeného bliknutí. „Vyřizuji“ = Jdu tam. */
function ProsbaVelka({ u, dite, dalsich }: { u: Upozorneni; dite: Device | undefined; dalsich: number }) {
  const { jduTam } = useAlerts();
  const ted = useTed();
  const [busy, setBusy] = useState(false);
  const zobrazeno = useRef(Date.now());

  async function vyrizuji() {
    if (busy || Date.now() - zobrazeno.current < OCHRANA_MS) return;
    setBusy(true);
    await jduTam(u);
    setBusy(false);
  }

  return (
    <article aria-label="Dítě prosí" className={cn(RAMECEK, 'border-4 border-warn bg-warn/15')}>
      <p className="flex flex-wrap items-center gap-[0.8rem] text-[1.5rem] font-semibold text-warn-ink">
        <HandHelping className="h-[2rem] w-[2rem]" aria-hidden />
        <span>Dítě prosí</span>
        <span className="font-normal text-text-muted">{popisMedvidka(u, dite)}</span>
      </p>
      <p className="line-clamp-2 text-[2.4rem] font-semibold leading-tight">{popisNeboNahrada(u)}</p>

      <div className="flex flex-wrap items-center gap-[1rem]">
        <Button variant="primary" size="lg" icon={<HandHelping className="h-[1.5rem] w-[1.5rem]" />} className={velkeTlacitko} loading={busy} onClick={() => void vyrizuji()}>
          Vyřizuji
        </Button>
        <span className="text-[1.4rem] text-text-muted">čeká {jakDlouho(u.cas, ted)}{dalsich > 0 ? `, další prosby: ${dalsich}` : ''}</span>
      </div>
    </article>
  );
}

/** Vpravo dole: čekající přivolání, nebo kdo jde, nebo poslední upozornění vybraného medvídka. */
export function KartaDole({ karta, zarizeni }: { karta: KartaUpozorneni; zarizeni: Device[] }) {
  const [vyresitId, setVyresit] = useState<string | null>(null);
  const vyresit = karta.typ === 'jde' && karta.u.id === vyresitId ? karta.u : null;
  useEffect(() => { if (!vyresit) setVyresit(null); }, [vyresit]);
  const diteU = (u: Upozorneni) => mimoNavstevu(u) ? undefined : zarizeni.find((d) => d.id === u.zarizeni);

  let obsah;
  if (karta.typ === 'vola') {
    obsah = <Vola key={karta.u.id} u={karta.u} dite={diteU(karta.u)} dalsich={karta.dalsich} />;
  } else if (karta.typ === 'prosba') {
    obsah = <ProsbaVelka key={karta.u.id} u={karta.u} dite={diteU(karta.u)} dalsich={karta.dalsich} />;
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
          <Button size="lg" icon={<Check className="h-[1.5rem] w-[1.5rem]" />} className={velkeTlacitko} onClick={() => setVyresit(u.id)}>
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
        <p className="text-[1.4rem] leading-snug text-text-muted">Když Hugo zavolá sestru, objeví se to tady a obrazovka zčervená.</p>
      </article>
    );
  }

  return (
    <>
      {obsah}
      <VyreseniDialog key={vyresit?.id} u={vyresit} onClose={() => setVyresit(null)} />
    </>
  );
}
