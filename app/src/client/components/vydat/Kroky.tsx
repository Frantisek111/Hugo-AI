import { forwardRef, useId, type ReactNode } from 'react';
import { Check, CircleOff, Droplet, HeartPulse, Search, Stethoscope, UserRoundPlus, Waves, type LucideIcon } from 'lucide-react';
import { JAZYKY, JAZYK_POPIS, type Jazyk } from '@shared/protokol';
import { KONTEXT_MAX } from '@shared/iris';
import { PROCEDURA_POPIS, type Device, type Procedura } from '@shared/schema';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { ProfilEditor } from '../../iris/ProfilHugo';
import { jednotkaVeku } from '../../iris/pacient';
import type { HledaniDitete } from '../../iris/usePacienti';
import { VyhledatDite } from '../../iris/VyhledatDite';
import { cn, Field, Select, TextInput } from '../../ui';
import { CONTROL_BASE, controlBorder } from '../../ui/Field';
import {
  KROKY, diteSVekem, filtrovatDeti, klicZdroje, pacientIris, rekapitulace, textKroku, udajeZamcene,
  type Chyby, type Formular, type Krok, type PolozkaDitete,
} from './model';

/* ------------------------------------------------------------------ ukazatel kroků */

/** „1 Dítě / 2 Vyšetření / 3 Profil pro Huga“: pruh nad každým krokem, hotové kroky jdou stisknout (zpět). */
export function UkazatelKroku({ krok, onKrok }: { krok: Krok; onKrok: (k: Krok) => void }) {
  return (
    <nav aria-label="Postup vydání">
      <ol className="m-0 grid list-none grid-cols-3 gap-2 p-0">
        {KROKY.map((s) => {
          const hotovo = s.cislo < krok;
          const aktualni = s.cislo === krok;
          const obsah = (
            <>
              <span aria-hidden className={cn('block h-1 w-full rounded-sm', hotovo || aktualni ? 'bg-accent' : 'bg-surface-3')} />
              <span className="flex min-w-0 items-start gap-1.5 pt-1.5 text-sm leading-tight">
                {hotovo ? <Check className="mt-px h-4 w-4 shrink-0 text-accent-ink max-[429px]:hidden" aria-hidden /> : <span className="num shrink-0 max-[429px]:hidden" aria-hidden>{s.cislo}</span>}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {s.cislo === 3 ? <>Profil<span className="max-[429px]:sr-only"> pro Huga</span></> : s.nazev}
                </span>
                {hotovo ? <span className="sr-only">, hotovo</span> : null}
              </span>
            </>
          );
          return (
            <li key={s.cislo} aria-current={aktualni ? 'step' : undefined} className={cn(aktualni ? 'font-semibold text-text' : 'text-text-muted')}>
              {hotovo ? (
                <button
                  type="button"
                  onClick={() => onKrok(s.cislo)}
                  className="flex min-h-9 w-full flex-col items-stretch rounded-sm text-left hover:text-text coarse:min-h-11"
                  aria-label={`${textKroku(s.cislo)}: ${s.nazev}, hotovo. Vrátit se k tomuto kroku`}
                >
                  {obsah}
                </button>
              ) : (
                <div className="flex min-h-9 flex-col coarse:min-h-11">{obsah}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Nadpis kroku: „Krok 1 ze 3“ a název. Při změně kroku na něj přejde fokus (tabIndex -1). */
export const NadpisKroku = forwardRef<HTMLHeadingElement, { krok: Krok; id: string; children?: ReactNode }>(function NadpisKroku({ krok, id, children }, ref) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
      <h3 ref={ref} id={id} tabIndex={-1} className="text-base outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <span className="block text-sm font-normal text-text-muted">{textKroku(krok)}</span>
        {KROKY[krok - 1].nazev}
      </h3>
      {children}
    </div>
  );
});

/* ------------------------------------------------------------------ krok 1: Dítě */

export interface KrokDiteProps {
  /** předvybraný medvídek (z dlaždice „Vydat: …“); bez něj je tu výběr volných */
  zarizeni: Device | null;
  volni: PohledZarizeni[];
  f: Formular;
  chyby: Chyby;
  polozky: PolozkaDitete[];
  nemocnice: HledaniDitete;
  hledat: string;
  onHledat: (text: string) => void;
  onMedvidek: (id: string) => void;
  onVybrat: (p: PolozkaDitete | null) => void;
  onJmeno: (text: string) => void;
  onVek: (text: string) => void;
  autoFocusJmeno: boolean;
  zCekarny?: boolean;
}

export function KrokDite({ zarizeni, volni, f, chyby, polozky, nemocnice, hledat, onHledat, onMedvidek, onVybrat, onJmeno, onVek, autoFocusJmeno, zCekarny }: KrokDiteProps) {
  const name = useId();
  const vybrano = klicZdroje(f.zdroj);
  const viditelne = nemocnice.otevreno ? polozky : filtrovatDeti(polozky, hledat, vybrano);
  const zamceno = udajeZamcene(f) || f.zdroj.typ === 'iris';
  const vybrany = volni.find((p) => p.device.id === f.medvidek)?.device;
  const legenda = f.zdroj.typ === 'iris' ? 'Údaje z nemocnice' : f.zdroj.typ === 'navsteva' ? 'Údaje z čekající návštěvy' : polozky.length > 0 ? 'Jméno a věk' : 'Nové dítě';

  return (
    <div className="flex flex-col gap-4">
      {zCekarny && <div className="min-w-0 border-l-2 border-accent pl-3 [overflow-wrap:anywhere]">
        <p className="text-lg font-semibold">{diteSVekem(f.jmeno, f.vek)}</p>
        <p>{PROCEDURA_POPIS[f.vysetreni]}</p>
      </div>}
      {!zarizeni ? (
        volni.length === 0 ? (
          <p role="alert" className="font-medium text-warn-ink">Na tomto oddělení teď není žádný volný a připojený medvídek.</p>
        ) : (
          <Field label="Medvídek" error={chyby.medvidek}>
            <Select
              value={vybrany?.id ?? ''}
              placeholder="Vyberte medvídka"
              onChange={onMedvidek}
              options={volni.map(({ device: d }) => ({
                value: d.id, label: [d.nazev, d.id, d.umisteni, !zCekarny && d.oddeleni].filter(Boolean).join(' · '),
              }))}
            />
          </Field>
        )
      ) : null}

      <VyhledatDite hledani={nemocnice} zpet="Zpět k zadání dítěte"
        zrusitVyber={() => { if (f.zdroj.typ === 'iris') onVybrat(null); }} />
      {polozky.length > 0 ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-2 font-medium">Kdo dostane medvídka</legend>
          {!nemocnice.otevreno && <Field label="Hledat podle jména">
            <TextInput
              type="search"
              icon={<Search className="h-4 w-4" />}
              value={hledat}
              autoFocus={!autoFocusJmeno}
              autoComplete="off"
              onChange={(e) => onHledat(e.target.value)}
              onKeyDown={(e) => {
                // Enter v hledání vybere jediné nalezené dítě, jinak nic (nepřeskočí na další krok)
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const shoda = filtrovatDeti(polozky, hledat);
                if (hledat.trim() && shoda.length === 1) onVybrat(shoda[0]);
              }}
            />
          </Field>}
          {chyby.navsteva ? <p role="alert" className="text-sm font-medium text-danger-ink">{chyby.navsteva}</p> : null}
          <div className="max-h-72 overflow-y-auto rounded-lg border border-border">
            {viditelne.length === 0 ? (
              <p className="px-3 py-3 text-text-muted">Žádná čekající návštěva neodpovídá zadanému jménu.</p>
            ) : (
              <ul className="m-0 list-none divide-y divide-border p-0">
                {viditelne.map((p) => (
                  <li key={p.klic}>
                    <RadekDitete name={name} checked={vybrano === p.klic} onChange={() => onVybrat(p)}>
                      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
                        <span className="font-medium">{diteSVekem(p.jmeno, p.vek)}</span>
                        {p.doplnek ? <span className="text-sm text-text-muted">{p.doplnek}</span> : null}
                      </span>
                      {!nemocnice.otevreno && <span className="max-w-[42%] text-sm text-text-muted">{p.puvod}</span>}
                    </RadekDitete>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!nemocnice.otevreno && <div className="rounded-lg border border-border">
            <RadekDitete name={name} checked={f.zdroj.typ === 'nove'} onChange={() => onVybrat(null)}>
              <UserRoundPlus className="h-5 w-5 shrink-0 text-text-muted" aria-hidden />
              <span className="font-medium">Nové dítě</span>
            </RadekDitete>
          </div>}
        </fieldset>
      ) : null}

      {!zCekarny && !nemocnice.otevreno && <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className={cn('font-medium', polozky.length > 0 ? 'mb-1 text-sm text-text-muted' : 'mb-2')}>{legenda}</legend>
        {zamceno ? <p className="-mt-1 text-sm text-text-muted">{f.zdroj.typ === 'iris' ? 'Jméno a věk přebíráme z nemocničního systému.' : 'Jméno a věk přebíráme z návštěvy.'}</p> : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <Field label="Křestní jméno dítěte" error={chyby.jmeno}>
            <TextInput value={f.jmeno} readOnly={zamceno} onChange={(e) => onJmeno(e.target.value)} maxLength={40} autoFocus={autoFocusJmeno} autoComplete="off" enterKeyHint="next" />
          </Field>
          <Field label="Věk" error={chyby.vek}>
            <TextInput value={f.vek} readOnly={zamceno} onChange={(e) => onVek(e.target.value)} inputMode="numeric" suffix={jednotkaVeku(Number(f.vek))} autoComplete="off" enterKeyHint="next" />
          </Field>
        </div>
      </fieldset>}
    </div>
  );
}

function RadekDitete({ name, checked, onChange, children }: { name: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className={cn('flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 coarse:min-h-14', checked ? 'bg-accent-soft' : 'hover:bg-surface-2')}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
      {children}
    </label>
  );
}

/* ------------------------------------------------------------------ krok 2: Vyšetření */

const HLAVNI_VYSETRENI: { kod: Procedura; Ikona: LucideIcon }[] = [
  { kod: 'odber', Ikona: Droplet },
  { kod: 'ekg', Ikona: HeartPulse },
  { kod: 'uzv', Ikona: Waves },
];
const DALSI_VYSETRENI: { kod: Procedura; Ikona: LucideIcon }[] = [
  { kod: 'jine', Ikona: Stethoscope },
  { kod: '', Ikona: CircleOff },
];

export interface KrokVysetreniProps {
  f: Formular;
  onVysetreni: (v: Procedura) => void;
  onJazyk: (j: Jazyk) => void;
  onUmisteni: (text: string) => void;
  onPas: (pas: boolean) => void;
}

export function KrokVysetreni({ f, onVysetreni, onJazyk, onUmisteni, onPas }: KrokVysetreniProps) {
  const name = useId();
  const zamceno = udajeZamcene(f);
  const dlazdice = (kod: Procedura, Ikona: LucideIcon, velka: boolean) => {
    const vybrano = f.vysetreni === kod;
    return (
      <label key={kod || 'bez'} className="relative block">
        <input type="radio" name={name} value={kod} checked={vybrano} disabled={zamceno} onChange={() => onVysetreni(kod)}
          className={cn('peer absolute inset-0 z-10 m-0 h-full w-full appearance-none rounded-lg opacity-0', zamceno ? 'cursor-not-allowed' : 'cursor-pointer')} />
        <span
          className={cn(
            'flex h-full rounded-lg border px-3 transition-colors duration-150',
            'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring',
            velka ? 'min-h-[4.75rem] flex-col items-center justify-center gap-1.5 py-3 text-center' : 'min-h-11 items-center gap-2 py-2',
            vybrano ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-border-strong bg-surface-1',
            !vybrano && !zamceno ? 'peer-hover:bg-surface-2' : '',
            zamceno && !vybrano ? 'opacity-50' : '',
          )}
        >
          <Ikona className={cn('shrink-0', velka ? 'h-6 w-6' : 'h-4 w-4')} aria-hidden />
          <span className={velka ? 'leading-tight' : ''}>{PROCEDURA_POPIS[kod]}</span>
          {vybrano ? <Check className={cn('h-4 w-4 shrink-0', velka ? 'absolute right-2 top-2' : 'ml-auto')} aria-hidden /> : null}
        </span>
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-2 font-medium">Na jaké vyšetření dítě jde</legend>
        {zamceno ? <p className="-mt-1 text-sm text-text-muted">Vyšetření je dané čekající návštěvou.</p> : null}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">{HLAVNI_VYSETRENI.map((v) => dlazdice(v.kod, v.Ikona, true))}</div>
        <div className="grid grid-cols-2 gap-2 sm:gap-3">{DALSI_VYSETRENI.map((v) => dlazdice(v.kod, v.Ikona, false))}</div>
      </fieldset>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Jazyk dítěte" help={f.jazyk === 'cs' ? undefined : f.jazyk === 'auto' ? 'Hugo pozná jazyk dítěte z jeho řeči. Přepis uvidíte česky.' : 'Hugo bude s dítětem mluvit jeho jazykem. Přepis uvidíte česky.'}>
          <Select value={f.jazyk} onChange={(v) => onJazyk(JAZYKY.find((j) => j === v) ?? 'cs')} options={JAZYKY.map((j) => ({ value: j, label: JAZYK_POPIS[j] }))} />
        </Field>
        <Field label="Místnost" help="Prázdné pole ponechá původní místnost.">
          <TextInput value={f.umisteni} onChange={(e) => onUmisteni(e.target.value)} maxLength={80} autoComplete="off" />
        </Field>
      </div>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-1 px-3 py-2.5">
        <input type="checkbox" checked={f.pas} onChange={(e) => onPas(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
        <span>
          <span className="font-medium">PAS (porucha autistického spektra)</span>
          <span className="block text-sm text-text-muted">Hugo bude mluvit přesně a doslova, každý krok ohlásí předem a nebude dítě ničím překvapovat.</span>
        </span>
      </label>
    </div>
  );
}

/* ------------------------------------------------------------------ krok 3: Profil pro Huga */

export interface KrokProfilProps {
  f: Formular;
  chyby: Chyby;
  /** Původní místo porovnáme s místem, které sestra zadala v předchozím kroku. */
  medvidek?: Pick<Device, 'id' | 'nazev' | 'oddeleni' | 'umisteni'>;
  onProfil: (text: string) => void;
  onSchvaleni: (schvaleno: boolean) => void;
  onZacit: (zacit: boolean) => void;
}

export function KrokProfil({ f, chyby, medvidek, onProfil, onSchvaleni, onZacit }: KrokProfilProps) {
  const id = useId();
  const pacient = pacientIris(f.zdroj);
  const zarizeniId = medvidek?.id;
  const noveMisto = f.umisteni.trim();
  return (
    <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
      <p className="min-w-0 rounded-lg border border-border bg-surface-2 px-3 py-2 [overflow-wrap:anywhere] max-[429px]:leading-snug">
        <span className="font-medium">{rekapitulace(f)}.</span>
        {medvidek && <>
          <span className="mt-1 block">{medvidek.nazev} · {medvidek.id}</span>
          <span className="block text-text-muted">{[medvidek.oddeleni, medvidek.umisteni || 'Místnost neuvedena'].filter(Boolean).join(' · ')}</span>
          {noveMisto && noveMisto !== medvidek.umisteni && (
            <span className="mt-1 block font-medium">Po vydání bude medvídek v místnosti „{noveMisto}“.</span>
          )}
        </>}
      </p>

      {pacient ? (
        <>
          <ProfilEditor key={JSON.stringify([klicZdroje(f.zdroj), pacient, zarizeniId, f.vysetreni])}
            fhir_vyber={f.zdroj.typ === 'iris' ? f.zdroj.fhir_vyber : undefined}
            navsteva={f.zdroj.typ === 'navsteva' ? f.zdroj.id : undefined}
            patient={pacient} zarizeni={zarizeniId} vysetreni={f.vysetreni} text={f.profil} onText={onProfil} skrytyNadpis />
          {f.profil.trim() && <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
            <input type="checkbox" checked={f.profilSchvalen} onChange={(e) => onSchvaleni(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
            Potvrzuji kontrolu profilu a jeho odeslání medvídkovi.
          </label>}
        </>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-profil`} className="font-medium">Co má Hugo o dítěti vědět</label>
          <p id={`${id}-napoveda`} className="-mt-0.5 text-sm text-text-muted">Nepovinné. Nepište diagnózy, léky ani výsledky.</p>
          <textarea
            id={`${id}-profil`}
            rows={3}
            maxLength={KONTEXT_MAX}
            value={f.profil}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onProfil(e.target.value)}
            placeholder="Co dítě baví a co mu pomáhá?"
            aria-describedby={`${id}-napoveda ${id}-pocet${chyby.profil ? ` ${id}-chyba` : ''}`}
            aria-invalid={chyby.profil ? true : undefined}
            className={`${CONTROL_BASE} ${controlBorder(Boolean(chyby.profil))} resize-y py-2 leading-snug sm:min-h-32 sm:leading-relaxed`}
          />
          <p id={`${id}-pocet`} className="num text-right text-xs text-text-muted">{f.profil.length} z {KONTEXT_MAX} znaků</p>
        </div>
      )}
      {chyby.profil ? <p id={`${id}-chyba`} role="alert" className="text-sm font-medium text-danger-ink">{chyby.profil}</p> : null}

      <label className="flex min-h-9 cursor-pointer items-center gap-3 coarse:min-h-11">
        <input type="checkbox" checked={f.zacit} onChange={(e) => onZacit(e.target.checked)} className="h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
        <span>
          <span className="font-medium">Začít hned</span>
          <span className="text-text-muted">, medvídek dítě pozdraví</span>
        </span>
      </label>

      {chyby.server ? <p role="alert" className="font-medium text-danger-ink">{chyby.server}</p> : null}
    </div>
  );
}
