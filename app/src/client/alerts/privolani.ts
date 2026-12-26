/**
 * Přivolání sestry (FÁZE 4): čistá logika bez Reactu, ať jde snadno ověřit.
 *
 * Upozornění s `volat: true` vyžaduje převzetí. Na oddělení někdo jde k dítěti, u zápůjčky jde o vzdálené
 * upozornění. Obě zazní přes celou obrazovku. `volat: false` je tichá poznámka v seznamu.
 */
import { UROVEN_PORADI, type Upozorneni } from '@shared/udalosti';
import type { Device } from '@shared/schema';
import type { Hladina } from './zvuk';

/** Chybí-li pole (starší data), platí pravidlo ze serveru: volat je jen u naléhavých. */
export const jePrivolani = (u: Pick<Upozorneni, 'volat' | 'uroven'>): boolean => u.volat ?? u.uroven === 'nalehave';

/**
 * FÁZE 6: prosba dítěte (deka, pití…) bez naléhavosti: místo celoobrazovkového přivolání karta „Dítě prosí“ a tichý zvuk.
 * Naléhavá nebo eskalovaná prosba je obyčejné přivolání. Na zamčené obrazovce taky (karta by byla schovaná pod zámkem).
 */
export const jeMekkaProsba = (u: Pick<Upozorneni, 'prosba' | 'uroven' | 'eskalovano'>, zamceno = false): boolean =>
  !zamceno && u.prosba === true && u.uroven !== 'nalehave' && !u.eskalovano;

/** „prevzato“ je stará hodnota z fáze 2 a čte se jako „jde“. */
export const jeVCesta = (u: Pick<Upozorneni, 'stav'>): boolean => u.stav === 'jde' || u.stav === 'prevzato';

/** Přivolání, na které ještě nikdo nejde. Nejdřív eskalovaná, pak naléhavější, pak nejdéle čekající. */
export function cekajiciPrivolani(l: Upozorneni[], zamceno = false): Upozorneni[] {
  return l
    .filter((u) => u.stav === 'nove' && jePrivolani(u) && !jeMekkaProsba(u, zamceno))
    .sort((a, b) => {
      if (a.eskalovano !== b.eskalovano) return a.eskalovano ? -1 : 1;
      const d = UROVEN_PORADI[b.uroven] - UROVEN_PORADI[a.uroven];
      return d !== 0 ? d : a.cas.localeCompare(b.cas);
    });
}

/** Přivolání, na které už někdo jde a ještě není vyřešené. Nejstarší první. */
export function probihajiciPrivolani(l: Upozorneni[], zamceno = false): Upozorneni[] {
  return l.filter((u) => jeVCesta(u) && jePrivolani(u) && !jeMekkaProsba(u, zamceno)).sort((a, b) => a.cas.localeCompare(b.cas));
}

/** FÁZE 6: nevyřízené prosby dětí (čekají, nebo je někdo vyřizuje). Čekající nahoře, pak nejstarší. */
export function aktivniProsby(l: Upozorneni[], zamceno = false): Upozorneni[] {
  return l
    .filter((u) => (u.stav === 'nove' || jeVCesta(u)) && jeMekkaProsba(u, zamceno))
    .sort((a, b) => (a.stav === 'nove') !== (b.stav === 'nove') ? (a.stav === 'nove' ? -1 : 1) : a.cas.localeCompare(b.cas));
}

/**
 * FÁZE 8: notifikace (zvuk, vyskakovací okno, oznámení prohlížeče) JEN když: volat, prosba, nebo úroveň důležité/naléhavé.
 * Informace bez přivolání a bez prosby a tichý duplikát (potlaceno, podobná poznámka do 3 min) jen tiše do seznamu.
 */
export const maNotifikovat = (u: Pick<Upozorneni, 'volat' | 'uroven' | 'prosba' | 'potlaceno'>): boolean =>
  !u.potlaceno && (jePrivolani(u) || u.prosba === true || u.uroven === 'dulezite' || u.uroven === 'nalehave');

