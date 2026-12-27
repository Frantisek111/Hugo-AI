import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Play } from 'lucide-react';
import { cilPredani, stejnyCil } from '@shared/predani';
import type { Device } from '@shared/schema';
import type { Navsteva } from '@shared/vysetreni';
import { ApiChyba } from '../api';
import { useCekarna } from '../hooks/useCekajiciNavstevy';
import { aktualniZiveUdaje, useLive } from '../hooks/useLive';
import { PripravaDitete } from '../vysetreni/PripravaDitete';
import { usePredaniMedvidka } from './PredaniProvider';
import { lzeVydat, pohledZarizeni, type PohledZarizeni } from '../lib/zarizeni';
import { Button, Dialog } from '../ui';
import { usePacienti } from '../iris/usePacienti';
import { KrokDite, KrokProfil, KrokVysetreni, NadpisKroku, UkazatelKroku } from './vydat/Kroky';
import {
  cekaNaSchvaleni, chybyKroku, novyFormular, polozkyDeti, prvniNeplatnyKrok, teloVydani, textVydat, zNavstevy, zNoveho, zPacienta,
  type Chyby, type Formular, type Krok, type PolozkaDitete,
} from './vydat/model';

export interface VydatDialogProps {
  open: boolean;
  onClose: () => void;
  /** předvybraný medvídek; bez něj si ho sestra vybere ze seznamu volných */
  zarizeni: Device | null;
  /** medvídci, které jde vydat (online, bez dítěte); použije se při výběru */
  volni: PohledZarizeni[];
  /** Při otevření z čekárny je dítě pevně dané konkrétní návštěvou. */
  navsteva?: Navsteva;
  /** po úspěchu, např. aby se otevřel panel */
  onHotovo?: (id: string) => void;
}

/**
 * „Vydat medvídka“: jedno okno, tři kroky. 1 Dítě (z nemocnice / čekající návštěva / nové), 2 Vyšetření (dlaždice,
 * jazyk, místnost), 3 Profil pro Huga a „Vydat a začít“. Enter = Další, Esc zavře, fokus jde na nadpis kroku.
 * Původní výběr medvídka ověřujeme i po každé změně živých údajů.
 */
export function VydatDialog(props: VydatDialogProps) {
  return props.open ? <Vydani {...props} /> : null;
}

