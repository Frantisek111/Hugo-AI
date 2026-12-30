/**
 * Přivolání, prosby a poznámky v telefonu. Logika (kdo volá, co zvoní) je stejná jako na počítači:
 * bere ji z @client/alerts/privolani a zvuk z @client/alerts/zvuk, jen bez komponent počítačového rozhraní.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { UROVEN_PORADI, ZMENA_UPOZORNENI, type Upozorneni } from '@shared/udalosti';
import { ApiChyba } from '@client/api';
import { odpovedet, useReakce } from '@client/alerts/reakce';
import { aktualniZiveUdaje, useLive } from '@client/hooks/useLive';
import { revizePohledu as platnyPohled } from '@client/ucty/pohled';
import { useUcet } from '@client/ucty/ucet';
import { aktivniProsby, cekaNaPrevzeti, cekajiciPrivolani, hladinaZvuku, jePrivolani, probihajiciPrivolani, tichePoznamky } from '@client/alerts/privolani';
import { sledovatZvuk, spustitAlarm, stavZvuku, zastavitAlarm, type StavZvuku } from '@client/alerts/zvuk';
import { useOznam } from '../ui/prvky';
import { nativni } from './native';

export { jePrivolani };

interface Ctx {
  vsechna: Upozorneni[];
  privolani: Upozorneni[];
  probihajici: Upozorneni[];
  prosby: Upozorneni[];
  poznamky: Upozorneni[];
  /** čeká na reakci: přivolání, čekající prosby, nepřečtené poznámky */
  cekaPocet: number;
  zvuk: StavZvuku;
  jduTam: (u: Upozorneni) => Promise<boolean>;
}

const UpozorneniCtx = createContext<Ctx | null>(null);

export function useUpozorneni(): Ctx {
  const c = useContext(UpozorneniCtx);
  if (!c) throw new Error('useUpozorneni: chybí <UpozorneniProvider>');
  return c;
}

export function seradit(l: Upozorneni[]): Upozorneni[] {
  const poradi = (u: Upozorneni) => (u.stav === 'nove' ? 0 : u.stav === 'jde' || u.stav === 'prevzato' ? 1 : 2);
  return [...l].sort((a, b) => poradi(a) - poradi(b) || UROVEN_PORADI[b.uroven] - UROVEN_PORADI[a.uroven] || b.cas.localeCompare(a.cas));
}

/** Popis může kvůli soukromí chybět (zamčená relace). */
export const popisNebo = (u: Pick<Upozorneni, 'popis'>) => (u.popis?.trim() ? u.popis : 'Podrobnosti uvidíte po odemknutí.');

export function stejnaRevize(u: Upozorneni, ted?: Upozorneni): boolean {
  return typeof u.revize_vyreseni === 'string' && /^[a-f0-9]{64}$/.test(u.revize_vyreseni)
    && ted?.id === u.id && ted.revize_vyreseni === u.revize_vyreseni && ted.stav === u.stav;
}

// Seznam obsahuje i starší záznamy. Nová hlášení a probíhající přivolání musí být i v živém přehledu.
function odpovida(u: Upozorneni, pohled: string | undefined, { snapshot, spojeni }: ReturnType<typeof useLive>) {
  if (!pohled || spojeni !== 'pripojeno' || !snapshot || snapshot.zamceno || snapshot.revize_pohledu !== pohled) return false;
  const ted = snapshot.upozorneni.find((v) => v.id === u.id);
  const jenHistorie = u.stav === 'prevzato' && !(u.uroven === 'nalehave' && jePrivolani(u));
  return stejnaRevize(u, !ted && jenHistorie ? u : ted);
}

