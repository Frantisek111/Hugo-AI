import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { StavTajne, WifiProfil } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { Button, Field, TextInput } from '../ui';

const popis: Record<string, [string, string]> = {
  ANTHROPIC_API_KEY: ['Klíč Anthropic (Claude)', 'Odpovědi medvídka a denní souhrny.'],
  SONIOX_API_KEY: ['Klíč Soniox', 'Rozpoznávání řeči dítěte.'],
  ELEVENLABS_API_KEY: ['Klíč ElevenLabs', 'Hlas medvídka.'],
  NTFY_TOPIC: ['Téma ntfy', 'Soukromý kanál pro oznámení na telefon.'],
};

function popisRadku(t: StavTajne): [string, string] {
  return t.profil
    ? [`Heslo k Wi-Fi „${t.profil.nazev}“`, `Síť „${t.profil.ssid}“. Heslo se použije při exportu firmwaru.`]
    : popis[t.klic];
}

interface Props {
  profily: WifiProfil[];
  upravaWifi: boolean;
}

const NEJISTE = 'Uložení se nepodařilo ověřit. Než hodnotu zadáte znovu, zkontrolujte její stav.';

export function TajneSeznam({ profily, upravaWifi }: Props) {
  const { snapshot, spojeni } = useLive();
  const [viditelne, setViditelne] = useState(!document.hidden);
  const [pokus, setPokus] = useState(0);
  const [chyba, setChyba] = useState('');
  const [oznameni, setOznameni] = useState('');
  const [nacteno, setNacteno] = useState<{ zdroj: string; seznam: StavTajne[]; potvrzeni?: { klic: string; text: string } }>();
  const [volba, setVolba] = useState<StavTajne>();
  const [vadnaHodnota, setVadnaHodnota] = useState('');
  const [ukladam, setUkladam] = useState(false);
  const pole = useRef<HTMLInputElement>(null);
  const zapis = useRef<AbortController>();
  const vratitFokus = useRef<string>();
  const znovu = useRef<HTMLButtonElement>(null);
  const seznam = useRef<HTMLUListElement>(null);
  const aktualniProfily = useRef(profily);
  const aktualni = viditelne && spojeni === 'pripojeno' && !!snapshot && !snapshot.zamceno;
  const zdroj = aktualni ? JSON.stringify([snapshot.revize_pohledu, profily, pokus]) : '';
  const radky = nacteno?.zdroj === zdroj ? nacteno.seznam : undefined;
  const blokovanaSit = !!volba?.profil && upravaWifi;

  // Snímek s novým stavem medvídka má novou instanci téhož seznamu.
  // O opakování čtení rozhoduje obsah sítí ve zdroji, nikoli každé živé hlášení.
  useLayoutEffect(() => { aktualniProfily.current = profily; }, [profily]);

  useLayoutEffect(() => {
    const skryt = () => {
      if (pole.current) pole.current.value = '';
      setViditelne(false);
      setPokus((p) => p + 1);
    };
    const zobrazit = () => { if (!document.hidden) setViditelne(true); };
    const zmena = () => document.hidden ? skryt() : zobrazit();
    document.addEventListener('visibilitychange', zmena);
    window.addEventListener('pagehide', skryt);
    window.addEventListener('pageshow', zobrazit);
    return () => {
      document.removeEventListener('visibilitychange', zmena);
      window.removeEventListener('pagehide', skryt);
      window.removeEventListener('pageshow', zobrazit);
    };
  }, []);

  // Po změně sítě či skrytí stránky nesmí zůstat rozepsaná hodnota ani staré potvrzení.
  useLayoutEffect(() => {
    if (!radky) setNacteno(undefined);
    if (!volba || (radky && !blokovanaSit)) return;
    if (zapis.current) {
      zapis.current.abort();
      zapis.current = undefined;
      vratitFokus.current = volba.klic;
      setUkladam(false);
      setChyba(NEJISTE);
    } else {
      setOznameni('Úprava byla přerušena. Rozepsaná hodnota se neodeslala.');
    }
    setVolba(undefined);
    setVadnaHodnota('');
  }, [volba, radky, blokovanaSit]);

  useLayoutEffect(() => () => {
    zapis.current?.abort();
    zapis.current = undefined;
  }, []);

  useEffect(() => {
    if (!zdroj || chyba || radky) return;
    const cteni = new AbortController();
    const nacist = async () => {
      if (cteni.signal.aborted) return;
      try {
        const hodnoty = await api.tajne(aktualniProfily.current, cteni.signal);
        if (!cteni.signal.aborted) setNacteno({ zdroj, seznam: hodnoty });
      } catch {
        if (!cteni.signal.aborted) setChyba('Stav klíčů a hesel nelze ověřit. Zkontrolujte spojení a uložené profily Wi-Fi.');
      }
    };
    queueMicrotask(() => { void nacist(); });
    return () => cteni.abort();
  }, [zdroj, chyba, radky]);

  useLayoutEffect(() => {
    if (volba || !aktualni) return;
    if (chyba && vratitFokus.current !== undefined) {
      znovu.current?.focus();
    } else if (radky && vratitFokus.current !== undefined) {
      const tlacitka = seznam.current?.querySelectorAll<HTMLButtonElement>('button[data-klic]');
      const cil = Array.from(tlacitka ?? []).find((b) => b.dataset.klic === vratitFokus.current);
      (cil ?? tlacitka?.[0])?.focus();
      vratitFokus.current = undefined;
    }
  }, [radky, chyba, volba, aktualni]);

  function zrusit() {
    if (zapis.current) return;
    if (pole.current) pole.current.value = '';
    vratitFokus.current = volba?.klic;
    setVolba(undefined);
    setVadnaHodnota('');
  }

  async function ulozit() {
    if (!volba || !pole.current || zapis.current || document.hidden || !aktualni || !radky || blokovanaSit) return;
    const hodnota = pole.current.value;
    const chybaVstupu = !hodnota.trim() ? 'Zadejte novou hodnotu.'
      : hodnota.length > 4096 ? 'Zadejte nejvýše 4 096 znaků.'
      : !volba.profil && hodnota !== hodnota.trim() ? 'Odstraňte mezery na začátku a na konci.' : '';
    if (chybaVstupu) {
      setVadnaHodnota(chybaVstupu);
      pole.current.focus();
      return;
    }
    const rizeni = new AbortController();
    zapis.current = rizeni;
    pole.current.value = '';
    setUkladam(true);
    setVadnaHodnota('');
    try {
      const novy = await api.zmenitTajne(volba, hodnota, rizeni.signal);
      if (rizeni.signal.aborted) return;
      const text = novy.revize === volba.revize ? 'Hodnota zůstala stejná.' : 'Centrum potvrdilo uložení.';
      setNacteno({ zdroj, seznam: radky.map((t) => t.klic === novy.klic ? novy : t), potvrzeni: { klic: novy.klic, text } });
    } catch (e) {
      if (!rizeni.signal.aborted) setChyba(e instanceof ApiChyba ? e.message : NEJISTE);
    } finally {
      if (zapis.current === rizeni) {
        zapis.current = undefined;
        vratitFokus.current = volba.klic;
        setVolba(undefined);
        setUkladam(false);
      }
    }
  }

  if (!aktualni) return <p role="status">Počkejte na spojení s Centrem.</p>;
  if (chyba) return (
    <div className="space-y-3">
      <p role="alert" className="text-danger-ink">{chyba}</p>
      <Button ref={znovu} onClick={() => {
        setChyba('');
        vratitFokus.current ??= '';
        setOznameni('Načtený stav ukazuje jen to, zda je hodnota uložená. Její obsah nelze ověřit.');
        setPokus((p) => p + 1);
      }}>Načíst stav</Button>
    </div>
  );
  if (!radky) return <p role="status" className="text-text-muted">Načítám stav klíčů a hesel…</p>;
  return (
    <>
      {oznameni && <p role="status">{oznameni}</p>}
      {upravaWifi && <p>Hesla k sítím můžete měnit po uložení nebo zahození změn v části Wi-Fi profily.</p>}
      {profily.length > radky.filter((t) => t.profil).length && <p role="alert">U některých sítí nelze určit, ke kterému profilu heslo patří. Zkontrolujte názvy v části Wi-Fi profily.</p>}
      <ul ref={seznam} className="divide-y divide-border">
        {radky.map((t) => {
          const [nazev, napoveda] = popisRadku(t);
          const akce = t.nastaveno ? 'Změnit' : 'Zadat';
          return (
            <li key={t.klic} className="min-w-0 py-4 first:pt-0 last:pb-0">
              {volba?.klic === t.klic ? (
                <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void ulozit(); }}>
                  <Field label={nazev} error={vadnaHodnota} help={napoveda} className="[&_p]:whitespace-pre-wrap">
                    <TextInput ref={pole} autoFocus type="password" autoComplete="new-password" spellCheck={false}
                      autoCapitalize="none" autoCorrect="off" disabled={ukladam} onChange={() => setVadnaHodnota('')} />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" loading={ukladam} aria-label={`Uložit – ${nazev}`}>Uložit</Button>
                    <Button disabled={ukladam} onClick={zrusit}>Zrušit</Button>
                  </div>
                  {ukladam && <p role="status">Čekám na potvrzení Centra…</p>}
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0">
                    <p className="font-medium">{nazev}</p>
                    <p className="whitespace-pre-wrap text-sm text-text-muted">{napoveda}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 text-sm text-text-muted">
                      {t.nastaveno && <Check size={16} aria-hidden="true" />}
                      {t.nastaveno ? 'Nastaveno' : 'Nezadáno'}
                    </span>
                    <Button data-klic={t.klic} aria-label={`${akce} – ${nazev}`} disabled={!!volba || (!!t.profil && upravaWifi)}
                      onClick={() => { setOznameni(''); setNacteno({ zdroj, seznam: radky }); setVolba(t); }}>{akce}</Button>
                  </div>
                </div>
              )}
              {nacteno?.potvrzeni?.klic === t.klic && <p role="status" className="mt-2 text-sm font-medium">{nacteno.potvrzeni.text}</p>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
