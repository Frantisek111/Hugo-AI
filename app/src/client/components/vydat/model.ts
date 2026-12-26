/**
 * Čistá logika průvodce „Vydat medvídka“ (3 kroky: Dítě → Vyšetření → Profil pro Huga).
 * Bez Reactu a bez sítě, aby šla testovat (model.test.ts). Tělo požadavku je stejné jako u původního formuláře.
 */
import { JAZYKY, type Jazyk } from '@shared/protokol';
import { datumNarozeni, jednotkaVeku } from '../../iris/pacient';
import { KONTEXT_MAX, type PacientFhir } from '@shared/iris';
import { PROCEDURA_POPIS, PROCEDURY, type Procedura } from '@shared/schema';
import type { VydatRequest } from '@shared/udalosti';
import type { Navsteva } from '@shared/vysetreni';

export type Krok = 1 | 2 | 3;

function vysetreniVeVete(kod: string): string {
  const typ = PROCEDURY.find((v) => v === kod);
  if (typ === undefined) return '';
  return typ === 'ekg' ? PROCEDURA_POPIS[typ] : PROCEDURA_POPIS[typ].toLocaleLowerCase('cs-CZ');
}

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
/** navsteva.fhir: návštěva založená s dítětem z IRIS → stejný Profil pro Huga a vazba na pacienta jako u výběru z IRIS */
export type Zdroj = { typ: 'nove' } | { typ: 'iris'; id: string; narozeni?: string; fhir_vyber?: string } | { typ: 'navsteva'; id: string; fhir?: string };

/** id pacienta v nemocničním systému (IRIS FHIR), je-li dítě odtud */
export function pacientIris(z: Zdroj): string | undefined {
  return z.typ === 'iris' ? z.id : z.typ === 'navsteva' ? z.fhir : undefined;
}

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
  /** Text z nemocničního systému se posílá až po kontrole v posledním kroku. */
  profilSchvalen: boolean;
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
    vysetreni: vychoziVysetreni ?? '',
    umisteni,
    jazyk: 'cs',
    zacit: true,
    profil: '',
    profilSchvalen: false,
    pas: false,
  };
}

function jazykZ(text: string | undefined): Jazyk {
  return JAZYKY.find((j) => j === text) ?? 'cs';
}

/** Výběr dítěte z IRIS: jméno, věk, jazyk a dnešní vyšetření (je-li známé), profil se načte znovu. */
export function zPacienta(f: Formular, p: PacientFhir): Formular {
  const vysetreni = PROCEDURY.find((typ) => typ === p.vysetreni_dnes) ?? '';
  return {
    ...f, zdroj: { typ: 'iris', id: p.id, fhir_vyber: p.fhir_vyber, ...(p.narozeni ? { narozeni: p.narozeni } : {}) },
    jmeno: p.jmeno, vek: p.vek != null ? String(p.vek) : '', jazyk: jazykZ(p.jazyk), vysetreni,
    profil: '', profilSchvalen: false, pas: false,
  };
}

/** Výběr čekající návštěvy: údaje jsou dané návštěvou včetně možnosti „Bez vyšetření“. */
export function zNavstevy(f: Formular, n: Navsteva): Formular {
  return {
    ...f,
    zdroj: { typ: 'navsteva', id: n.id, ...(n.fhir_patient ? { fhir: n.fhir_patient } : {}) },
    jmeno: n.dite_jmeno ?? '',
    vek: n.dite_vek ?? '',
    jazyk: n.jazyk ?? 'cs',
    vysetreni: PROCEDURY.find((p) => p === n.vysetreni) ?? '',
    profil: '',
    profilSchvalen: false,
    pas: false,
  };
}

/** Zpět na „Nové dítě“: prázdné jméno a věk, čeština, výchozí vyšetření medvídka. */
export function zNoveho(f: Formular, vychoziVysetreni: Procedura | undefined): Formular {
  return { ...f, zdroj: { typ: 'nove' }, jmeno: '', vek: '', jazyk: 'cs', vysetreni: vychoziVysetreni ?? '', profil: '', profilSchvalen: false, pas: false };
}

