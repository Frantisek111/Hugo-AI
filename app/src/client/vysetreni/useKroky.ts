import { useCallback, useLayoutEffect, useSyncExternalStore } from 'react';
import { KROK_POPIS, type Krok } from '@shared/protokol';
import { api, ApiChyba } from '../api';
import { aktualniZiveUdaje } from '../hooks/useLive';
import { revizePohledu } from '../ucty/pohled';
import { useUcet } from '../ucty/ucet';
import { slozitVysetreni } from './useVysetreni';

export interface Kroky {
  odesilam: Krok | null;
  chyba: string;
  poslat: (krok: Krok) => Promise<void>;
  zrusitChybu: () => void;
}

type Stav = { pred: Krok | null } & (
  | { druh: 'odesilani' | 'cekani'; krok: Krok }
  | { druh: 'chyba'; zprava: string }
);

// Karta, otevřený panel a prezentace sdílí jeden pokus. Neukládáme údaje dítěte.
const stavy = new Map<string, Stav>();
const odbery = new Set<() => void>();
function odebirat(f: () => void) {
  odbery.add(f);
  return () => { odbery.delete(f); };
}

function zmenit(klic: string, stav?: Stav) {
  if (stav) stavy.set(klic, stav);
  else stavy.delete(klic);
  odbery.forEach((f) => f());
}

function zobrazitChybu(klic: string, pred: Krok | null, zprava: string) {
  const chyba: Stav = { druh: 'chyba', pred, zprava };
  zmenit(klic, chyba);
  window.setTimeout(() => { if (stavy.get(klic) === chyba) zmenit(klic); }, 30_000);
}

/** Potvrzení příkazu samo o sobě neposouvá vyšetření. Krok vždy určuje živý stav. */
export function useKroky(id: string, aktualni: Krok | null, navsteva: string | null): Kroky {
  const { revizePohledu: revize, zamceno } = useUcet();
  const klic = !zamceno && revize && id ? JSON.stringify([revize, id, navsteva]) : undefined;
  const stav = useSyncExternalStore(odebirat, () => klic ? stavy.get(klic) : undefined);

  useLayoutEffect(() => {
    if (klic && stav && stav.druh !== 'odesilani' && stav.pred !== aktualni && stavy.get(klic) === stav) zmenit(klic);
  }, [aktualni, klic, stav]);

  const poslat = useCallback(async (krok: Krok) => {
    if (!klic || revize !== revizePohledu() || aktualni === krok) return;
    const minuly = stavy.get(klic);
    if (minuly && minuly.druh !== 'chyba') return;
    const { snapshot, spojeni } = aktualniZiveUdaje();
    const v = slozitVysetreni(snapshot, id);
    if (spojeni !== 'pripojeno' || !v?.dostupny || !v.kroky.includes(krok)
      || (v.navsteva?.id ?? null) !== navsteva || v.faze !== aktualni) return;

    const pokus: Stav = { druh: 'odesilani', pred: aktualni, krok };
    zmenit(klic, pokus);
    let chyba = '';
    try {
      const r = await api.faze(id, krok, navsteva);
      if (!r.ok) chyba = r.zprava || 'Medvídek příkaz nepotvrdil.';
    } catch (e) {
      chyba = e instanceof ApiChyba ? e.message : 'Centrum nepotvrdilo krok. Zkontrolujte stav medvídka.';
    }
    if (stavy.get(klic) !== pokus) return;
    const ted = slozitVysetreni(aktualniZiveUdaje().snapshot, id);
    if (revize !== revizePohledu() || !ted || (ted.navsteva?.id ?? null) !== navsteva
      || ted.device.mac !== v.device.mac || ted.device.oddeleni !== v.device.oddeleni || ted.faze !== aktualni) {
      zmenit(klic);
      return;
    }
    if (chyba) return zobrazitChybu(klic, aktualni, chyba);

    // Lhůta na nový stav začíná až po odpovědi. Centrum může samo čekat až osm sekund.
    const cekani: Stav = { druh: 'cekani', pred: aktualni, krok };
    zmenit(klic, cekani);
    window.setTimeout(() => {
      if (stavy.get(klic) !== cekani) return;
      zobrazitChybu(klic, aktualni, `Medvídek zatím nehlásí krok „${KROK_POPIS[krok]}“. Než budete pokračovat, zkontrolujte ho.`);
    }, 8_000);
  }, [id, navsteva, aktualni, klic, revize]);

  return {
    poslat,
    odesilam: stav && stav.druh !== 'chyba' ? stav.krok : null,
    chyba: stav?.druh === 'chyba' && stav.pred === aktualni ? stav.zprava : '',
    zrusitChybu: () => { if (klic && stav?.druh === 'chyba' && stavy.get(klic) === stav) zmenit(klic); },
  };
}
