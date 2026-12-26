/** Data obrazovky Dnes: načtení, živé obnovování (SSE s odkladem 2 s) a přegenerování souhrnu po kartách. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dnes } from '@shared/udalosti';
import { api, ApiChyba } from '../../api';
import { useRole } from '../../hooks/useRole';
import { useLive, useSseEvent } from '../../hooks/useLive';
import { useToast } from '../../ui';
import { jeChybaKlice } from './model';

const ODKLAD_MS = 2_000;
/** během živého rozhovoru chodí události pořád – déle než takto obnovení neodkládáme */
const NEJDELE_MS = 10_000;
/** dokud se některý souhrn generuje, ptáme se i bez události */
const DOTAZOVANI_MS = 4_000;

/** Chyba pokusu platí jen pro verzi souhrnu, nad kterou vznikla – novější souhrn ji zruší. */
export interface ChybaKarty {
  text: string;
  souhrnZ: string | undefined;
}

const zpravaChyby = (e: unknown) => (e instanceof ApiChyba ? e.message : 'Souhrn není dostupný. Zkuste to znovu.');

export function useDnes(onOdhlasen: () => void) {
  const toast = useToast();
  const { spravce } = useRole();
  const [data, setData] = useState<Dnes | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [nacteno, setNacteno] = useState<Date | null>(null);
  const [bezKlice, setBezKlice] = useState(false);
  const [generovane, setGenerovane] = useState<ReadonlySet<string>>(new Set());
  const [chybyKaret, setChybyKaret] = useState<Record<string, ChybaKarty>>({});

  const poradi = useRef(0);
  const zije = useRef(true);
  const odhlasit = useRef(onOdhlasen);
  odhlasit.current = onOdhlasen;

  const nacist = useCallback(async () => {
    const moje = ++poradi.current;
    try {
      const d = await api.dnes();
      if (!zije.current || moje !== poradi.current) return;
      setData(d);
      setChyba(null);
      setNacteno(new Date());
    } catch (e) {
      if (!zije.current || moje !== poradi.current) return;
      if (e instanceof ApiChyba && e.status === 401) odhlasit.current();
      else setChyba(zpravaChyby(e));
    }
  }, []);

  const casovac = useRef<number>();
  const cekaOd = useRef<number | null>(null);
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

  useEffect(() => {
    zije.current = true;
    void nacist();
    // Přístup k nastavení klíčů má jen správce.
    if (spravce) api.tajne().then(
      (t) => {
        if (zije.current) setBezKlice(t.some((x) => x.klic === 'ANTHROPIC_API_KEY' && !x.nastaveno));
      },
      () => {},
    );
    // uspaný tablet přišel o události (a mohl se změnit den)
    const poProbuzeni = () => {
      if (document.visibilityState === 'visible') void nacist();
    };
    document.addEventListener('visibilitychange', poProbuzeni);
    return () => {
      zije.current = false;
      window.clearTimeout(casovac.current);
      cekaOd.current = null;
      document.removeEventListener('visibilitychange', poProbuzeni);
    };
  }, [nacist, spravce]);

  useSseEvent('rozhovor', naplanovat);
  useSseEvent('upozorneni', naplanovat);

  // po výpadku spojení mohly události utéct; první připojení po načtení stránky výpadek není
  const { spojeni } = useLive();
  const bylPripojen = useRef(false);
  const byloPreruseno = useRef(false);
  useEffect(() => {
    if (spojeni !== 'pripojeno') {
      byloPreruseno.current = bylPripojen.current;
      return;
    }
    bylPripojen.current = true;
    if (byloPreruseno.current) {
      byloPreruseno.current = false;
      naplanovat();
    }
  }, [spojeni, naplanovat]);

  const serverGeneruje = data?.karty.some((k) => k.generuje_se) ?? false;
  useEffect(() => {
    if (!serverGeneruje) return;
    const t = window.setInterval(() => void nacist(), DOTAZOVANI_MS);
    return () => window.clearInterval(t);
  }, [serverGeneruje, nacist]);

  const pregenerovat = useCallback(
    async (id: string, kdo: string, souhrnZ?: string) => {
      setGenerovane((s) => new Set(s).add(id));
      setChybyKaret(({ [id]: _, ...zbytek }) => zbytek);
      try {
        const souhrn = await api.pregenerovat(id);
        if (!zije.current) return;
        setBezKlice(false);
        setData((d) => d && { ...d, karty: d.karty.map((k) => (k.zarizeni === id ? { ...k, souhrn, generuje_se: false } : k)) });
        toast.show({ tone: 'ok', text: `Nový souhrn je hotový: ${kdo}.` });
        await nacist();
      } catch (e) {
        if (!zije.current) return;
        if (e instanceof ApiChyba && e.status === 401) {
          odhlasit.current();
          return;
        }
        if (jeChybaKlice(zpravaChyby(e))) setBezKlice(true);
        setChybyKaret((c) => ({ ...c, [id]: { text: zpravaChyby(e), souhrnZ } }));
        toast.show({ tone: 'danger', text: `Souhrn pro dítě ${kdo} se nepodařilo vytvořit. Zkontrolujte přepis.`, durationMs: 8000 });
      } finally {
        if (zije.current)
          setGenerovane((s) => {
            const n = new Set(s);
            n.delete(id);
            return n;
          });
      }
    },
    [nacist, toast],
  );

  return { data, chyba, nacteno, bezKlice, generovane, chybyKaret, nacist, pregenerovat };
}
