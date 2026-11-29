/**
 * Čistá logika průvodce „Vydat medvídka“ (3 kroky: Dítě → Vyšetření → Profil pro Huga).
 * Bez Reactu a bez sítě, aby šla testovat (model.test.ts). Tělo požadavku je stejné jako u původního formuláře.
 */
import { JAZYKY, type Jazyk } from '@shared/protokol';
import { KONTEXT_MAX, type PacientFhir } from '@shared/iris';
import { PROCEDURY, type Procedura } from '@shared/schema';
import type { VydatRequest } from '@shared/udalosti';
import type { Navsteva } from '@shared/vysetreni';

export type Krok = 1 | 2 | 3;

const VYSETRENI_MALE: Record<string, string> = { odber: 'odběr krve', ekg: 'EKG', uzv: 'echo srdíčka', jine: 'jiné vyšetření' };

export const KROKY: readonly { cislo: Krok; nazev: string }[] = [
  { cislo: 1, nazev: 'Dítě' },
  { cislo: 2, nazev: 'Vyšetření' },
  { cislo: 3, nazev: 'Profil pro Huga' },
];

/** „Krok 1 ze 3“ */
export function textKroku(krok: Krok): string {
  return `Krok ${krok} ze ${KROKY.length}`;
}

/** Odkud dítě je: ručně zadané, z nemocničního systému (IRIS, FHIR Patient id), nebo čekající návštěva (id). */
export type Zdroj = { typ: 'nove' } | { typ: 'iris'; id: string } | { typ: 'navsteva'; id: string };

export interface Formular {
  /** id vybraného medvídka ('' = žádný) */
  medvidek: string;
  zdroj: Zdroj;
  jmeno: string;
  vek: string;
  vysetreni: Procedura;
  umisteni: string;
  jazyk: Jazyk;
  /** medvídek dítě hned pozdraví */
  zacit: boolean;
  /** Profil pro Huga, jde jako kontext */
  profil: string;
  /** FÁZE 11: dítě má PAS (autismus) */
  pas: boolean;
}

export type Chyby = Partial<Record<'medvidek' | 'navsteva' | 'jmeno' | 'vek' | 'profil' | 'server', string>>;

export function novyFormular(medvidek: string, vychoziVysetreni: Procedura | undefined, umisteni: string): Formular {
  return {
    medvidek,
    zdroj: { typ: 'nove' },
    jmeno: '',
    vek: '',
    vysetreni: vychoziVysetreni || 'odber',
    umisteni,
    jazyk: 'cs',
    zacit: true,
    profil: '',
    pas: false,
  };
}

function jazykZ(text: string | undefined): Jazyk {
  return JAZYKY.find((j) => j === text) ?? 'cs';
}

/** Výběr dítěte z IRIS: jméno, věk, jazyk a dnešní vyšetření (je-li známé), profil se načte znovu. */
export function zPacienta(f: Formular, p: PacientFhir): Formular {
  const vysetreni = p.vysetreni_dnes && (PROCEDURY as readonly string[]).includes(p.vysetreni_dnes) ? (p.vysetreni_dnes as Procedura) : f.vysetreni;
  return { ...f, zdroj: { typ: 'iris', id: p.id }, jmeno: p.jmeno, vek: p.vek != null ? String(p.vek) : '', jazyk: jazykZ(p.jazyk), vysetreni, profil: '' };
}

/** Výběr čekající návštěvy: údaje jsou dané návštěvou ('' vyšetření = odběr, jako všude jinde). */
export function zNavstevy(f: Formular, n: Navsteva): Formular {
  return {
    ...f,
    zdroj: { typ: 'navsteva', id: n.id },
    jmeno: n.dite_jmeno ?? '',
    vek: n.dite_vek ?? '',
    jazyk: n.jazyk ?? 'cs',
    vysetreni: PROCEDURY.find((p) => p === n.vysetreni) || 'odber',
    profil: '',
  };
}

