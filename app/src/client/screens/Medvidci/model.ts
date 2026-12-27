/**
 * Obrazovka Medvídci: čistá logika bez Reactu. Co patří na kartu medvídka u dítěte, texty tlačítek,
 * strachu, rozhovoru a rozdělení medvídků na „u dítěte“, „volní“ a „ostatní“.
 */
import type { UlozenaUdalost, Upozorneni } from '@shared/udalosti';
import { KROK_POPIS, krokyPro, type Krok } from '@shared/protokol';
import type { Navsteva } from '@shared/vysetreni';
import { jeMekkaProsba, jePrivolani, jenVSeznamu, jeVCesta, mimoNavstevu } from '../../alerts/privolani';
import { sklonuj } from '../../lib/format';
import { CEKA_NA_POTVRZENI, lzeVydat, probihaRozhovor, type PohledZarizeni } from '../../lib/zarizeni';
import type { DotTone } from '../../ui';
import { dalsiKrok, jeStrach, type StrachHodnota } from '../../vysetreni/model';

/* ------------------------------------------------------------------ stav medvídka */

/** Stav jedním slovem: mluví, poslouchá, přemýšlí, ticho, offline, chyba. Barva vždy se slovem. */
export function stavSlovem(p: Pick<PohledZarizeni, 'stav' | 'spojeni'>): { slovo: string; tone: DotTone } {
  if (p.spojeni?.nepotvrzeno) return { slovo: CEKA_NA_POTVRZENI[p.spojeni.nepotvrzeno].toLowerCase(), tone: 'warn' };
  if (p.stav === 'offline') return { slovo: 'odpojený', tone: 'offline' };
  if (p.stav === 'neznamy') return { slovo: 'nespárovaný', tone: 'offline' };
  if (p.stav === 'chyba') return { slovo: 'chyba', tone: 'danger' };
  switch (p.spojeni?.stav) {
    case 'mluví': return { slovo: 'mluví', tone: 'ok' };
    case 'poslouchá': return { slovo: 'poslouchá', tone: 'ok' };
    case 'přemýšlí': return { slovo: 'přemýšlí', tone: 'ok' };
    case 'klid': return { slovo: 'ticho', tone: 'ok' };
    case 'start': return { slovo: 'spouští se', tone: 'offline' };
    case 'wifi': return { slovo: 'připojuje se', tone: 'offline' };
    default: return { slovo: 'čekám na stav', tone: 'offline' };
  }
}

/* ------------------------------------------------------------------ upozornění na kartě */

export interface UpozorneniKarty {
  /** prosby dítěte (žlutá karta s „Vyřizuji“), čekající první */
  prosby: Upozorneni[];
  /** důležité poznámky a nenaléhavá přivolání (oranžová karta), čekající první */
  dulezite: Upozorneni[];
  /** nepřečtené informace a tiché duplikáty: jen malá tečka s počtem */
  info: Upozorneni[];
}

const cekajiciPrvni = (a: Upozorneni, b: Upozorneni) =>
  (a.stav === 'nove') !== (b.stav === 'nove') ? (a.stav === 'nove' ? -1 : 1) : a.cas.localeCompare(b.cas);

/**
 * Upozornění jednoho medvídka rozdělená pro kartu. Naléhavá se na kartu nedávají: ta má celoobrazovkové přivolání
 * a pruh „Jde: …“ nad aplikací. Vyřešená se nezobrazují vůbec.
 */
export function upozorneniKarty(vsechna: readonly Upozorneni[], zarizeni: string, zamceno = false): UpozorneniKarty {
  const out: UpozorneniKarty = { prosby: [], dulezite: [], info: [] };
  for (const u of vsechna) {
    if (mimoNavstevu(u) || u.zarizeni !== zarizeni || u.stav === 'vyreseno') continue;
    const aktivni = u.stav === 'nove' || jeVCesta(u);
    if (jeMekkaProsba(u, zamceno)) {
      if (aktivni) out.prosby.push(u);
    } else if (u.uroven === 'nalehave') {
      continue;
    } else if (jePrivolani(u) || (u.uroven === 'dulezite' && !jenVSeznamu(u))) {
      if (aktivni) out.dulezite.push(u);
    } else if (u.stav === 'nove') {
      out.info.push(u);
    }
  }
  out.prosby.sort(cekajiciPrvni);
  out.dulezite.sort(cekajiciPrvni);
  return out;
}