export function cekaNaSchvaleni(f: Formular): boolean {
  return Boolean(pacientIris(f.zdroj) && f.profil.trim() && !f.profilSchvalen);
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
  if (krok === 3 && cekaNaSchvaleni(f)) e.profil = 'Zkontrolujte a potvrďte text profilu, nebo ho vymažte.';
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
    ...(pacientIris(f.zdroj) ? { fhir_patient: pacientIris(f.zdroj) } : {}),
    ...(f.zdroj.typ === 'iris' && f.zdroj.fhir_vyber ? { fhir_vyber: f.zdroj.fhir_vyber } : {}),
    ...(profil && !cekaNaSchvaleni(f) ? { kontext: profil } : {}),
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
  const roky = jednotkaVeku(Number(v));
  return v ? `${j}, ${v} ${roky}` : j;
}

const JAZYK_REKAP: Record<Jazyk, string> = { cs: 'čeština', uk: 'ukrajinština', en: 'angličtina', sk: 'slovenština', auto: 'jazyk pozná Hugo' };

/** Rekapitulace před vydáním: „Ema, 6 let, odběr krve, čeština“ */
export function rekapitulace(f: Formular): string {
  const datum = f.zdroj.typ === 'iris' ? datumNarozeni(f.zdroj.narozeni) : '';
  return [diteSVekem(f.jmeno, f.vek), datum, vysetreniVeVete(f.vysetreni), JAZYK_REKAP[f.jazyk]].filter(Boolean).join(', ');
}

/** Zástupný text prázdného profilu: podle jména, věku a vyšetření, aby sestra věděla, co sem patří. Neodesílá se. */
export function zastupnyProfil(jmeno: string, vek: string, vysetreni: Procedura): string {
  const kdo = jmeno.trim() || 'Dítě';
  const kolik = vek.trim() ? ` (${vek.trim()} ${jednotkaVeku(Number(vek))})` : '';
  const co = vysetreni ? `jde na ${vysetreniVeVete(vysetreni)}` : 'dnes nemá vyšetření';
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
  /** krátký doplněk: vyšetření, jazyk, plánovaný čas, „vrací se“ (části odděluje „ – “) */
  doplnek: string;
  puvod: 'Čekající návštěva' | 'Z nemocnice';
}

const JAZYK_MALE: Record<string, string> = { uk: 'ukrajinština', en: 'angličtina', sk: 'slovenština', auto: 'jazyk pozná sám' };

const ODDELOVAC = ' – ';

/** Plánovaný čas návštěvy: dnes jen „10:30“, jiný den „30. 11. 10:30“; neplatný nebo žádný = ''. */
export function casNavstevy(iso: string | null | undefined, ted: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const cas = d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
  const dnes = d.getFullYear() === ted.getFullYear() && d.getMonth() === ted.getMonth() && d.getDate() === ted.getDate();
  return dnes ? cas : `${d.getDate()}. ${d.getMonth() + 1}. ${cas}`;
}

/** Seznam dětí ke kroku 1: nejdřív čekající návštěvy (mají plán a přípravu), pak děti z nemocnice. */
export function polozkyDeti(cekajici: readonly Navsteva[], pacienti: readonly PacientFhir[], ted: Date = new Date()): PolozkaDitete[] {
  const navstevy = cekajici.map((n): PolozkaDitete => ({
    klic: `navsteva:${n.id}`,
    zdroj: { typ: 'navsteva', id: n.id },
    jmeno: n.dite_jmeno,
    vek: n.dite_vek ?? '',
    doplnek: [
      vysetreniVeVete(n.vysetreni),
      n.jazyk && n.jazyk !== 'cs' ? JAZYK_MALE[n.jazyk] : '',
      casNavstevy(n.planovano, ted),
    ].filter(Boolean).join(ODDELOVAC),
    puvod: 'Čekající návštěva',
  }));
  const deti = pacienti.map((p): PolozkaDitete => ({
    klic: klicZdroje({ typ: 'iris', id: p.id, fhir_vyber: p.fhir_vyber }),
    zdroj: { typ: 'iris', id: p.id, fhir_vyber: p.fhir_vyber },
    jmeno: p.jmeno,
    vek: p.vek != null ? String(p.vek) : '',
    doplnek: [
      datumNarozeni(p.narozeni),
      p.vysetreni_dnes ? vysetreniVeVete(p.vysetreni_dnes) : '',
      p.jazyk && p.jazyk !== 'cs' ? JAZYK_MALE[p.jazyk] ?? p.jazyk : '',
      p.vracejici ? 'vrací se' : '',
    ].filter(Boolean).join(ODDELOVAC),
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
  if (z.typ === 'iris' && z.fhir_vyber) return `iris:${z.id}:${z.fhir_vyber}`;
  return z.typ === 'nove' ? 'nove' : `${z.typ}:${z.id}`;
}
