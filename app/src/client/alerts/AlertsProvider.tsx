import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { UROVEN_PORADI, type Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { useLive, useSseEvent } from '../hooks/useLive';
import { Dialog, PinForm, useToast } from '../ui';
import { zapamatovatJmeno } from '../ui/PinGate';
import { ukazOznameni } from './oznameni';
import { useZtlumeni } from './ztlumeni';
import { odemknoutZvukPriInterakci, pipnout, spustitAlarm, stavZvuku, zastavitAlarm, type StavZvuku } from './zvuk';

/** Jak dlouho po převzetí zůstane uklidňující potvrzení v horní části obrazovky. */
const POTVRZENI_MS = 10 * 60_000;

interface AlertsCtx {
  /** všechna upozornění ze snapshotu: nevyřízená a převzatá za posledních 24 h, od nejzávažnějších */
  vsechna: Upozorneni[];
  /** čekají na převzetí */
  nova: Upozorneni[];
  /** nevyřízená nalehave – červený pruh */
  nalehave: Upozorneni[];
  /** nedávno převzatá nalehave – potvrzení v pruhu */
  prevzata: Upozorneni[];
  zvuk: StavZvuku;
  /** globální přepínač zvuku v Nastavení (nastaveni.upozorneni.zvuk) */
  zvukZapnut: boolean;
  skryt: (id: string) => void;
  /** převezme upozornění; vrátí true při úspěchu. Když vypršela relace, otevře okno s PINem a zkusí to znovu. */
  prevzit: (u: Upozorneni, jmeno: string) => Promise<boolean>;
}

const Ctx = createContext<AlertsCtx | null>(null);

export function useAlerts(): AlertsCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAlerts: chybí <AlertsProvider>');
  return c;
}

/** Popis může být z důvodu soukromí vynechaný (prázdný); toast pak řekne, kde si podrobnosti přečíst. */
export const POPIS_NAHRADA = 'Podrobnosti uvidíte po přihlášení v Upozornění.';
export const popisNeboNahrada = (u: Pick<Upozorneni, 'popis'>) => (u.popis?.trim() ? u.popis : POPIS_NAHRADA);

export function seraditUpozorneni(l: Upozorneni[]): Upozorneni[] {
  return [...l].sort((a, b) => {
    if (a.stav !== b.stav) return a.stav === 'nove' ? -1 : 1;
    const d = UROVEN_PORADI[b.uroven] - UROVEN_PORADI[a.uroven];
    return d !== 0 ? d : b.cas.localeCompare(a.cas);
  });
}

export function AlertsProvider({ children }: { children: ReactNode }) {
  const { snapshot } = useLive();
  const toast = useToast();
  const [skryta, setSkryta] = useState<Set<string>>(new Set());
  const [zvuk, setZvuk] = useState<StavZvuku>(stavZvuku());
  const [cekajici, setCekajici] = useState<{ u: Upozorneni; jmeno: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    odemknoutZvukPriInterakci();
    const t = window.setInterval(() => {
      setNow(Date.now());
      setZvuk(stavZvuku());
    }, 5000);
    return () => window.clearInterval(t);
  }, []);

  const zdroj = snapshot?.upozorneni;
  const vsechna = useMemo(() => seraditUpozorneni(zdroj ?? []), [zdroj]);
  const nova = useMemo(() => vsechna.filter((u) => u.stav === 'nove'), [vsechna]);
  const nalehave = useMemo(() => nova.filter((u) => u.uroven === 'nalehave'), [nova]);
  const prevzata = useMemo(
    () =>
      vsechna.filter(
        (u) => u.uroven === 'nalehave' && u.stav === 'prevzato' && !skryta.has(u.id) && u.prevzato_cas != null && now - new Date(u.prevzato_cas).getTime() < POTVRZENI_MS,
      ),
    [vsechna, skryta, now],
  );

  // Opakovaný zvuk, dokud je nějaké naléhavé upozornění nepřevzaté. Po eskalaci rychleji a hlasitěji.
  const zvukZapnut = snapshot?.nastaveni.upozorneni.zvuk ?? true;
  const eskalace = nalehave.some((u) => u.eskalovano);
  // Ztlumení platí jen pro tento počítač; eskalované naléhavé upozornění zazní vždy (bezpečí pacienta).
  const { ztlumeno } = useZtlumeni();
  const smiHrat = zvukZapnut && (!ztlumeno || eskalace);
  const jeNalehave = nalehave.length > 0;
  useEffect(() => {
    if (jeNalehave && smiHrat) spustitAlarm(eskalace ? 'eskalace' : 'normalni');
    else zastavitAlarm();
    return zastavitAlarm;
  }, [jeNalehave, eskalace, smiHrat]);

  // Okamžitá reakce na nové upozornění (toast, pípnutí, oznámení prohlížeče)
  useSseEvent<{ akce: 'nove' | 'zmena'; upozorneni: Upozorneni }>('upozorneni', ({ akce, upozorneni: u }) => {
    if (akce !== 'nove') return;
    const kde = [u.nazev_zarizeni, u.umisteni].filter(Boolean).join(', ');
    if (u.uroven === 'dulezite') {
      toast.show({ tone: 'warn', text: `Důležité upozornění: ${kde}. ${popisNeboNahrada(u)}`, durationMs: 12000 });
      if (zvukZapnut && !ztlumeno) pipnout();
      ukazOznameni(u);
    } else if (u.uroven === 'info') {
      toast.show({ tone: 'info', text: `${kde}: ${popisNeboNahrada(u)}`, durationMs: 8000 });
    } else {
      ukazOznameni(u);
    }
  });

  const skryt = useCallback((id: string) => setSkryta((s) => new Set(s).add(id)), []);

  const odeslat = useCallback(
    async (u: Upozorneni, jmeno: string): Promise<boolean> => {
      try {
        await api.prevzit(u.id, jmeno);
        zapamatovatJmeno(jmeno);
        toast.show({ tone: 'ok', text: `Upozornění z ${u.nazev_zarizeni} převzal(a) ${jmeno}.` });
        return true;
      } catch (e) {
        if (e instanceof ApiChyba && e.status === 401) {
          setCekajici({ u, jmeno });
          return false;
        }
        toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Upozornění se nepodařilo převzít. Zkuste to znovu.' });
        return false;
      }
    },
    [toast],
  );

  const hodnota = useMemo<AlertsCtx>(
    () => ({ vsechna, nova, nalehave, prevzata, zvuk, zvukZapnut, skryt, prevzit: odeslat }),
    [vsechna, nova, nalehave, prevzata, zvuk, zvukZapnut, skryt, odeslat],
  );

  return (
    <Ctx.Provider value={hodnota}>
      {children}
      <Dialog
        open={cekajici != null}
        onClose={() => setCekajici(null)}
        title="Přihlaste se k převzetí"
        description="Převzetí upozornění je potřeba podepsat jménem. Zadejte PIN personálu."
        size="sm"
      >
        <PinForm
          potvrzeni="Přihlásit a převzít"
          onHotovo={() => {
            const k = cekajici;
            setCekajici(null);
            if (k) void odeslat(k.u, k.jmeno);
          }}
        />
      </Dialog>
    </Ctx.Provider>
  );
}