/** Volající ponechá původní řádek až do zavření. Pozdní výsledek nemůže zavřít další list. */
export function useVyreseni(u: Upozorneni, nacist?: () => void, souhlasiSeznam = true) {
  const { revizePohledu, zamceno } = useUcet();
  const zive = useLive();
  const reakce = useReakce(u.id, 'vyreseno', u.revize_vyreseni);
  const chyba = reakce?.ceka === false ? reakce.chyba : undefined;
  const platne = souhlasiSeznam && !zamceno && odpovida(u, revizePohledu, zive) && chyba !== ZMENA_UPOZORNENI;
  const pokus = useRef<object | null>(null);
  useLayoutEffect(() => () => { pokus.current = null; }, [revizePohledu, u.id, u.revize_vyreseni, platne]);

  async function vyresit(poznamka?: string) {
    const aktualni = () => revizePohledu === platnyPohled() && odpovida(u, revizePohledu, aktualniZiveUdaje())
      && !document.querySelector('[role="alertdialog"]');
    if (!platne || pokus.current || reakce?.ceka || !aktualni()) return false;
    const zapis = {};
    pokus.current = zapis;
    try {
      const ok = await odpovedet(revizePohledu, u.id, 'vyreseno', poznamka, u.revize_vyreseni);
      if (!ok || pokus.current !== zapis || !aktualni()) return false;
      nativni.hmat('potvrzeni');
      return true;
    } catch {
      // Po zavření nebo výměně řádku už není komu ohlásit chybu. Nepřenášet ji do dalšího okna.
      return false;
    } finally {
      if (pokus.current === zapis) pokus.current = null;
      if (revizePohledu === platnyPohled()) nacist?.();
    }
  }

  return { platne, vyresit, chyba, busy: !!reakce?.ceka };
}

export function UpozorneniProvider({ children }: { children: ReactNode }) {
  const { snapshot, spojeni } = useLive();
  const { zamceno, revizePohledu } = useUcet();
  const oznam = useOznam();
  const zvuk = useSyncExternalStore(sledovatZvuk, stavZvuku);

  const zdroj = snapshot?.upozorneni;
  const vsechna = useMemo(() => seradit(zdroj ?? []), [zdroj]);
  const privolani = useMemo(() => cekajiciPrivolani(vsechna, zamceno), [vsechna, zamceno]);
  const probihajici = useMemo(() => probihajiciPrivolani(vsechna, zamceno), [vsechna, zamceno]);
  const prosby = useMemo(() => aktivniProsby(vsechna, zamceno), [vsechna, zamceno]);
  const poznamky = useMemo(() => tichePoznamky(vsechna), [vsechna]);
  const cekajiciProsby = prosby.filter((u) => u.stav === 'nove').length;
  const cekaPocet = vsechna.filter(cekaNaPrevzeti).length;

  // Zvuk nejde ztlumit: hraje, dokud někdo nejde (stejné pravidlo jako na počítači).
  const hladina = hladinaZvuku(privolani, cekajiciProsby);
  useEffect(() => {
    if (hladina) spustitAlarm(hladina);
    else zastavitAlarm();
    return zastavitAlarm;
  }, [hladina]);

  // Nová prosba v popředí: jemné zavibrování (přivolání vibruje nativní služba).
  useEffect(() => {
    if (cekajiciProsby > 0) nativni.hmat('potvrzeni');
  }, [cekajiciProsby]);

  const jduTam = useCallback(
    async (u: Upozorneni) => {
      try {
        if (!await odpovedet(revizePohledu, u.id, 'jdu')) return false;
        nativni.hmat('potvrzeni');
        return true;
      } catch (e) {
        oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Potvrzení se nepodařilo odeslat. Zkuste to znovu.' });
        return false;
      }
    },
    [oznam, revizePohledu],
  );

  const hodnota = useMemo<Ctx>(
    () => ({ vsechna, privolani, probihajici, prosby, poznamky, cekaPocet, zvuk, jduTam }),
    [vsechna, privolani, probihajici, prosby, poznamky, cekaPocet, zvuk, jduTam],
  );
  // Android ponechá vlastní upozornění zapnutá, dokud stránka nemá živá data i funkční zvuk.
  const pripraveno = spojeni === 'pripojeno' && Array.isArray(zdroj) && zvuk === 'pripraven';
  return (
    <UpozorneniCtx.Provider value={hodnota}>
      {pripraveno && <span hidden data-hugo-volani="" />}
      {children}
    </UpozorneniCtx.Provider>
  );
}
