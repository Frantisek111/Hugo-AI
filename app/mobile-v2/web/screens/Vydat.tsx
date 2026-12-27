/** Vydání volného medvídka k návštěvě, z nemocničního systému nebo ručně. */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronRight, RefreshCw, Search, UserPlus } from 'lucide-react';
import { cilPredani, stejnyCil, type CilPredani } from '@shared/predani';
import { JAZYKY, JAZYK_POPIS } from '@shared/protokol';
import { PROCEDURA_POPIS, PROCEDURY } from '@shared/schema';
import { datumNarozeni } from '@client/iris/pacient';
import { usePacienti, type HledaniDitete } from '@client/iris/usePacienti';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '@client/api';
import type { PredaniMedvidka } from '@client/hooks/usePredani';
import {
  casNavstevy, chybyKroku, filtrovatDeti, novyFormular, polozkyDeti, teloVydani, zNavstevy, zNoveho, zPacienta,
  type Chyby, type Formular, type Zdroj,
} from '@client/components/vydat/model';
import { porovnatMisto, useMedvidci, volny } from '../lib/medvidci';
import { List, Pole, Prepinac, Tlacitko, Volby, useOznam } from '../ui/prvky';
import { let_ } from '../lib/stav';
import { Priprava } from './Priprava';

const VYSETRENI = PROCEDURY.map((p) => ({ value: p, label: PROCEDURA_POPIS[p] }));
const JAZYKY_VOLBY = JAZYKY.map((j) => ({ value: j, label: j === 'auto' ? 'Poznat sám' : JAZYK_POPIS[j] }));

/** Čekající návštěvy nejsou v živém snapshotu. Načítat znovu po otevření, obnově spojení a konfliktu. */
function useDeti(pripojeno: boolean, vydane: ReadonlySet<string>) {
  const [navstevy, setNavstevy] = useState<Navsteva[] | null>();
  const [pokus, setPokus] = useState(0);
  useEffect(() => {
    setNavstevy(undefined);
    if (!pripojeno) return;
    const rizeni = new AbortController();
    const lhuta = window.setTimeout(() => {
      rizeni.abort();
      setNavstevy(null);
    }, 15_000);
    void api.navstevy.seznam('ceka', rizeni.signal).then(
      (l) => { if (!rizeni.signal.aborted) setNavstevy(Array.isArray(l) ? l : null); },
      () => { if (!rizeni.signal.aborted) setNavstevy(null); },
    ).finally(() => window.clearTimeout(lhuta));
    return () => {
      window.clearTimeout(lhuta);
      rizeni.abort();
    };
  }, [pokus, pripojeno]);

  // Po vrácení medvídka zmizí návštěva ze snapshotu. Ve starém seznamu se tím nesmí znovu uvolnit.
  useEffect(() => {
    if (navstevy?.some((n) => vydane.has(n.id))) {
      setNavstevy(navstevy.filter((n) => !vydane.has(n.id)));
    }
  }, [navstevy, vydane]);

  return { navstevy, obnovit: () => setPokus((p) => p + 1) };
}

function HledaniPacienta({ h }: { h: HledaniDitete }) {
  const id = useId();
  if (!h.zapnuto) return null;
  const enter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    h.vyhledat();
  };
  return (
    <div className="pole">
      <Tlacitko cele aria-expanded={h.otevreno} onClick={h.otevreno ? h.zavrit : h.otevrit}
        ikona={h.otevreno ? undefined : <Search size={18} aria-hidden />}>
        {h.otevreno ? 'Zpět k zadání dítěte' : 'Hledat v nemocničním systému'}
      </Tlacitko>
      {h.otevreno && <>
        <h3>Nemocniční systém</h3>
        <Pole nazev="Křestní jméno" htmlFor={id + '-k'}>
          <input type="search" autoFocus autoComplete="off" autoCorrect="off" spellCheck={false}
            className="vstup" id={id + '-k'} value={h.hledat} maxLength={40} enterKeyHint="search"
            onKeyDown={enter} onChange={(e) => h.zmenit({ hledat: e.target.value })} />
        </Pole>
        <Pole nazev="Datum narození (nepovinné)" htmlFor={id + '-n'}>
          <input type="text" autoComplete="off" className="vstup" id={id + '-n'} value={h.datum}
            maxLength={12} placeholder="např. 7. 3. 2020" enterKeyHint="search"
            onKeyDown={enter} onChange={(e) => h.zmenit({ datum: e.target.value })} />
        </Pole>
        <Tlacitko cele nacita={h.bezi} disabled={!h.hledat.trim()} onClick={h.vyhledat}
          ikona={<Search size={18} aria-hidden />}>{h.bezi ? 'Hledám…' : 'Vyhledat dítě'}</Tlacitko>
        {h.chyba && <p className="chyba" role="alert">{h.chyba}</p>}
        {h.zprava && <p className="muted" role="status">{h.zprava}</p>}
      </>}
    </div>
  );
}