/** Poznámky bez přivolání, které mají notifikovat (důležité, naléhavé) a nikdo je neoznačil jako přečtené. */
export const tichePoznamky = (l: Upozorneni[]): Upozorneni[] => l.filter((u) => u.stav === 'nove' && !jePrivolani(u) && maNotifikovat(u));

/** Jen tiše v seznamu (šedě, bez zvuku): informace a tiché duplikáty. Nepočítají se mezi „čeká“. */
export const jenVSeznamu = (u: Pick<Upozorneni, 'volat' | 'uroven' | 'prosba' | 'potlaceno'>): boolean => !maNotifikovat(u);

/**
 * FÁZE 11: čeká na převzetí = počítá se do odznaku „Upozornění“ v menu a do „Nepřevzatá upozornění“.
 * Informace (úroveň info) ne: jen v historii upozornění. Výjimka je přivolání (medvídek dítěti řekl, že sestra přijde)
 * a prosba dítěte – tam někdo jít musí, i když je úroveň info. Tichý duplikát (potlaceno) taky ne.
 */
export const cekaNaPrevzeti = (u: Pick<Upozorneni, 'stav' | 'volat' | 'uroven' | 'prosba' | 'potlaceno'>): boolean =>
  u.stav === 'nove' && (jePrivolani(u) || u.prosba === true || (u.uroven !== 'info' && maNotifikovat(u)));

/** Všechna upozornění, která čekají na převzetí (viz cekaNaPrevzeti); pořadí se zachová. */
export const cekajiciNaPrevzeti = (l: Upozorneni[]): Upozorneni[] => l.filter(cekaNaPrevzeti);

/** Jaký zvuk má znít; null = ticho. Nejhorší čekající přivolání rozhoduje. */
export function hladinaZvuku(cekajici: Upozorneni[], cekajiciProsby = 0): Hladina | null {
  if (cekajici.length === 0) return cekajiciProsby > 0 ? 'prosba' : null;
  if (cekajici.some((u) => u.eskalovano)) return 'eskalace';
  if (cekajici.some((u) => u.uroven === 'nalehave')) return 'nalehave';
  return 'normalni';
}

/** Hlášení může patřit k jiné návštěvě i u stejného medvídka ve stejném pokoji. */
export const mimoNavstevu = (u: Pick<Upozorneni, 'domov' | 'predchozi'>): boolean =>
  u.domov === true || u.predchozi === true;

/** Medvídek, místnost, dítě: „Medvídek Bruno (pokoj 12, Ema, 6 let)“. Dítě jen když ho známe (zamčená obrazovka ho nemá). */
export function popisMedvidka(u: Pick<Upozorneni, 'nazev_zarizeni' | 'umisteni' | 'domov' | 'predchozi' | 'neurcene'>, dite?: Pick<Device, 'CHILD_NAME' | 'CHILD_AGE'> | null): string {
  const nazev = /^medv[ií]dek(\s|$)/i.test(u.nazev_zarizeni.trim()) ? u.nazev_zarizeni.trim() : `Medvídek ${u.nazev_zarizeni}`;
  // Po návratu může mít stejné zařízení jiné dítě. U zápůjčky nikdy nedoplňujeme jeho údaje ani místo.
  if (u.domov) return nazev;
  if (u.neurcene) return `Návštěva neověřena – ${nazev}`;
  if (u.predchozi) return `Dřívější návštěva – ${nazev}${u.umisteni ? ` (původně ${u.umisteni})` : ''}`;
  const casti: string[] = [];
  if (u.umisteni) casti.push(u.umisteni);
  const jmeno = dite?.CHILD_NAME?.trim();
  const vek = dite?.CHILD_AGE?.trim();
  if (jmeno) casti.push(jmeno);
  if (vek) {
    const n = Number(vek);
    casti.push(`${vek} ${n === 1 ? 'rok' : n >= 2 && n <= 4 ? 'roky' : 'let'}`);
  }
  return `${nazev}${casti.length > 0 ? ` (${casti.join(', ')})` : ''}`;
}

/** „2:05“ nebo „45 s“ od vzniku přivolání. */
export function jakDlouho(odIso: string, ted: number): string {
  const s = Math.max(0, Math.round((ted - new Date(odIso).getTime()) / 1000));
  if (Number.isNaN(s)) return '';
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