/** Zpět na „Nové dítě“: prázdné jméno a věk, čeština, výchozí vyšetření medvídka. */
export function zNoveho(f: Formular, vychoziVysetreni: Procedura | undefined): Formular {
  return { ...f, zdroj: { typ: 'nove' }, jmeno: '', vek: '', jazyk: 'cs', vysetreni: vychoziVysetreni || 'odber', profil: '' };
}

/** Údaje z čekající návštěvy se v průvodci nepřepisují (stejně jako dřív). */
export function udajeZamcene(f: Formular): boolean {
  return f.zdroj.typ === 'navsteva';
}

export interface KontextKroku {
  /** je vybraný (nebo předvybraný) medvídek */
  maMedvidka: boolean;
  /** čekající návštěvy na oddělení vybraného medvídka */
  cekajici: readonly Navsteva[];
}

/** Chyby jednoho kroku (prázdný objekt = krok je v pořádku). Texty jsou stejné jako v původním formuláři. */
export function chybyKroku(krok: Krok, f: Formular, k: KontextKroku): Chyby {
  const e: Chyby = {};
  if (krok === 1) {
    if (!k.maMedvidka) e.medvidek = 'Vyberte medvídka.';
    if (f.zdroj.typ === 'navsteva') {
      const id = f.zdroj.id;
      if (!k.cekajici.some((n) => n.id === id)) e.navsteva = 'Vyberte návštěvu ze stejného oddělení jako medvídek.';
    }
    const jmeno = f.jmeno.trim();
    if (!jmeno) e.jmeno = 'Zadejte křestní jméno dítěte.';
    else if (jmeno.length > 40) e.jmeno = 'Nejvýše 40 znaků.';
    const vek = f.vek.trim();
    if (vek !== '' && !(/^\d{1,2}$/.test(vek) && Number(vek) <= 18)) e.vek = 'Věk zadejte číslem 0 až 18, nebo nechte prázdné.';
  }
  if (krok === 3 && f.profil.trim().length > KONTEXT_MAX) e.profil = `Profil může mít nejvýše ${KONTEXT_MAX} znaků.`;
  return e;
}

export function krokPlatny(krok: Krok, f: Formular, k: KontextKroku): boolean {
  return Object.keys(chybyKroku(krok, f, k)).length === 0;
}

/** První krok s chybou (kontroluje se před odesláním, kdyby se něco mezitím změnilo), jinak null. */
export function prvniNeplatnyKrok(f: Formular, k: KontextKroku): Krok | null {
  return KROKY.find((s) => !krokPlatny(s.cislo, f, k))?.cislo ?? null;
}

/**
 * Tělo POST /api/zarizeni/:id/vydat. Pole jako dřív: jmeno, vek, vysetreni, umisteni, zacit, jazyk,
 * fhir_patient (dítě z IRIS), kontext (Profil pro Huga, jen když není prázdný), navsteva (čekající návštěva).
 */
export function teloVydani(f: Formular): VydatRequest {
  const profil = f.profil.trim();
  return {
    jmeno: f.jmeno.trim(),
    vek: f.vek.trim(),
    vysetreni: f.vysetreni,
    umisteni: f.umisteni.trim() || undefined,
    zacit: f.zacit,
    jazyk: f.jazyk,
    pas: f.pas,
    ...(f.zdroj.typ === 'iris' ? { fhir_patient: f.zdroj.id } : {}),
    ...(profil ? { kontext: profil } : {}),
    ...(f.zdroj.typ === 'navsteva' ? { navsteva: f.zdroj.id } : {}),
  };
}

/** Hlavní tlačítko posledního kroku. */
export function textVydat(zacit: boolean): string {
  return zacit ? 'Vydat a začít' : 'Vydat medvídka';
}

/** „Ema, 6 let“ */
export function diteSVekem(jmeno: string, vek: string): string {
  const j = jmeno.trim();
  const v = vek.trim();
  return v ? `${j}, ${v} let` : j;
}

const JAZYK_REKAP: Record<Jazyk, string> = { cs: 'čeština', uk: 'ukrajinština', en: 'angličtina', sk: 'slovenština', auto: 'jazyk pozná Hugo' };