function Vydani({ onClose, zarizeni: predvolba, volni, navsteva, onHotovo }: VydatDialogProps) {
  const predani = usePredaniMedvidka();
  const { cekajici: seznam, chyba, obnovit, vyradit } = useCekarna();
  const { spojeni, snapshot } = useLive();
  // Pouze při otevření. Zánik zařízení nebo návštěvy nesmí automaticky zvolit někoho jiného.
  const [zarizeni] = useState(predvolba);
  const [vychozi] = useState(navsteva);
  const dostupni = volni.filter((p) => lzeVydat(p) && !predani.blokovane.has(p.device.id)
    && (!vychozi || p.device.oddeleni === vychozi.oddeleni));
  const formId = useId();
  const nadpisId = useId();
  const [krok, setKrok] = useState<Krok>(1);
  const [cil, setCil] = useState(() => zarizeni ?? (dostupni.length === 1 ? dostupni[0].device : undefined));
  const [f, setF] = useState<Formular>(() => {
    const pole = novyFormular(cil?.id ?? '', cil?.PROCEDURE, cil?.umisteni ?? '');
    return vychozi ? zNavstevy(pole, vychozi) : pole;
  });
  const [chyby, setChyby] = useState<Chyby>({});
  const [busy, setBusy] = useState(false);
  const [zastaveno, zastavit] = useState('');
  const [hledat, setHledat] = useState('');

  const nadpisy = useRef<Record<Krok, HTMLHeadingElement | null>>({ 1: null, 2: null, 3: null });
  const formular = useRef<HTMLFormElement>(null);
  /** fokus na nadpis jen po změně kroku (při otevření má fokus pole jména nebo hledání) */
  const presunFokus = useRef(false);
  /** po neúspěšném „Další“ fokus na první chybné pole */
  const [pokus, setPokus] = useState(0);

  const idNavstevy = f.zdroj.typ === 'navsteva' ? f.zdroj.id : undefined;
  const spojeno = spojeni === 'pripojeno';
  const vybrana = seznam?.find((n) => n.id === idNavstevy);
  const nabidka = vybrana ? dostupni.filter((p) => p.device.oddeleni === vybrana.oddeleni) : dostupni;
  const puvodni = snapshot?.zarizeni.find((d) => d.id === cil?.id);
  const jinyCil = Boolean(cil && snapshot && (!puvodni || !stejnyCil(puvodni, cil)
    || pohledZarizeni(puvodni, snapshot).vydan));
  const vybrany = cil && !zastaveno
    ? nabidka.find((p) => p.device.id === f.medvidek && cil.id === p.device.id && stejnyCil(p.device, cil))?.device
    : undefined;
  const cekajici = (seznam ?? []).filter((n) => n.oddeleni === vybrany?.oddeleni);
  const nemocnice = usePacienti(!vychozi && spojeno ? vybrany?.oddeleni : undefined);
  const detiOddeleni = nemocnice.pacienti;
  const kontext = { maMedvidka: Boolean(vybrany), cekajici };
  const polozky = vychozi ? [] : polozkyDeti(nemocnice.otevreno ? [] : cekajici, detiOddeleni);
  const zdroj = f.zdroj;
  const hledaSe = nemocnice.otevreno && zdroj.typ !== 'iris';
  const jineOddeleni = zdroj.typ === 'iris' && !detiOddeleni.some((p) => p.id === zdroj.id && p.fhir_vyber === zdroj.fhir_vyber
    && p.jmeno === f.jmeno && String(p.vek ?? '') === f.vek && (p.narozeni || undefined) === zdroj.narozeni);
  const zmena = Boolean(zdroj.typ === 'navsteva' && seznam && (!vybrana
    || (vybrana.dite_jmeno ?? '') !== f.jmeno || (vybrana.dite_vek ?? '') !== f.vek
    || vybrana.vysetreni !== f.vysetreni || (cil && vybrana.oddeleni !== cil.oddeleni)
    || (vybrana.fhir_patient || undefined) !== zdroj.fhir));
  const zmenaVyberu = jinyCil ? 'Vybraný medvídek se mezitím změnil nebo už není volný. Zkontrolujte přehled a zvolte medvídka znovu.'
    : zmena ? 'Návštěva se mezitím změnila nebo už nečeká na vydání. Zkontrolujte seznam návštěv.' : '';
  // Návrat dřívějšího snímku nesmí obnovit osobní údaje. Vlastní vydání může změnit místo dříve než dorazí odpověď.
  useLayoutEffect(() => {
    if (!busy && zmenaVyberu && !zastaveno) zastavit(zmenaVyberu);
  }, [busy, zmenaVyberu, zastaveno]);

  const nepristupne = !spojeno || Boolean(zastaveno || zmenaVyberu) || hledaSe || jineOddeleni || Boolean(idNavstevy && (!seznam || chyba)) || Boolean(f.medvidek && !vybrany);

  useEffect(obnovit, [obnovit]);

  useLayoutEffect(() => {
    if (!presunFokus.current) return;
    presunFokus.current = false;
    const nadpis = nadpisy.current[krok];
    if (!nadpis || nadpis.closest('[inert]') || document.querySelector('[role="alertdialog"]')) return;
    // Po stisku „Další“ dole v dlouhém kroku by jinak horní okraj přeřízl ukazatel postupu.
    nadpis.closest('[role="dialog"]')?.scrollIntoView({ block: 'start', inline: 'nearest' });
    nadpis.focus();
  }, [krok]);

  useEffect(() => {
    if (pokus === 0) return;
    formular.current?.querySelector<HTMLElement>('section:not([hidden]) [aria-invalid="true"]')?.focus();
  }, [pokus]);

  const zmenit = (zmena: Partial<Formular>) => setF((p) => ({ ...p, ...zmena }));

  function naKrok(k: Krok) {
    presunFokus.current = true;
    setChyby({});
    setKrok(k);
  }

  function dalsi() {
    const e = chybyKroku(krok, f, kontext);
    setChyby(e);
    if (Object.keys(e).length > 0) {
      setPokus((n) => n + 1);
      return;
    }
    if (krok < 3) naKrok((krok + 1) as Krok);
  }

  function vybratDite(p: PolozkaDitete | null) {
    setChyby({});
    if (!p) {
      setF((s) => zNoveho(s, vybrany?.PROCEDURE));
      return;
    }
    const zdroj = p.zdroj;
    if (zdroj.typ === 'iris') {
      const pac = detiOddeleni.find((x) => x.id === zdroj.id && x.fhir_vyber === zdroj.fhir_vyber);
      if (pac) setF((s) => zPacienta(zNoveho(s, vybrany?.PROCEDURE), pac));
    } else if (zdroj.typ === 'navsteva') {
      const n = cekajici.find((x) => x.id === zdroj.id);
      if (n) setF((s) => zNavstevy(s, n));
    }
  }

  function vybratMedvidka(id: string) {
    const medvidek = nabidka.find((p) => p.device.id === id)?.device;
    setCil(medvidek);
    setChyby({});
    const zmenaOddeleni = Boolean(f.medvidek && vybrany?.oddeleni !== medvidek?.oddeleni);
    if (zmenaOddeleni) setHledat('');
    setF((s) => ({
      ...(zmenaOddeleni && s.zdroj.typ !== 'navsteva' ? zNoveho(s, medvidek?.PROCEDURE) : s),
      medvidek: id, umisteni: medvidek?.umisteni ?? '', profil: '', profilSchvalen: false,
    }));
  }

  async function odeslat() {
    const spatne = prvniNeplatnyKrok(f, kontext);
    if (spatne !== null || !vybrany || !cil) {
      const k = spatne ?? 1;
      if (k !== krok) naKrok(k);
      setChyby(chybyKroku(k, f, kontext));
      setPokus((n) => n + 1);
      return;
    }
    setBusy(true);
    setChyby({});
    try {
      const vydat = teloVydani(f);
      await predani.predat(cil, { vydat });
      if (!formular.current) return;
      if (idNavstevy) vyradit(idNavstevy);
      onClose();
      const ted = aktualniZiveUdaje().snapshot;
      const d = ted?.zarizeni.find((d) => d.id === vybrany.id);
      const n = ted?.navstevy?.[vybrany.id];
      if (d && stejnyCil(d, { ...cilPredani(cil), umisteni: vydat.umisteni ?? cil.umisteni })
        && (!n || ((!idNavstevy || n.id === idNavstevy) && d.CHILD_NAME === f.jmeno.trim() && d.CHILD_AGE === f.vek.trim()))) {
        onHotovo?.(vybrany.id);
      }
    } catch (err) {
      if (!formular.current) return;
      obnovit();
      const ted = aktualniZiveUdaje().snapshot;
      const d = ted?.zarizeni.find((d) => d.id === vybrany.id);
      if (err instanceof ApiChyba && err.status === 0 && d && ted && pohledZarizeni(d, ted).vydan) {
        onClose();
        return;
      }
      setChyby({ server: err instanceof ApiChyba ? err.message : 'Centrum nepotvrdilo vydání. Zkontrolujte medvídka.' });
    } finally {
      setBusy(false);
    }
  }

  if (!busy && (zastaveno || zmenaVyberu)) {
    return (
      <Dialog open onClose={onClose} title="Zkontrolujte výběr" size="sm" footer={<Button key="zmena-vyberu" onClick={onClose} autoFocus>Zavřít</Button>}>
        <p role="alert">{zastaveno || zmenaVyberu}</p>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={() => { if (!busy) onClose(); }}
      title={zarizeni ? `Vydat: ${zarizeni.nazev}` : 'Vydat medvídka'}
      description={krok === 3 ? undefined : zarizeni
        ? [zarizeni.id, zarizeni.oddeleni, zarizeni.umisteni].filter(Boolean).join(' · ')
        : vychozi?.oddeleni ?? 'Zkontrolujte dítě, medvídka a vyšetření před předáním.'}
      size="lg"
      className="scroll-mt-4 max-[429px]:[&>div]:gap-3 max-[429px]:[&>div]:p-4"
      footer={
        <>
          <Button variant="ghost" size="lg" className="mr-auto !px-3" onClick={onClose} disabled={busy}>Zrušit</Button>
          {krok > 1 ? (
            <Button key={`zpet-${krok}`} size="lg" icon={<ArrowLeft className="h-4 w-4" />} disabled={busy} onClick={() => naKrok((krok - 1) as Krok)}>
              Zpět
            </Button>
          ) : null}
          {krok < 3 ? (
            <Button key={`dalsi-${krok}`} type="submit" form={formId} variant="primary" size="lg" className="sm:min-w-28" disabled={nepristupne || nabidka.length === 0}>
              Další <ArrowRight className="h-4 w-4" aria-hidden />
            </Button>
          ) : (
            <Button key="vydat" type="submit" form={formId} variant="primary" size="lg" className="max-sm:w-full" disabled={nepristupne || !vybrany || cekaNaSchvaleni(f)} loading={busy} icon={f.zacit ? <Play className="h-4 w-4" aria-hidden /> : undefined}>
              {busy ? 'Vydávám…' : textVydat(f.zacit)}
            </Button>
          )}
        </>
      }
    >
      <UkazatelKroku krok={krok} onKrok={(cislo) => { if (!busy) naKrok(cislo); }} />
      {!busy && (!spojeno ? (
        <p role="alert" className="text-warn-ink">Čekáme na aktuální údaje z Centra. Medvídka zatím nelze vydat.</p>
      ) : chyba ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-warn-ink">
          Čekající návštěvy se nepodařilo ověřit. <Button onClick={obnovit}>Zkusit znovu</Button>
        </div>
      ) : f.medvidek && !vybrany ? (
        <p role="alert" className="text-warn-ink">Vybraný medvídek už není k dispozici. {zarizeni ? 'Zavřete okno a zkontrolujte přehled.' : 'V prvním kroku vyberte jiného.'}</p>
      ) : jineOddeleni ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-warn-ink">
          Výběr dítěte už neplatí.
          <Button onClick={() => { vybratDite(null); naKrok(1); }}>Vybrat dítě znovu</Button>
        </div>
      ) : null)}
      <form
        id={formId}
        ref={formular}
        noValidate
        className="flex flex-col"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (busy || nepristupne) return;
          if (krok < 3) dalsi();
          else void odeslat();
        }}
      >
        {busy ? (
          <p role="status">Čekáme na potvrzení vydání. Medvídka zatím dítěti nepředávejte.</p>
        ) : (
          <>
            <section aria-labelledby={`${nadpisId}-1`} hidden={krok !== 1} className={krok === 1 ? 'flex flex-col gap-4' : undefined}>
              <NadpisKroku krok={1} id={`${nadpisId}-1`} ref={(el) => { nadpisy.current[1] = el; }} />
              <KrokDite
                zarizeni={zarizeni}
                zCekarny={Boolean(vychozi)}
                volni={nabidka}
                f={f}
                chyby={chyby}
                polozky={polozky}
                nemocnice={nemocnice}
                hledat={hledat}
                onHledat={setHledat}
                onMedvidek={vybratMedvidka}
                onVybrat={vybratDite}
                onJmeno={(jmeno) => zmenit({ jmeno })}
                onVek={(vek) => zmenit({ vek })}
                autoFocusJmeno={!vychozi && polozky.length === 0}
              />
              {!hledaSe && vybrana && <PripravaDitete navsteva={vybrana} kompaktni />}
            </section>
            <section aria-labelledby={`${nadpisId}-2`} hidden={krok !== 2} className={krok === 2 ? 'flex flex-col gap-4' : undefined}>
              <NadpisKroku krok={2} id={`${nadpisId}-2`} ref={(el) => { nadpisy.current[2] = el; }} />
              <KrokVysetreni
                f={f}
                onVysetreni={(vysetreni) => zmenit({ vysetreni, profil: '', profilSchvalen: false })}
                onJazyk={(jazyk) => zmenit({ jazyk })}
                onUmisteni={(umisteni) => zmenit({ umisteni })}
                onPas={(pas) => zmenit({ pas })}
              />
            </section>
            {/* krok 3 je v DOM i skrytý: Profil z nemocnice se načítá už po výběru dítěte a úpravy přežijí „Zpět“ */}
            <section aria-labelledby={`${nadpisId}-3`} hidden={krok !== 3} className={krok === 3 ? 'flex flex-col gap-3 sm:gap-4' : undefined}>
              <NadpisKroku krok={3} id={`${nadpisId}-3`} ref={(el) => { nadpisy.current[3] = el; }} />
              <KrokProfil
                f={f}
                chyby={chyby}
                medvidek={cil}
                onProfil={(profil) => setF((p) => p.zdroj === f.zdroj && p.medvidek === f.medvidek && p.vysetreni === f.vysetreni
                  ? { ...p, profil, profilSchvalen: false } : p)}
                onSchvaleni={(profilSchvalen) => setF((p) => p === f ? { ...p, profilSchvalen } : p)}
                onZacit={(zacit) => zmenit({ zacit })}
              />
            </section>
          </>
        )}
      </form>
    </Dialog>
  );
}
