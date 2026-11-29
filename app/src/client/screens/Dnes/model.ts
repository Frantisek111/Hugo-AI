/** Čistá logika obrazovky Dnes: spojení momentů s upozorněními, řazení a české formátování. */
import { PROCEDURA_POPIS, type Procedura } from '@shared/schema';
import { UROVEN_PORADI, type DnesKarta, type SouhrnDne, type Upozorneni, type Uroven } from '@shared/udalosti';
import { textUpozorneni } from '../../alerts/text';
import { sklonuj } from '../../lib/format';

export interface Moment {
  /** stabilní klíč pro React */
  klic: string;
  cas: string;
  uroven: Uroven;
  text: string;
  citace: string;
  replika_id?: string;
  /** upozornění, která k momentu patří (prázdné = moment jen ze souhrnu) */
  upozorneni: Upozorneni[];
}

/** U více upozornění u stejné repliky rozhoduje pro text i ikonu nejvyšší úroveň. */
export function hlavniUpozorneni(moment: Moment): Upozorneni | undefined {
  return moment.upozorneni.reduce<Upozorneni | undefined>(
    (nejvyssi, u) => !nejvyssi || UROVEN_PORADI[u.uroven] > UROVEN_PORADI[nejvyssi.uroven] ? u : nejvyssi,
    undefined,
  );
}

/** Upozornění v přehledu používá krátký text; celá věta zůstává v přepisu. */
export function textMomentu(moment: Moment): string {
  const upozorneni = hlavniUpozorneni(moment);
  return upozorneni ? textUpozorneni(upozorneni) : moment.text || moment.citace;
}

const stejnaVeta = (s: string) => s.toLocaleLowerCase('cs-CZ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "HH:MM:SS" v místním čase. Přijme ISO čas i hotové "8:05"; neznámý tvar vrátí beze změny. */
export function casKlic(cas: string): string {
  const hodiny = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(cas.trim());
  if (hodiny) return `${hodiny[1]!.padStart(2, '0')}:${hodiny[2]}:${hodiny[3] ?? '00'}`;
  const d = new Date(cas);
  if (Number.isNaN(d.getTime())) return cas;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Čas pro čtení: "09:05". */
export const kratkyCas = (cas: string) => casKlic(cas).replace(/^(\d{2}:\d{2}):\d{2}$/, '$1');

/**
 * Momenty ze souhrnu + všechna upozornění karty. Souhrn píše model se zpožděním (a může něco vynechat),
 * takže upozornění se nikdy nesmí ztratit ani dostat nižší úroveň. Řazení: úroveň sestupně, pak čas.
 */
export function slozMomenty(souhrn: SouhrnDne | null, upozorneni: Upozorneni[]): Moment[] {
  const momenty: Moment[] = (souhrn?.dulezite_momenty ?? []).map((m, i) => ({ ...m, klic: `s${i}`, upozorneni: [] }));

  for (const u of upozorneni) {
    const veta = stejnaVeta(u.citace);
    const shoda =
      (u.replika_id ? momenty.find((m) => m.replika_id === u.replika_id) : undefined) ??
      // podle věty jen když aspoň jedna strana nezná repliku – stejná věta mohla zaznít dvakrát
      (veta ? momenty.find((m) => (!m.replika_id || !u.replika_id) && stejnaVeta(m.citace) === veta) : undefined);

    if (!shoda) {
      momenty.push({
        klic: `u${u.id}`,
        cas: u.cas,
        uroven: u.uroven,
        text: u.popis,
        citace: u.citace,
        replika_id: u.replika_id,
        upozorneni: [u],
      });
      continue;
    }
    shoda.upozorneni.push(u);
    if (UROVEN_PORADI[u.uroven] > UROVEN_PORADI[shoda.uroven]) shoda.uroven = u.uroven;
    shoda.replika_id ??= u.replika_id;
    shoda.text ||= u.popis;
    shoda.citace ||= u.citace;
  }

  return momenty.sort(
    (a, b) => UROVEN_PORADI[b.uroven] - UROVEN_PORADI[a.uroven] || casKlic(a.cas).localeCompare(casKlic(b.cas)),
  );
}

/** Server hlásí chybějící klíč jen českým textem (karta.chyba i odpověď 503). */
export const jeChybaKlice = (zprava: string) => /ANTHROPIC_API_KEY|klíč/i.test(zprava);

export const neprevzateNalehave = (karta: DnesKarta) =>
  karta.upozorneni.filter((u) => u.uroven === 'nalehave' && u.stav === 'nove');

/** Nahoře karty s nepřevzatým naléhavým, pak podle nejzávažnějšího momentu; jinak pořadí ze serveru. */
export function seradKarty(karty: DnesKarta[]): DnesKarta[] {
  const vaha = (k: DnesKarta) => {
    if (neprevzateNalehave(k).length > 0) return UROVEN_PORADI.nalehave + 1;
    const prvni = slozMomenty(k.souhrn, k.upozorneni)[0];
    return prvni ? UROVEN_PORADI[prvni.uroven] : 0;
  };
  return karty
    .map((k) => ({ k, v: vaha(k) }))
    .sort((a, b) => b.v - a.v)
    .map(({ k }) => k);
}

/** "42 min", "2 h 5 min" */
export function trvani(sekundy: number): string {
  if (sekundy <= 0) return '0 min';
  if (sekundy < 60) return 'méně než 1 min';
  const minuty = Math.round(sekundy / 60);
  const h = Math.floor(minuty / 60);
  const m = minuty % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "2,4 s"; null = nejsou data. */
export function odezva(ms: number | null): string {
  if (ms === null) return '—';
  return `${(ms / 1000).toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

export const popisDeti = (n: number) =>
  sklonuj(n, 'dítě dnes mluvilo s Hugem', 'děti dnes mluvily s Hugem', 'dětí dnes mluvilo s Hugem');

/** "6 let, odběr krve" – bez údajů, které chybí. */
export function popisDitete(dite: DnesKarta['dite']): string {
  const vek = dite.vek.trim();
  const n = Number(vek);
  const vekText = !vek ? '' : Number.isInteger(n) ? `${n} ${sklonuj(n, 'rok', 'roky', 'let')}` : vek;
  const procedura = PROCEDURA_POPIS[dite.procedura as Procedura] ?? dite.procedura;
  // zkratky (EKG) zůstávají, jinak po čárce malé písmeno
  const uvnitr = vekText && !/^\p{Lu}{2}/u.test(procedura) ? procedura.charAt(0).toLocaleLowerCase('cs-CZ') + procedura.slice(1) : procedura;
  return [vekText, uvnitr].filter(Boolean).join(', ');
}

/** "Pátek 27. listopadu 2026" z klíče dne "2026-11-27". */
export function nadpisDne(den: string): string {
  const d = new Date(`${den}T12:00:00`);
  if (Number.isNaN(d.getTime())) return den;
  const s = d.toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toLocaleUpperCase('cs-CZ') + s.slice(1);
}

/** Cesta na řádek přepisu; bez známé repliky jen na přepis zařízení. */
export function cestaDoPrepisu(zarizeni: string, replikaId?: string) {
  return {
    pathname: `/zarizeni/${encodeURIComponent(zarizeni)}/rozhovory`,
    hash: replikaId ? `#replika-${replikaId}` : '',
  };
}
