/** Vydání volného medvídka k návštěvě, z nemocničního systému nebo ručně. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronRight, RefreshCw, UserPlus } from 'lucide-react';
import { JAZYKY, JAZYK_POPIS } from '@shared/protokol';
import { PROCEDURA_POPIS, PROCEDURY, type Device } from '@shared/schema';
import type { PacientFhir } from '@shared/iris';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '@client/api';
import {
  casNavstevy, chybyKroku, filtrovatDeti, novyFormular, polozkyDeti, teloVydani, zNavstevy, zNoveho, zPacienta,
  type Chyby, type Formular, type Zdroj,
} from '@client/components/vydat/model';
import { useLive } from '@client/hooks/useLive';
import { pohledZarizeni } from '@client/lib/zarizeni';
import { vyhodnotit } from '@client/screens/Zarizeni/model';
import { List, Pole, Prepinac, Tlacitko, Volby, useOznam } from '../ui/prvky';
import { let_ } from '../lib/stav';
import { Priprava } from './Priprava';

const VYSETRENI = PROCEDURY.map((p) => ({ value: p, label: p === '' ? 'Žádné' : PROCEDURA_POPIS[p] }));
const JAZYKY_VOLBY = JAZYKY.map((j) => ({ value: j, label: j === 'auto' ? 'Poznat sám' : JAZYK_POPIS[j] }));

/** Předvolený medvídek musí být první v seznamu na oddělení. */
export function porovnatMisto(a: Device, b: Device) {
  return a.umisteni.localeCompare(b.umisteni, 'cs', { numeric: true }) || a.nazev.localeCompare(b.nazev, 'cs');
}

/** Čekající návštěvy nejsou v živém snapshotu. Načítat znovu po otevření, obnově spojení a konfliktu. */
function useDeti(pripojeno: boolean, vydane: ReadonlySet<string>) {
  const [navstevy, setNavstevy] = useState<Navsteva[] | null>();
  const [pacienti, setPacienti] = useState<PacientFhir[]>([]);
  const [pokus, setPokus] = useState(0);
  useEffect(() => {
    setNavstevy(undefined);
    if (!pripojeno) return;
    let aktivni = true;
    void api.navstevy.seznam('ceka').then(
      (l) => { if (aktivni) setNavstevy(Array.isArray(l) ? l : null); },
      () => { if (aktivni) setNavstevy(null); },
    );
    return () => { aktivni = false; };
  }, [pokus, pripojeno]);

  // Po vrácení medvídka zmizí návštěva ze snapshotu. Ve starém seznamu se tím nesmí znovu uvolnit.
  useEffect(() => {
    if (navstevy?.some((n) => vydane.has(n.id))) {
      setNavstevy(navstevy.filter((n) => !vydane.has(n.id)));
    }
  }, [navstevy, vydane]);

  // IRIS je volitelný. Pomalá nemocnice nesmí zdržet běžné vydání.
  useEffect(() => {
    let aktivni = true;
    void api.iris.pacienti().then(
      (l) => { if (aktivni && Array.isArray(l)) setPacienti(l); },
      () => {},
    );
    return () => { aktivni = false; };
  }, []);
  return { navstevy, pacienti, obnovit: () => setPokus((p) => p + 1) };
}

/** Po obnovení seznamu nesmí pod stejným ID projít změněné údaje bez nového výběru. */
function stejnaNavsteva(f: Formular, n: Navsteva) {
  return f.zdroj.typ === 'navsteva' && f.zdroj.id === n.id && f.zdroj.fhir === (n.fhir_patient || undefined)
    && f.jmeno === n.dite_jmeno && f.vek === n.dite_vek && f.vysetreni === n.vysetreni && f.jazyk === n.jazyk;
}

interface Props {
  otevreno: boolean;
  zarizeniId: string | null;
  oddeleni?: string;
  onZavrit: () => void;
}

export function VydatList({ otevreno, ...props }: Props) {
  // Každé otevření je nový výběr. Opožděná odpověď nesmí měnit další formulář.
  return otevreno ? <Vydani key={JSON.stringify([props.zarizeniId, props.oddeleni])} {...props} /> : null;
}

