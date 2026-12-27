import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useLive } from '../hooks/useLive';
import { usePredani, type PredaniMedvidka } from '../hooks/usePredani';
import { pohledZarizeni, type PohledZarizeni } from '../lib/zarizeni';
import { useToast } from '../ui';

const Kontext = createContext<(PredaniMedvidka & { vse: PohledZarizeni[] }) | null>(null);

/** Při změně návštěvy zaniká i její formulář. Hlášení musí přežít až do odpovědi Centra. */
export function PredaniProvider({ children }: { children: ReactNode }) {
  const { snapshot } = useLive();
  const seznam = useMemo(() => snapshot?.zarizeni.map((d) => pohledZarizeni(d, snapshot)) ?? [], [snapshot]);
  const predani = usePredani(seznam);
  const vse = predani.blokovane.size ? seznam.map((p): PohledZarizeni => predani.blokovane.has(p.device.id)
    ? { ...p, cekaNaPredani: true, stavText: 'Čeká na potvrzení předání', tone: 'warn' } : p) : seznam;
  const toast = useToast();
  const zobrazene = useRef(new Map<symbol, { id: number; text: string }>());

  useLayoutEffect(() => {
    const mapa = zobrazene.current;
    for (const [klic, zprava] of mapa) {
      if (!predani.zpravy.some((z) => z.pokus === klic)) {
        toast.dismiss(zprava.id);
        mapa.delete(klic);
      }
    }
    for (const z of predani.zpravy) {
      const minula = mapa.get(z.pokus);
      const text = `${z.nazev} · ${z.text}` + (z.zaostava ? ' Pokud se přehled nezmění, obnovte stránku a zkontrolujte medvídka.' : '');
      if (minula?.text === text) continue;
      if (minula) toast.dismiss(minula.id);
      const id = toast.show({
        text, priZavreni: z.zavrit,
        tone: z.stav === 'potvrzeno' ? 'ok' : z.stav === 'nejiste' ? 'danger' : 'warn',
        durationMs: z.stav === 'potvrzeno' ? 12_000 : 0,
      });
      mapa.set(z.pokus, { id, text });
    }
  }, [predani.zpravy, toast]);

  return <Kontext.Provider value={{ ...predani, vse }}>{children}</Kontext.Provider>;
}

export function usePredaniMedvidka() {
  const hodnota = useContext(Kontext);
  if (!hodnota) throw new Error('Chybí společný přehled předávání medvídků.');
  return hodnota;
}
