import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { UROVEN_PORADI, ZMENA_UPOZORNENI, type Upozorneni } from '@shared/udalosti';
import { ApiChyba } from '../api';
import { odpovedet, odpovidaVyreseni } from './reakce';
import { aktualniZiveUdaje, useLive, useSseEvent } from '../hooks/useLive';
import { useToast } from '../ui';
import { ukazOznameni } from './oznameni';
import { useUcet } from '../ucty/ucet';
import {
  aktivniProsby, cekajiciNaPrevzeti, cekajiciPrivolani, hladinaZvuku, jePrivolani, maNotifikovat, mimoNavstevu, popisMedvidka, probihajiciPrivolani, tichePoznamky,
} from './privolani';
import { textUpozorneni } from './text';
import { sledovatZvuk, pipnout, spustitAlarm, stavZvuku, zastavitAlarm, type StavZvuku } from './zvuk';

interface AlertsCtx {
  /** všechna upozornění ze snapshotu (u zamčené obrazovky jen přivolání), od nejzávažnějších */
  vsechna: Upozorneni[];
  /** čekají na převzetí (odznak v menu, „Nepřevzatá upozornění“): přivolání, prosby a důležité/naléhavé poznámky.
   *  FÁZE 11: informace (úroveň info) bez přivolání a prosby sem nikdy nepatří, jen do historie. */
  nova: Upozorneni[];
  /** přivolání, na které ještě nikdo nejde (zvoní, celá obrazovka) */
  privolani: Upozorneni[];
  /** čekající přivolání úrovně naléhavé */
  nalehave: Upozorneni[];
  /** přivolání, na které někdo jde a ještě není vyřešené */
  probihajici: Upozorneni[];
  /** poznámky bez přivolání (volat: false), které nikdo neoznačil jako přečtené */
  poznamky: Upozorneni[];
  /** FÁZE 6: nevyřízené prosby dětí (karta „Dítě prosí“); čekající první */
  prosby: Upozorneni[];
  zvuk: StavZvuku;
  /** „Jdu tam“; vrátí true při úspěchu. Server podepíše přihlášeným uživatelem. */
  jduTam: (u: Upozorneni) => Promise<boolean>;
  /** „Vyřešeno“ s volitelnou poznámkou */
  vyresit: (u: Upozorneni, poznamka?: string) => Promise<boolean>;
}

const Ctx = createContext<AlertsCtx | null>(null);

export function useAlerts(): AlertsCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAlerts: chybí <AlertsProvider>');
  return c;
}

/** Popis může být z důvodu soukromí vynechaný (prázdný); text pak řekne, kde si podrobnosti přečíst. */
export const POPIS_NAHRADA = 'Podrobnosti uvidíte po odemknutí v Upozornění.';
/** FÁZE 11: krátký text upozornění (kratce ?? vzkaz ?? popis, nejvýš 60 znaků), bez textu (zamčeno) náhrada */
export const popisNeboNahrada = (u: Pick<Upozorneni, 'popis'> & Partial<Pick<Upozorneni, 'kratce' | 'vzkaz'>>) =>
  (u.kratce?.trim() || u.vzkaz?.trim() || u.popis?.trim() ? textUpozorneni(u) : POPIS_NAHRADA);

export function seraditUpozorneni(l: Upozorneni[]): Upozorneni[] {
  const poradi = (u: Upozorneni) => (u.stav === 'nove' ? 0 : u.stav === 'jde' || u.stav === 'prevzato' ? 1 : 2);
  return [...l].sort((a, b) => {
    if (poradi(a) !== poradi(b)) return poradi(a) - poradi(b);
    const d = UROVEN_PORADI[b.uroven] - UROVEN_PORADI[a.uroven];
    return d !== 0 ? d : b.cas.localeCompare(a.cas);
  });
}

