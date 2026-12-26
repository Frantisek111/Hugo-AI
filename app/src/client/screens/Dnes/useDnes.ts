/** Obnovování přehledu a souhrnů jen pro návštěvy, se kterými se obsah obrazovky otevřel. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Snapshot } from '@shared/schema';
import type { Dnes, DnesKarta } from '@shared/udalosti';
import { api, ApiChyba } from '../../api';
import { useSseEvent } from '../../hooks/useLive';

const ODKLAD_MS = 2_000;
/** během živého rozhovoru chodí události pořád – déle než takto obnovení neodkládáme */
const NEJDELE_MS = 10_000;
const DOTAZOVANI_MS = 4_000;

interface ChybaKarty {
  text: string;
  souhrnZ: string | undefined;
}

const zpravaChyby = (e: unknown) => (e instanceof ApiChyba ? e.message : 'Souhrn není dostupný. Zkuste to znovu.');
export const klicKarty = (den: string, k: DnesKarta) => JSON.stringify([den, k.zarizeni, k.navsteva]);

export function useDnes(snapshot: Snapshot, onOdhlasen: () => void) {
  // Obsah má klíč podle přiřazení. Běžné změny stavu medvídka nový dotaz nespouštějí.
  const [prirazeni] = useState(() => new Map(snapshot.zarizeni.map((d) => [d.id, {
    navsteva: snapshot.navstevy?.[d.id]?.id ?? null, oddeleni: d.oddeleni,
    jmeno: d.CHILD_NAME, vek: d.CHILD_AGE, procedura: d.PROCEDURE,
  }])));
  const [data, setData] = useState<Dnes | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [generovane, setGenerovane] = useState<ReadonlySet<string>>(new Set());
  const [chybyKaret, setChybyKaret] = useState<Record<string, ChybaKarty>>({});
  const cteni = useRef<AbortController>();
  const pokusy = useRef(new Map<string, AbortController>());
  const casovac = useRef<number>();
  const cekaOd = useRef<number | null>(null);

  const zrusit = useCallback(() => {
    window.clearTimeout(casovac.current);
    cekaOd.current = null;
    cteni.current?.abort();
    pokusy.current.forEach((p) => p.abort());
    pokusy.current.clear();
  }, []);

  const skryt = useCallback((e?: unknown) => {
    zrusit();
    setData(null);
    setGenerovane(new Set());
    setChybyKaret({});
    setChyba(e === undefined ? null : zpravaChyby(e));
    if (e instanceof ApiChyba && (e.status === 401 || e.status === 423)) onOdhlasen();
  }, [onOdhlasen, zrusit]);

  const nacist = useCallback(async () => {
    if (document.hidden) return;
    cteni.current?.abort();
    const dotaz = new AbortController();
    cteni.current = dotaz;
    try {
      const d = await api.dnes(dotaz.signal);
      if (dotaz.signal.aborted) return;
      const odpovida = d.karty.every((k) => {
        const cil = prirazeni.get(k.zarizeni);
        return cil && cil.navsteva === k.navsteva && cil.oddeleni === k.oddeleni
          && cil.jmeno === k.dite.jmeno && cil.vek === k.dite.vek && cil.procedura === k.dite.procedura;
      });
      if (!odpovida) {
        skryt(new ApiChyba(409, { chyba: 'Návštěva se mezitím změnila. Obnovte přehled.' }));
        return;
      }
      setData(d);
      setChyba(null);
    } catch (e) {
      if (!dotaz.signal.aborted) skryt(e);
    }
  }, [prirazeni, skryt]);

  const naplanovat = useCallback(() => {
    const ted = Date.now();
    cekaOd.current ??= ted;
    window.clearTimeout(casovac.current);
    casovac.current = window.setTimeout(
      () => {
        cekaOd.current = null;
        void nacist();
      },
      Math.max(0, Math.min(ODKLAD_MS, cekaOd.current + NEJDELE_MS - ted)),
    );
  }, [nacist]);

  useLayoutEffect(() => {
    void nacist();
    const poProbuzeni = () => {
      if (document.visibilityState === 'visible') void nacist();
      else skryt();
    };
    document.addEventListener('visibilitychange', poProbuzeni);
    return () => {
      zrusit();
      document.removeEventListener('visibilitychange', poProbuzeni);
    };
  }, [nacist, skryt, zrusit]);

  useSseEvent('rozhovor', naplanovat);
  useSseEvent('upozorneni', naplanovat);
  const serverGeneruje = data?.karty.some((k) => k.generuje_se && k.generovani_dostupne !== false);
  useEffect(() => {
    if (!serverGeneruje) return;
    const t = window.setInterval(() => void nacist(), DOTAZOVANI_MS);
    return () => window.clearInterval(t);
  }, [serverGeneruje, nacist]);

  const pregenerovat = async (k: DnesKarta) => {
    if (!data || k.navsteva === undefined || k.generovani_dostupne === false) return;
    const id = klicKarty(data.den, k);
    if (pokusy.current.has(id)) return;
    const dotaz = new AbortController();
    pokusy.current.set(id, dotaz);
    cteni.current?.abort();
    setGenerovane((s) => new Set(s).add(id));
    setChybyKaret(({ [id]: _, ...zbytek }) => zbytek);
    try {
      // POST nevrací totožnost návštěvy. Do karty patří jen ověřený výsledek GET.
      await api.pregenerovat(k.zarizeni, k.navsteva, dotaz.signal);
      if (!dotaz.signal.aborted) await nacist();
    } catch (e) {
      if (dotaz.signal.aborted) return;
      if (!(e instanceof ApiChyba) || [0, 401, 403, 404, 409, 423].includes(e.status)) {
        skryt(e);
        return;
      }
      setChybyKaret((c) => ({ ...c, [id]: { text: zpravaChyby(e), souhrnZ: k.souhrn?.vygenerovano } }));
      if (e.status === 503) await nacist();
    } finally {
      if (!dotaz.signal.aborted) {
        pokusy.current.delete(id);
        setGenerovane((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
      }
    }
  };

  return { data, chyba, generovane, chybyKaret, nacist, pregenerovat };
}