function Vydani({ zarizeniId, oddeleni, onZavrit }: Omit<Props, 'otevreno'>) {
  const { snapshot, spojeni } = useLive();
  const oznam = useOznam();
  const id = useId();
  const formular = useRef<HTMLFormElement>(null);
  const pripojeno = spojeni === 'pripojeno' && !!snapshot && !snapshot.zamceno;
  const vydane = useMemo(() => new Set(Object.values(snapshot?.navstevy ?? {}).map((n) => n.id)), [snapshot?.navstevy]);
  const { navstevy, pacienti, obnovit } = useDeti(pripojeno, vydane);
  const volni = useMemo(() => snapshot ? snapshot.zarizeni
    .filter((d) => !oddeleni || d.oddeleni === oddeleni)
    .filter((d) => {
      const p = pohledZarizeni(d, snapshot);
      return p.stav === 'online' && !p.vydan && !p.vRozhovoru && !snapshot.navstevy?.[d.id];
    }).sort(porovnatMisto) : [], [snapshot, oddeleni]);
  const prvni = zarizeniId ? volni.find((d) => d.id === zarizeniId) : volni[0];
  const [f, setF] = useState(() => novyFormular(prvni?.id ?? '', prvni?.PROCEDURE, prvni?.umisteni ?? ''));
  const [oddeleniMedvidka, setOddeleniMedvidka] = useState(prvni?.oddeleni);
  const [konflikt, setKonflikt] = useState(false);
  const [hledat, setHledat] = useState('');
  const [chyby, setChyby] = useState<Chyby>({});
  const [busy, setBusy] = useState(false);
  const vybrany = volni.find((d) => d.id === f.medvidek && d.oddeleni === oddeleniMedvidka);
  const cekajici = (navstevy ?? []).filter((n) =>
    n.stav === 'ceka' && !n.konec && !n.zarizeni && !n.anonymizovano && !vydane.has(n.id) && n.oddeleni === vybrany?.oddeleni,
  );
  const { zdroj } = f;
  const propojena = zdroj.typ === 'navsteva';
  const medvidci = propojena ? volni.filter((d) => d.oddeleni === oddeleniMedvidka) : volni;
  const navsteva = propojena && !konflikt ? cekajici.find((n) => stejnaNavsteva(f, n)) : undefined;
  const nutnyVyber = propojena && (konflikt || (navstevy != null && !navsteva));
  const polozky = zdroj.typ === 'nove' ? polozkyDeti(cekajici, pacienti) : [];
  const viditelne = filtrovatDeti(polozky, hledat);
  const duvod = !pripojeno ? 'Čekám na spojení s centrem. Údaje zůstanou vyplněné.'
    : !vybrany ? 'Medvídek už není dostupný nebo volný. Vyberte jiného na oddělení.'
    : nutnyVyber ? 'Návštěva se změnila nebo už není volná. Zvolte „Změnit dítě“.'
    : propojena && !navsteva ? (navstevy === undefined ? 'Ověřuji návštěvu…' : 'Obnovte seznam návštěv.')
    : '';

  // Během výpadku ponechat rozepsané údaje. Ztráta nebo přesun medvídka ruší celý list.
  const ztracen = pripojeno && !vybrany && !!(f.medvidek || zarizeniId || !volni.length);
  useEffect(() => {
    if (ztracen) {
      if (!busy) oznam({ ton: 'info', text: 'Medvídek už není dostupný nebo volný. Vyberte jiného na oddělení.' });
      onZavrit();
    }
  }, [ztracen, busy, onZavrit, oznam]);

  useEffect(() => {
    if (!nutnyVyber || busy) return;
    setKonflikt(true);
    formular.current?.querySelector<HTMLElement>('[data-vybrano]')?.focus();
  }, [nutnyVyber, busy]);

  function zmenit(data: Partial<Formular>) {
    setChyby({});
    setF({ ...f, ...data });
  }

  function vybratMedvidka(id: string) {
    if (vybrany?.id === id) return;
    const d = medvidci.find((m) => m.id === id);
    if (!d) return;
    const zmenaOddeleni = d.oddeleni !== oddeleniMedvidka;
    if (zmenaOddeleni) setHledat('');
    setOddeleniMedvidka(d.oddeleni);
    zmenit({
      ...(zmenaOddeleni ? zNoveho(f, d.PROCEDURE) : {}),
      medvidek: id, umisteni: d.umisteni,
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
      const p = pacienti.find((p) => p.id === z.id);
      if (p) zmenit(zPacienta(zaklad, p));
    } else zmenit(zaklad);
  }

  useEffect(() => {
    formular.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-chyba]')?.focus();
  }, [chyby]);

  const predchoziZdroj = useRef(zdroj.typ);
  useEffect(() => {
    if (predchoziZdroj.current !== zdroj.typ) {
      formular.current?.querySelector<HTMLElement>('[data-vybrano]')?.focus();
      predchoziZdroj.current = zdroj.typ;
    }
  }, [zdroj.typ]);

  async function odeslat() {
    if (busy || duvod || !vybrany) return;
    const e = chybyKroku(1, f, { maMedvidka: true, cekajici });
    setChyby(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api.vydat(vybrany.id, teloVydani(f));
      if (!formular.current) return;
      const v = vyhodnotit(r, 'Medvídek je vydaný dítěti.');
      if (!v.hotovo) {
        setChyby({ server: v.text });
        return;
      }
      oznam({ ton: v.tone, text: v.text });
      onZavrit();
    } catch (err) {
      if (!formular.current) return;
      if (err instanceof ApiChyba && err.status === 409) {
        if (propojena) setKonflikt(true);
        obnovit();
        if (!propojena) setChyby({ server: 'Vydání se nezdařilo. Zkontrolujte medvídka a vyberte dítě z aktuálního seznamu.' });
      } else {
        setChyby({ server: err instanceof ApiChyba && err.status ? err.message : 'Centrum nepotvrdilo vydání. Před dalším pokusem zkontrolujte stav medvídka.' });
      }
    } finally {
      setBusy(false);
    }
  }

  if (ztracen) return null;
  return (
    <List
      otevreno
      onZavrit={() => { if (!busy) onZavrit(); }}
      nadpis={vybrany ? `Vydat dítěti: ${vybrany.nazev}` : 'Vydat dítěti'}
      popis={vybrany?.oddeleni}
      pata={
        <div className="vydani-pata">
          {duvod && !busy ? <p className="pruh spojeni" role="status">{duvod}</p> : null}
          <div>
            <Tlacitko onClick={onZavrit} disabled={busy}>Zrušit</Tlacitko>
            <Tlacitko varianta="primarni" nacita={busy} disabled={!!duvod} ikona={<UserPlus aria-hidden />} onClick={() => void odeslat()}>Vydat</Tlacitko>
          </div>
        </div>
      }
    >
      <form ref={formular} onSubmit={(e) => e.preventDefault()}>
        <fieldset className="vydani" disabled={busy}>
          {!zarizeniId && (medvidci.length > 1 || (!vybrany && medvidci.length > 0)) ? (
            <Volby nazev="Medvídek" hodnota={vybrany?.id ?? ''} moznosti={medvidci.map((d) => ({
              value: d.id, label: [d.nazev, d.umisteni, !oddeleni && d.oddeleni].filter(Boolean).join(', '),
            }))} onZmena={vybratMedvidka} />
          ) : null}

          {chyby.server ? <p className="pruh spojeni" role="alert" data-chyba tabIndex={-1}>{chyby.server}</p> : null}
          {vybrany ? (
            <>
              {zdroj.typ === 'nove' ? <div className="pole">
                <div className="vydani-radek">
                  <h3 tabIndex={-1} data-vybrano>Čekající návštěvy</h3>
                  <Tlacitko male varianta="tiche" disabled={!pripojeno || navstevy === undefined} onClick={obnovit} ikona={<RefreshCw size={17} aria-hidden />}>Obnovit</Tlacitko>
                </div>
                {navstevy === undefined ? <p className="muted" role="status">Načítám návštěvy…</p>
                  : navstevy === null ? <p className="pruh spojeni" role="alert">Návštěvy se nepodařilo načíst. Obnovte seznam.</p>
                  : !cekajici.length ? <p className="muted">Na oddělení nikdo nečeká.</p> : null}
                {polozky.length > 0 ? (
                  <>
                    <label className="sr" htmlFor={id + '-h'}>Hledat podle jména</label>
                    <input id={id + '-h'} type="search" className="vstup" placeholder="Hledat podle jména" autoComplete="off" value={hledat} onChange={(e) => setHledat(e.target.value)} />
                    {viditelne.length ? (
                      <div className="moznosti vyber-ditete">
                        {viditelne.map((p) => (
                          <button key={p.klic} type="button" onClick={() => vybratDite(p.zdroj)}>
                            <span>{p.jmeno}{p.vek ? ', ' + let_(p.vek) : ''}
                              <small>{[p.puvod, p.doplnek].filter(Boolean).join(' · ')}</small>
                            </span>
                            <ChevronRight size={20} aria-hidden />
                          </button>
                        ))}
                      </div>
                    ) : <p className="muted" role="status">Nikdo s tímto jménem. Upravte hledání nebo zadejte nové dítě.</p>}
                  </>
                ) : null}
              </div> : null}

              {zdroj.typ === 'nove' ? (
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
                  {zdroj.typ === 'iris' || navsteva ? (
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
                  {zdroj.typ === 'iris' ? <small>Profil pro Huga schvalte na počítači.</small> : null}
                  {chyby.jmeno || chyby.vek ? <p className="chyba" role="alert" data-chyba tabIndex={-1}>{chyby.jmeno || chyby.vek} Zkontrolujte záznam na počítači.</p> : null}
                </div>
              )}

              {zdroj.typ !== 'navsteva' ? (
                <>
                  <Volby nazev="Vyšetření" hodnota={f.vysetreni} moznosti={VYSETRENI} onZmena={(vysetreni) => zmenit({ vysetreni })} />
                  <Volby nazev="Jazyk dítěte" hodnota={f.jazyk} moznosti={JAZYKY_VOLBY} onZmena={(jazyk) => zmenit({ jazyk })} />
                </>
              ) : null}
              {!propojena || navsteva ? (
                <>
                  <Pole nazev="Místnost" htmlFor={id + '-m'}>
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