/** Rekapitulace před vydáním: „Ema, 6 let, odběr krve, čeština“ */
export function rekapitulace(f: Formular): string {
  return [diteSVekem(f.jmeno, f.vek), f.vysetreni ? VYSETRENI_MALE[f.vysetreni] : 'bez vyšetření', JAZYK_REKAP[f.jazyk]].filter(Boolean).join(', ');
}

/** Zástupný text prázdného profilu: podle jména, věku a vyšetření, aby sestra věděla, co sem patří. Neodesílá se. */
export function zastupnyProfil(jmeno: string, vek: string, vysetreni: Procedura): string {
  const kdo = jmeno.trim() || 'Dítě';
  const kolik = vek.trim() ? ` (${vek.trim()} let)` : '';
  const co = vysetreni ? `jde na ${VYSETRENI_MALE[vysetreni]}` : 'dnes nemá vyšetření';
  return `${kdo}${kolik} ${co}. Co dítě baví, čeho se bojí a co mu pomáhá. Bez diagnóz, léků a výsledků.`;
}

/** Bez diakritiky a velikosti písmen: „tomas“ najde „Tomáš“. */
export function normalizovat(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export interface PolozkaDitete {
  /** 'iris:<id>' nebo 'navsteva:<id>' – hodnota přepínače */
  klic: string;
  zdroj: Zdroj;
  jmeno: string;
  /** věk v letech jako text, '' = neznámý */
  vek: string;
  /** krátký doplněk: vyšetření, jazyk, „vrací se“ */
  doplnek: string;
  puvod: 'Čekající návštěva' | 'Z nemocnice';
}

const JAZYK_MALE: Record<string, string> = { uk: 'ukrajinština', en: 'angličtina', sk: 'slovenština', auto: 'jazyk pozná sám' };

/** Seznam dětí ke kroku 1: nejdřív čekající návštěvy (mají plán a přípravu), pak děti z nemocnice. */
export function polozkyDeti(cekajici: readonly Navsteva[], pacienti: readonly PacientFhir[]): PolozkaDitete[] {
  const navstevy = cekajici.map((n): PolozkaDitete => ({
    klic: `navsteva:${n.id}`,
    zdroj: { typ: 'navsteva', id: n.id },
    jmeno: n.dite_jmeno,
    vek: n.dite_vek ?? '',
    doplnek: [VYSETRENI_MALE[n.vysetreni || 'odber'], n.jazyk && n.jazyk !== 'cs' ? JAZYK_MALE[n.jazyk] : ''].filter(Boolean).join(', '),
    puvod: 'Čekající návštěva',
  }));
  const deti = pacienti.map((p): PolozkaDitete => ({
    klic: `iris:${p.id}`,
    zdroj: { typ: 'iris', id: p.id },
    jmeno: p.jmeno,
    vek: p.vek != null ? String(p.vek) : '',
    doplnek: [
      p.vysetreni_dnes ? VYSETRENI_MALE[p.vysetreni_dnes] ?? p.vysetreni_dnes : '',
      p.jazyk && p.jazyk !== 'cs' ? JAZYK_MALE[p.jazyk] ?? p.jazyk : '',
      p.vracejici ? 'vrací se' : '',
    ].filter(Boolean).join(', '),
    puvod: 'Z nemocnice',
  }));
  return [...navstevy, ...deti];
}

/** Hledání podle jména (bez diakritiky); vybraná položka zůstane vidět, i když hledání neodpovídá. */
export function filtrovatDeti(polozky: readonly PolozkaDitete[], hledat: string, vybrany?: string): PolozkaDitete[] {
  const q = normalizovat(hledat);
  if (!q) return [...polozky];
  return polozky.filter((p) => p.klic === vybrany || normalizovat(p.jmeno).includes(q));
}

export function klicZdroje(z: Zdroj): string {
  return z.typ === 'nove' ? 'nove' : `${z.typ}:${z.id}`;
}