export function AlertsProvider({ children }: { children: ReactNode }) {
  const { snapshot, spojeni } = useLive();
  const { zamceno, revizePohledu } = useUcet();
  const toast = useToast();
  const zvuk = useSyncExternalStore(sledovatZvuk, stavZvuku);

  const zdroj = snapshot?.upozorneni;
  const vsechna = useMemo(() => seraditUpozorneni(zdroj ?? []), [zdroj]);
  const privolani = useMemo(() => cekajiciPrivolani(vsechna, zamceno), [vsechna, zamceno]);
  const probihajici = useMemo(() => probihajiciPrivolani(vsechna, zamceno), [vsechna, zamceno]);
  const prosby = useMemo(() => aktivniProsby(vsechna, zamceno), [vsechna, zamceno]);
  const poznamky = useMemo(() => tichePoznamky(vsechna), [vsechna]);
  const cekajiciProsby = useMemo(() => prosby.filter((u) => u.stav === 'nove'), [prosby]);
  // Tichá prosba patří také mezi poznámky. Do počtu čekajících patří jen jednou.
  const nova = useMemo(() => cekajiciNaPrevzeti(vsechna), [vsechna]);
  const nalehave = useMemo(() => privolani.filter((u) => u.uroven === 'nalehave'), [privolani]);

  // Zvuk přivolání se NEDÁ ztlumit ani vypnout v nastavení: jde o bezpečí dítěte. Hraje, dokud někdo neklikne „Jdu tam“.
  // Prosba dítěte: tichý zvuk s dlouhou pauzou, dokud ji někdo nezačne vyřizovat (přivolání má vždy přednost).
  const hladina = hladinaZvuku(privolani, cekajiciProsby.length);
  useEffect(() => {
    if (hladina) spustitAlarm(hladina);
    else zastavitAlarm();
    return zastavitAlarm;
  }, [hladina]);

  // Karta v pozadí: blikající nadpis, ať je přivolání vidět i na jiné záložce
  const pocetPrivolani = privolani.length;
  const mimoOddeleni = privolani.some(mimoNavstevu);
  useEffect(() => {
    if (pocetPrivolani === 0) return;
    const puvodni = document.title;
    let zapnuto = false;
    const t = window.setInterval(() => {
      zapnuto = !zapnuto;
      document.title = zapnuto ? `(${pocetPrivolani}) ${mimoOddeleni ? 'Čeká na převzetí' : 'Volá sestru'}` : puvodni;
    }, 1000);
    return () => {
      window.clearInterval(t);
      document.title = puvodni;
    };
  }, [pocetPrivolani, mimoOddeleni]);

  // FÁZE 8: notifikace jen u přivolání, prosby a důležitých/naléhavých. Informace a tiché duplikáty nic nedělají (jen seznam).
  // Přivolání a prosba mají vlastní zvuk a okno; důležitá/naléhavá poznámka jednou pípne a ukáže okno s popisem.
  useSseEvent<{ akce: 'nove' | 'zmena'; upozorneni: Upozorneni }>('upozorneni', ({ akce, upozorneni: u }) => {
    if (akce !== 'nove' || !maNotifikovat(u)) return;
    ukazOznameni(u);
    if (!jePrivolani(u) && !u.prosba) {
      pipnout();
      toast.show({ tone: u.uroven === 'nalehave' ? 'danger' : 'warn', text: `${popisMedvidka(u)}: ${popisNeboNahrada(u)}`, durationMs: 15000 });
    }
  });

  const jduTam = useCallback(
    async (u: Upozorneni): Promise<boolean> => {
      try {
        return await odpovedet(revizePohledu, u.id, 'jdu');
      } catch (e) {
        // 409: někdo byl rychlejší. Snapshot ho za chvíli ukáže, tady jen vysvětlíme, proč tlačítko nezabralo.
        toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Převzetí se nepodařilo potvrdit. Zkuste to znovu.', durationMs: 10000 });
        return false;
      }
    },
    [toast, revizePohledu],
  );

  const vyresit = useCallback(
    async (u: Upozorneni, poznamka?: string): Promise<boolean> => {
      if (document.querySelector('[role="alertdialog"]')) return false;
      if (!odpovidaVyreseni(u, revizePohledu, aktualniZiveUdaje())) {
        toast.show({ tone: 'warn', text: ZMENA_UPOZORNENI });
        return false;
      }
      try {
        return await odpovedet(revizePohledu, u.id, 'vyreseno', poznamka, u.revize_vyreseni);
      } catch (e) {
        toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Nepodařilo se uložit „Vyřešeno“. Zkuste to znovu.', durationMs: 10000 });
        return false;
      }
    },
    [toast, revizePohledu],
  );

  const hodnota = useMemo<AlertsCtx>(
    () => ({ vsechna, nova, privolani, nalehave, probihajici, poznamky, prosby, zvuk, jduTam, vyresit }),
    [vsechna, nova, privolani, nalehave, probihajici, poznamky, prosby, zvuk, jduTam, vyresit],
  );

  // Android ponechá vlastní upozornění zapnutá, dokud stránka nemá živá data i funkční zvuk.
  const pripraveno = spojeni === 'pripojeno' && Array.isArray(zdroj) && zvuk === 'pripraven';
  return (
    <Ctx.Provider value={hodnota}>
      {pripraveno && <span hidden data-hugo-volani="" />}
      {children}
    </Ctx.Provider>
  );
}