/** FÁZE 11: text a ikona upozornění jsou společné pro celé UI */
export { ikonaUpozorneni, textUpozorneni, zkratit } from '../../alerts/text';

/* ------------------------------------------------------------------ kroky */

export type HlavniAkce =
  | { druh: 'krok'; krok: Krok; text: string; posledni: boolean }
  | { druh: 'vratit'; text: string };

/**
 * Jediné velké tlačítko karty. Před začátkem „Začít: Příprava“, pak „Další krok: Vpich“,
 * před posledním krokem „Hotovo“ (ukončí vyšetření), po něm „Odepnout pacienta“.
 */
export function hlavniAkce(kroky: readonly Krok[], aktualni: Krok | null): HlavniAkce {
  const posledni = kroky[kroky.length - 1];
  const dalsi = aktualni === posledni ? null : dalsiKrok(kroky, aktualni);
  if (!dalsi) return { druh: 'vratit', text: 'Odepnout pacienta' };
  if (dalsi === posledni) return { druh: 'krok', krok: dalsi, text: KROK_POPIS[dalsi], posledni: true };
  if (aktualni == null) return { druh: 'krok', krok: dalsi, text: `Začít: ${KROK_POPIS[dalsi]}`, posledni: false };
  return { druh: 'krok', krok: dalsi, text: `Další krok: ${KROK_POPIS[dalsi]}`, posledni: false };
}

/** Krok zpět: předchozí krok, nebo null (nic neběží, nebo běží první krok). */
export function predchoziKrok(kroky: readonly Krok[], aktualni: Krok | null): Krok | null {
  if (aktualni == null) return null;
  const i = kroky.indexOf(aktualni);
  return i > 0 ? kroky[i - 1] : null;
}

/** Text pro čtečku i nad kroužky: „Teď: Vpich, krok 4 z 5“. */
export function textAktualnihoKroku(kroky: readonly Krok[], aktualni: Krok | null): string {
  if (aktualni == null) return 'Vyšetření ještě nezačalo';
  if (aktualni === kroky[kroky.length - 1]) return 'Vyšetření je hotové';
  return `Teď: ${KROK_POPIS[aktualni]}, krok ${kroky.indexOf(aktualni) + 1} z ${kroky.length}`;
}

/* ------------------------------------------------------------------ strach a plán */

/** „4 z 5“, nebo „neměřeno“. Nikdy otazník. */
export function textStrachu(h: StrachHodnota): string {
  return jeStrach(h) ? `${h} z 5` : 'neměřeno';
}

export interface PlanKarty {
  /** text statečného plánu, nebo null */
  plan: string | null;
  pripraveno: number;
  celkem: number;
}

/** Statečný plán a kolik kroků vyšetření má dítě připravených (vysvětleno nebo vyzkoušeno). */
export function planKarty(navsteva: Pick<Navsteva, 'vysetreni' | 'priprava' | 'plan'> | null | undefined): PlanKarty | null {
  if (!navsteva) return null;
  const kroky = krokyPro(navsteva.vysetreni);
  const hotove = new Set((navsteva.priprava ?? []).map((p) => p.krok));
  const plan = navsteva.plan?.text?.trim() || null;
  return { plan, pripraveno: kroky.filter((k) => hotove.has(k)).length, celkem: kroky.length };
}

/* ------------------------------------------------------------------ rozhovor */

type Replika = Extract<UlozenaUdalost, { typ: 'replika' }>;
export interface RadekRozhovoru { kdo: 'dite' | 'hugo'; text: string; cas: string }

