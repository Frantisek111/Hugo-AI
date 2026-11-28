import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLive } from '../hooks/useLive';
import { Badge } from '../ui';

/** FÁZE 6: jak dlouho po poslední chybě štítek svítí, když nepřijde další */
export const CHYBA_PLATI_MS = 60_000;

const POPIS: Record<string, string> = {
  stt: 'Rozpoznávání řeči má potíže',
  llm: 'AI neodpovídá',
};

/** Text štítku pro poslední chybu medvídka, nebo null (žádná, neznámý druh, nebo starší než minuta). */
export function stitekChyby(chyba: { faze: string; cas: string } | null | undefined, ted: number): string | null {
  if (!chyba) return null;
  const popis = POPIS[chyba.faze];
  const cas = Date.parse(chyba.cas);
  if (!popis || Number.isNaN(cas) || ted - cas > CHYBA_PLATI_MS) return null;
  return popis;
}

/** Malý žlutý štítek u medvídka, když mu poslední minutu nejde rozpoznávání řeči nebo AI. Podrobnost v popisku. */
export function ChybaMedvidka({ id }: { id: string }) {
  const { snapshot } = useLive();
  const chyba = snapshot?.spojeni?.[id]?.posledni_chyba;
  const [ted, setTed] = useState(() => Date.now());
  const aktivni = stitekChyby(chyba, Date.now()) !== null;

  // dokud štítek svítí, přepočítat každých 5 s, ať po minutě sám zmizí
  useEffect(() => {
    if (!aktivni) return;
    const t = window.setInterval(() => setTed(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [aktivni, chyba?.cas]);

  const text = stitekChyby(chyba, ted);
  if (!text || !chyba) return null;
  const podrobnost = chyba.zprava?.trim() ? `${text}: ${chyba.zprava.trim()}` : text;
  return (
    <span className="mt-1 flex w-fit max-w-full" title={podrobnost}>
      <Badge tone="warn" icon={<AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />} className="py-1 leading-snug">
        {text}
        {chyba.zprava?.trim() ? <span className="sr-only">: {chyba.zprava.trim()}</span> : null}
      </Badge>
    </span>
  );
}
