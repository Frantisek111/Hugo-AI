import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { efektivniHlas } from '@shared/protokol';
import { api } from '../api';
import { useLive } from '../hooks/useLive';
import { Badge } from '../ui';

/** FÁZE 6: jak dlouho po poslední chybě štítek svítí, když nepřijde další */
export const CHYBA_PLATI_MS = 60_000;
export const VAROVANI_HLASU = 'Hlas není v účtu ElevenLabs, mluví záložním.';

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

/** Záložní hlas se ukáže při chybě TTS nebo když aktivní voice_id není v účtu ElevenLabs. */
export function stitekZaloznihoHlasu(
  chyba: { faze: string; cas: string } | null | undefined,
  hlasChybi: boolean | null,
  ted: number,
): string | null {
  if (hlasChybi) return VAROVANI_HLASU;
  if (!chyba || chyba.faze !== 'tts') return null;
  const cas = Date.parse(chyba.cas);
  return !Number.isNaN(cas) && ted - cas <= CHYBA_PLATI_MS ? VAROVANI_HLASU : null;
}

/** Malý žlutý štítek u medvídka, když mu poslední minutu nejde rozpoznávání řeči nebo AI. Podrobnost v popisku. */
export function ChybaMedvidka({ id }: { id: string }) {
  const { snapshot } = useLive();
  const chyba = snapshot?.spojeni?.[id]?.posledni_chyba;
  const device = snapshot?.zarizeni.find((zarizeni) => zarizeni.id === id);
  const voiceId = device && snapshot ? efektivniHlas(device, snapshot.nastaveni).hlas : null;
  const [hlasChybi, setHlasChybi] = useState<boolean | null>(null);
  const [ted, setTed] = useState(() => Date.now());
  const aktivni = stitekChyby(chyba, Date.now()) !== null || stitekZaloznihoHlasu(chyba, hlasChybi, Date.now()) !== null;

  useEffect(() => {
    if (!voiceId) {
      setHlasChybi(null);
      return;
    }
    let aktualni = true;
    setHlasChybi(null);
    void api.hlasStav(id).then((stav) => {
      if (aktualni) setHlasChybi(stav.hlasChybi);
    }).catch(() => {
      if (aktualni) setHlasChybi(null);
    });
    return () => { aktualni = false; };
  }, [id, voiceId]);

  // dokud štítek svítí, přepočítat každých 5 s, ať po minutě sám zmizí
  useEffect(() => {
    const prechodnaChyba = stitekChyby(chyba, Date.now()) !== null || stitekZaloznihoHlasu(chyba, false, Date.now()) !== null;
    if (!prechodnaChyba) return;
    const t = window.setInterval(() => setTed(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [aktivni, chyba?.cas]);

  const text = stitekChyby(chyba, ted);
  const hlasText = stitekZaloznihoHlasu(chyba, hlasChybi, ted);
  if (!text && !hlasText) return null;
  const podrobnost = chyba?.zprava?.trim() ? `${text ?? hlasText}: ${chyba.zprava.trim()}` : text ?? hlasText!;
  return (
    <span className="mt-1 flex w-fit max-w-full flex-wrap gap-2" title={podrobnost}>
      {text ? (
        <Badge tone="warn" icon={<AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />} className="py-1 leading-snug">
          {text}{chyba?.zprava?.trim() ? <span className="sr-only">: {chyba.zprava.trim()}</span> : null}
        </Badge>
      ) : null}
      {hlasText ? (
        <Badge tone="warn" icon={<AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />} className="py-1 leading-snug">
          {hlasText}
        </Badge>
      ) : null}
    </span>
  );
}