/**
 * Poslední věta dítěte a Huga v pořadí, jak zazněly (nejvýš dvě). Česky: u Huga jeho překlad,
 * u dítěte překlad, který přinesla Hugova odpověď po něm.
 */
export function posledniDveRadky(r: { hugo: Replika | null; dite: Replika | null }): RadekRozhovoru[] {
  const out: RadekRozhovoru[] = [];
  if (r.dite) {
    const preklad = r.hugo && r.hugo.cas >= r.dite.cas ? r.hugo.preklad_dite?.trim() : undefined;
    out.push({ kdo: 'dite', text: preklad || r.dite.text.trim(), cas: r.dite.cas });
  }
  if (r.hugo) out.push({ kdo: 'hugo', text: r.hugo.preklad?.trim() || r.hugo.text.trim(), cas: r.hugo.cas });
  return out.filter((x) => x.text).sort((a, b) => a.cas.localeCompare(b.cas));
}

/* ------------------------------------------------------------------ rozdělení medvídků */

export interface Skupiny {
  /** medvídci u dítěte (velké karty), podle názvu: pořadí se nemění, když přijde upozornění */
  uDiteti: PohledZarizeni[];
  /** online a bez dítěte: dají se vydat */
  volni: PohledZarizeni[];
  /** offline, nespárovaní a s chybou bez dítěte: jen jeden řádek */
  ostatni: PohledZarizeni[];
}

const podleNazvu = (a: PohledZarizeni, b: PohledZarizeni) => a.device.nazev.localeCompare(b.device.nazev, 'cs');

export function rozdelit(pohledy: readonly PohledZarizeni[]): Skupiny {
  const uDiteti = pohledy.filter((p) => p.vydan && !p.cekaNaPredani).sort(podleNazvu);
  const volni = pohledy.filter(lzeVydat).sort(podleNazvu);
  const ostatni = pohledy.filter((p) => p.cekaNaPredani || (!p.vydan && !lzeVydat(p))).sort(podleNazvu);
  return { uDiteti, volni, ostatni };
}

/** „2 odpojení, 1 nespárovaný, 1 s chybou“ */
export function souhrnOstatnich(ostatni: readonly PohledZarizeni[]): string {
  const bezPrikazu = ostatni.filter((p) => !p.cekaNaPredani && !p.spojeni?.nepotvrzeno);
  const cekaNaPrikaz = ostatni.length - bezPrikazu.length;
  const n = (s: PohledZarizeni['stav']) => bezPrikazu.filter((p) => p.stav === s).length;
  const casti: string[] = [];
  const hovori = bezPrikazu.filter(probihaRozhovor).length;
  const ceka = n('online') - hovori;
  const odpojeni = n('offline');
  if (cekaNaPrikaz) casti.push(`${cekaNaPrikaz} ${sklonuj(cekaNaPrikaz, 'čeká', 'čekají', 'čeká')} na potvrzení příkazu`);
  if (hovori) casti.push(`${hovori} v rozhovoru`);
  if (ceka) casti.push(`${ceka} ${sklonuj(ceka, 'čeká', 'čekají', 'čeká')} na potvrzení stavu`);
  if (odpojeni) casti.push(`${odpojeni} ${sklonuj(odpojeni, 'odpojený', 'odpojení', 'odpojených')}`);
  if (n('neznamy')) casti.push(`${n('neznamy')} ${sklonuj(n('neznamy'), 'nespárovaný', 'nespárovaní', 'nespárovaných')}`);
  if (n('chyba')) casti.push(`${n('chyba')} s chybou`);
  return casti.join(', ');
}

/** „3 u dětí, 1 volný“ */
export function souhrnHlavicky(s: Skupiny): string {
  const uDeti = s.uDiteti.length === 1 ? '1 u dítěte' : `${s.uDiteti.length} u dětí`;
  return `${uDeti}, ${s.volni.length} ${sklonuj(s.volni.length, 'volný', 'volní', 'volných')}`;
}