/** Po obnovení seznamu nesmí pod stejným ID projít změněné údaje bez nového výběru. */
function stejnaNavsteva(f: Formular, n: Navsteva) {
  return f.zdroj.typ === 'navsteva' && f.zdroj.id === n.id && f.zdroj.fhir === (n.fhir_patient || undefined)
    && f.jmeno === n.dite_jmeno && f.vek === n.dite_vek && f.vysetreni === n.vysetreni && f.jazyk === n.jazyk;
}

interface Props {
  predani: PredaniMedvidka;
  otevreno: boolean;
  zarizeniId: string | null;
  oddeleni?: string;
  onZavrit: () => void;
}

export function VydatList({ otevreno, ...props }: Props) {
  // Každé otevření je nový výběr. Opožděná odpověď nesmí měnit další formulář.
  return otevreno ? <Vydani key={JSON.stringify([props.zarizeniId, props.oddeleni])} {...props} /> : null;
}

function Vydani({ zarizeniId, oddeleni, predani, onZavrit }: Omit<Props, 'otevreno'>) {
  const { snapshot, pripojeno, medvidci: povoleni } = useMedvidci();
  const oznam = useOznam();
  const id = useId();
  const formular = useRef<HTMLFormElement>(null);
  const vydane = useMemo(() => new Set(Object.values(snapshot?.navstevy ?? {}).map((n) => n.id)), [snapshot?.navstevy]);
  const { navstevy, obnovit } = useDeti(pripojeno, vydane);
  const volni = useMemo(() => povoleni
    .filter((p) => (!oddeleni || p.device.oddeleni === oddeleni) && !predani.blokovane.has(p.device.id) && volny(p))
    .map((p) => p.device).sort(porovnatMisto), [povoleni, oddeleni, predani.blokovane]);
  const prvni = zarizeniId ? volni.find((d) => d.id === zarizeniId) : volni[0];
  // medvidek a cil patří k jednomu výběru. Místnost po vydání může sestra upravit samostatně.
  const [f, setF] = useState<Formular & { cil?: CilPredani }>(() => ({
    ...novyFormular(prvni?.id ?? '', prvni?.PROCEDURE, prvni?.umisteni ?? ''),
    cil: prvni && cilPredani(prvni),
  }));
  const [konflikt, setKonflikt] = useState(false);
  const [hledat, setHledat] = useState('');
  const [chyby, setChyby] = useState<Chyby>({});
  const [busy, setBusy] = useState(false);
  const vybrany = volni.find((d) => d.id === f.medvidek && f.cil && stejnyCil(f.cil, d));
  const cekajici = (navstevy ?? []).filter((n) =>
    n.stav === 'ceka' && !n.konec && !n.zarizeni && !n.anonymizovano && !vydane.has(n.id) && n.oddeleni === vybrany?.oddeleni,
  );
  const { zdroj } = f;
  const propojena = zdroj.typ === 'navsteva';
  const medvidci = propojena ? volni.filter((d) => d.oddeleni === f.cil?.oddeleni) : volni;
  const navsteva = propojena && !konflikt ? cekajici.find((n) => stejnaNavsteva(f, n)) : undefined;
  const nutnyVyber = konflikt || (propojena && navstevy != null && !navsteva);
  const nemocnice = usePacienti(pripojeno ? vybrany?.oddeleni : undefined);
  const detiOddeleni = nemocnice.pacienti;
  const hledaSe = nemocnice.otevreno && zdroj.typ === 'nove';
  const plati = zdroj.typ !== 'iris' || detiOddeleni.some((p) => p.id === zdroj.id && p.fhir_vyber === zdroj.fhir_vyber && p.jmeno === f.jmeno
    && String(p.vek ?? '') === f.vek && (p.narozeni || undefined) === zdroj.narozeni);
  const polozky = zdroj.typ === 'nove' ? polozkyDeti(hledaSe ? [] : cekajici, detiOddeleni) : [];
  const viditelne = hledaSe ? polozky : filtrovatDeti(polozky, hledat);
  const duvod = !pripojeno ? 'Čekám na spojení s Centrem. Údaje zůstanou vyplněné.'
    : !vybrany ? 'Medvídek už není dostupný nebo volný. Vyberte jiného na oddělení.'
    : konflikt ? 'Před dalším pokusem zkontrolujte medvídka a zvolte „Změnit dítě“.'
    : !plati ? 'Výběr z nemocnice už neplatí. Zvolte „Změnit dítě“.'
    : nutnyVyber ? 'Návštěva se změnila nebo už není volná. Zvolte „Změnit dítě“.'
    : propojena && !navsteva ? (navstevy === undefined ? 'Ověřuji návštěvu…' : 'Návštěvu se nepodařilo ověřit. Zvolte „Obnovit“.')
    : '';

  // Výpadek sám výběr neruší. Při změně v živém přehledu zahodit list ještě před dalším snímkem.
  const ztracen = pripojeno && !vybrany && !!(f.medvidek || zarizeniId || !volni.length);
  useLayoutEffect(() => {
    if (ztracen) {
      if (!busy) oznam({ ton: 'info', text: 'Údaje nebo dostupnost medvídka se změnily. Vyberte ho znovu na oddělení.' });
      onZavrit();
    }
  }, [ztracen, busy, onZavrit, oznam]);

  useEffect(() => {
    if (!nutnyVyber || busy) return;
    setKonflikt(true);
    formular.current?.querySelector<HTMLElement>('[data-vybrano]')?.focus();
  }, [nutnyVyber, busy]);

  function zmenit(data: Partial<typeof f>) {
    setChyby({});
    setF({ ...f, ...data });
  }

  function vybratMedvidka(id: string) {
    if (vybrany?.id === id) return;
    const d = medvidci.find((m) => m.id === id);
    if (!d) return;
    const zmenaOddeleni = d.oddeleni !== f.cil?.oddeleni;
    if (zmenaOddeleni) setHledat('');
    zmenit({
      ...(zmenaOddeleni ? zNoveho(f, d.PROCEDURE) : {}),
      medvidek: id, cil: cilPredani(d), umisteni: d.umisteni,
    });
  }

  function vybratDite(z: Zdroj) {
    const zaklad = zNoveho(f, vybrany?.PROCEDURE);
    setKonflikt(false);
    setHledat('');
    if (z.typ === 'navsteva') {
      const n = cekajici.find((n) => n.id === z.id);
      if (n) zmenit(zNavstevy(zaklad, n));
    } else if (z.typ === 'iris') {
      const p = detiOddeleni.find((p) => p.id === z.id && p.fhir_vyber === z.fhir_vyber);
      if (p) zmenit(zPacienta(zaklad, p));
    } else {
      nemocnice.zavrit();
      zmenit(zaklad);
    }
  }

  useEffect(() => {
    if (!nutnyVyber) formular.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-chyba]')?.focus();
  }, [chyby, nutnyVyber]);

  const predchoziZdroj = useRef(zdroj.typ);
  useEffect(() => {
    if (predchoziZdroj.current !== zdroj.typ) {
      formular.current?.querySelector<HTMLElement>('[data-vybrano]')?.focus();
      predchoziZdroj.current = zdroj.typ;
    }
  }, [zdroj.typ]);

  async function odeslat() {
    if (busy || duvod || !vybrany || hledaSe) return;
    const e = chybyKroku(1, f, { maMedvidka: true, cekajici });
    setChyby(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await predani.predat(vybrany, { vydat: teloVydani(f) });
      if (!formular.current) return;
      onZavrit();
    } catch (err) {
      if (!formular.current) return;
      if (err instanceof ApiChyba && err.status === 409) {
        if (zdroj.typ !== 'nove') setKonflikt(true);
        else zmenit(zNoveho(f, vybrany.PROCEDURE));
        obnovit();
        setChyby({ server: err.message });
      } else {
        setChyby({ server: err instanceof ApiChyba ? err.message : 'Centrum nepotvrdilo vydání. Zkontrolujte stav medvídka.' });
      }
    } finally {
      setBusy(false);
    }
  }

  if (ztracen) return null;
  const mistnost = f.umisteni.trim();
  return (
    <List
      otevreno
      onZavrit={() => { if (!busy) onZavrit(); }}
      nadpis={vybrany ? `Vydat medvídka „${vybrany.nazev}“` : 'Vydat medvídka'}
      popis={vybrany && <span id={id + '-cil'}>
        <strong>ID {vybrany.id}</strong> · {vybrany.oddeleni || 'Bez oddělení'}<br />
        {vybrany.umisteni.trim() ? <>Současná místnost · <strong>{vybrany.umisteni}</strong></> : 'Místnost není uvedena'}
        {mistnost && mistnost !== vybrany.umisteni
          ? <span className="sr"> Místnost po vydání · {mistnost}</span> : null}
      </span>}
      pata={
        <div className="vydani-pata">
          {duvod && !busy ? <p className="pruh spojeni" role="status">{duvod}</p> : null}
          <div>
            <Tlacitko onClick={onZavrit} disabled={busy}>Zrušit</Tlacitko>
            <Tlacitko varianta="primarni" nacita={busy} disabled={!!duvod || hledaSe} aria-describedby={vybrany ? id + '-cil' : undefined}
              ikona={<UserPlus aria-hidden />} onClick={() => void odeslat()}>Vydat</Tlacitko>
          </div>
        </div>
      }
    >
      <form ref={formular} onSubmit={(e) => e.preventDefault()}>
        <fieldset className="vydani" disabled={busy}>
          {pripojeno && !zarizeniId && (medvidci.length > 1 || (!vybrany && medvidci.length > 0)) ? (
            <Volby nazev="Medvídek" hodnota={vybrany?.id ?? ''} moznosti={medvidci.map((d) => ({
              value: d.id, label: [d.nazev, 'ID ' + d.id, d.umisteni.trim() || 'Místnost neuvedena', !oddeleni && d.oddeleni].filter(Boolean).join(' · '),
            }))} onZmena={vybratMedvidka} />
          ) : null}

          {chyby.server ? <p className="pruh spojeni" role="alert" data-chyba tabIndex={-1}>{chyby.server}</p> : null}
          {vybrany ? (
            <>
              {zdroj.typ === 'nove' ? <div className="pole">
                <HledaniPacienta h={nemocnice} />
                {!hledaSe && <>
                <div className="vydani-radek">
                  <h3 tabIndex={-1} data-vybrano>Čekající návštěvy</h3>
                  <Tlacitko male varianta="tiche" disabled={!pripojeno || navstevy === undefined} onClick={obnovit} ikona={<RefreshCw size={17} aria-hidden />}>Obnovit</Tlacitko>
                </div>
                {navstevy === undefined ? <p className="muted" role="status">Načítám návštěvy…</p>
                  : navstevy === null ? <p className="pruh spojeni" role="alert">Návštěvy se nepodařilo načíst. Zvolte „Obnovit“.</p>
                  : !cekajici.length ? <p className="muted">Na oddělení nikdo nečeká.</p> : null}
                </>}
                {polozky.length > 0 ? (
                  <>
                    {!hledaSe && <>
                    <label className="sr" htmlFor={id + '-h'}>Hledat podle jména</label>
                    <input id={id + '-h'} type="search" className="vstup" placeholder="Hledat podle jména" autoComplete="off" value={hledat} onChange={(e) => setHledat(e.target.value)} />
                    </>}
                    {viditelne.length ? (
                      <div className="moznosti vyber-ditete">
                        {viditelne.map((p) => (
                          <button key={p.klic} type="button" onClick={() => vybratDite(p.zdroj)}>
                            <span>{p.jmeno}{p.vek ? ', ' + let_(p.vek) : ''}
                              <small>{[!hledaSe && p.puvod, p.doplnek].filter(Boolean).join(' · ')}</small>
                            </span>
                            <ChevronRight size={20} aria-hidden />
                          </button>
                        ))}
                      </div>
                    ) : <p className="muted" role="status">Nikdo s tímto jménem. Upravte hledání nebo zadejte nové dítě.</p>}
                  </>
                ) : null}
              </div> : null}

              {hledaSe ? null : zdroj.typ === 'nove' ? (
                <>
                  <h3>Nové dítě</h3>
                  <div className="dvojice">
                    <Pole nazev="Křestní jméno" htmlFor={id + '-j'} chyba={chyby.jmeno}>
                      <input id={id + '-j'} className="vstup" value={f.jmeno} onChange={(e) => zmenit({ jmeno: e.target.value })} maxLength={40} autoComplete="off" autoCapitalize="words" aria-invalid={Boolean(chyby.jmeno)} />
                    </Pole>
                    <Pole nazev="Věk" htmlFor={id + '-v'} chyba={chyby.vek}>
                      <input id={id + '-v'} className="vstup" value={f.vek} onChange={(e) => zmenit({ vek: e.target.value.replace(/\D/g, '').slice(0, 2) })} inputMode="numeric" autoComplete="off" aria-invalid={Boolean(chyby.vek)} />
                    </Pole>
                  </div>
                </>
              ) : (
                <div className="pole">
                  <div className="vydani-radek">
                    <h3 tabIndex={-1} data-vybrano>{zdroj.typ === 'iris' ? 'Z nemocnice' : nutnyVyber ? 'Výběr návštěvy' : 'Vybraná návštěva'}</h3>
                    <Tlacitko male onClick={() => vybratDite({ typ: 'nove' })}>Změnit dítě</Tlacitko>
                  </div>
                  {(zdroj.typ === 'iris' && !konflikt) || navsteva ? (
                    <strong>{f.jmeno}{f.vek ? ', ' + let_(f.vek) : ''}</strong>
                  ) : null}
                  {propojena && !nutnyVyber && navstevy === null ? (
                    <Tlacitko disabled={!pripojeno} onClick={obnovit} ikona={<RefreshCw size={17} aria-hidden />}>Obnovit</Tlacitko>
                  ) : null}
                  {navsteva ? (
                    <>
                      <p>{[PROCEDURA_POPIS[f.vysetreni], JAZYK_POPIS[f.jazyk], casNavstevy(navsteva.planovano)].filter(Boolean).join(' · ')}</p>
                      <Priprava navsteva={navsteva} />
                    </>
                  ) : null}
                  {zdroj.typ === 'iris' && !konflikt && <>
                    {zdroj.narozeni && <p>{datumNarozeni(zdroj.narozeni)}</p>}
                    <small>Profil pro Huga schvalte na počítači.</small>
                  </>}
                  {chyby.jmeno || chyby.vek ? <p className="chyba" role="alert" data-chyba tabIndex={-1}>{chyby.jmeno || chyby.vek} Zkontrolujte záznam na počítači.</p> : null}
                </div>
              )}

              {!hledaSe && !konflikt && zdroj.typ !== 'navsteva' ? (
                <>
                  <Volby nazev="Vyšetření" hodnota={f.vysetreni} moznosti={VYSETRENI} onZmena={(vysetreni) => zmenit({ vysetreni })} />
                  <Volby nazev="Jazyk dítěte" hodnota={f.jazyk} moznosti={JAZYKY_VOLBY} onZmena={(jazyk) => zmenit({ jazyk })} />
                </>
              ) : null}
              {!hledaSe && !konflikt && (!propojena || navsteva) ? (
                <>
                  <Pole nazev="Místnost po vydání" htmlFor={id + '-m'}
                    napoveda={!mistnost && vybrany.umisteni.trim() ? 'Bez vyplnění zůstane současná místnost.' : undefined}>
                    <input id={id + '-m'} className="vstup" value={f.umisteni} onChange={(e) => zmenit({ umisteni: e.target.value })} maxLength={80} autoComplete="off" />
                  </Pole>
                  <Prepinac zapnuto={f.zacit} onZmena={(zacit) => zmenit({ zacit })} popis="Medvídek dítě hned pozdraví.">Začít hned</Prepinac>
                </>
              ) : null}
            </>
          ) : null}
        </fieldset>
      </form>
    </List>
  );
}
