import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Play } from 'lucide-react';
import type { Device } from '@shared/schema';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../api';
import { vyhodnotit } from '../screens/Zarizeni/model';
import type { PohledZarizeni } from '../lib/zarizeni';
import { Button, Dialog, useToast } from '../ui';
import { usePacientiIris } from '../iris/ProfilHugo';
import { KrokDite, KrokProfil, KrokVysetreni, NadpisKroku, UkazatelKroku } from './vydat/Kroky';
import {
  chybyKroku, novyFormular, polozkyDeti, prvniNeplatnyKrok, teloVydani, textVydat, zNavstevy, zNoveho, zPacienta,
  type Chyby, type Formular, type Krok, type PolozkaDitete,
} from './vydat/model';

export interface VydatDialogProps {
  open: boolean;
  onClose: () => void;
  /** předvybraný medvídek; bez něj si ho sestra vybere ze seznamu volných */
  zarizeni: Device | null;
  /** medvídci, které jde vydat (online, bez dítěte); použije se při výběru */
  volni: PohledZarizeni[];
  /** po úspěchu, např. aby se otevřel panel */
  onHotovo?: (id: string) => void;
}

/**
 * „Vydat medvídka“: jedno okno, tři kroky. 1 Dítě (z nemocnice / čekající návštěva / nové), 2 Vyšetření (dlaždice,
 * jazyk, místnost), 3 Profil pro Huga a „Vydat a začít“. Enter = Další, Esc zavře, fokus jde na nadpis kroku.
 * Tělo požadavku na server je stejné jako u dřívějšího formuláře (vydat/model.ts teloVydani).
 */
export function VydatDialog({ open, onClose, zarizeni, volni, onHotovo }: VydatDialogProps) {
  const toast = useToast();
  const formId = useId();
  const nadpisId = useId();
  const [krok, setKrok] = useState<Krok>(1);
  const [f, setF] = useState<Formular>(() => novyFormular('', 'odber', ''));
  const [chyby, setChyby] = useState<Chyby>({});
  const [busy, setBusy] = useState(false);
  const [hledat, setHledat] = useState('');
  /* FÁZE 7: děti z nemocničního systému (IRIS FHIR); bez IRIS je seznam prázdný a krok 1 je jen „Nové dítě“ */
  const pacienti = usePacientiIris(open);
  const [navstevy, setNavstevy] = useState<Navsteva[]>([]);

  const nadpisy = useRef<Record<Krok, HTMLHeadingElement | null>>({ 1: null, 2: null, 3: null });
  const formular = useRef<HTMLFormElement>(null);
  /** fokus na nadpis jen po změně kroku (při otevření má fokus pole jména nebo hledání) */
  const presunFokus = useRef(false);
  /** po neúspěšném „Další“ fokus na první chybné pole */
  const [pokus, setPokus] = useState(0);

  const vybrany: Device | undefined = zarizeni ?? volni.find((p) => p.device.id === f.medvidek)?.device;
  const cekajici = navstevy.filter((n) => n.oddeleni === vybrany?.oddeleni);
  const kontext = { maMedvidka: Boolean(vybrany), cekajici };
  const polozky = polozkyDeti(cekajici, pacienti);

  useEffect(() => {
    if (!open) return;
    let ziva = true;
    setNavstevy([]);
    void api.navstevy.seznam('ceka').then((data) => {
      if (ziva) setNavstevy(data.filter((n) => n.stav === 'ceka'));
    }, () => {
      if (ziva) setNavstevy([]);
    });
    return () => { ziva = false; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prvni = zarizeni ?? volni[0]?.device;
    setF(novyFormular(prvni?.id ?? '', zarizeni?.PROCEDURE, prvni?.umisteni ?? ''));
    setKrok(1);
    setChyby({});
    setHledat('');
    presunFokus.current = false;
    // volni ani objekt zařízení záměrně nesledujeme: mění se s každou zprávou od medvídka
    // a nesmí přepisovat to, co sestra právě píše
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, zarizeni?.id]);

  useEffect(() => {
    if (!presunFokus.current) return;
    presunFokus.current = false;
    nadpisy.current[krok]?.focus();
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
      setF((s) => zNoveho(s, zarizeni?.PROCEDURE));
      return;
    }
    const zdroj = p.zdroj;
    if (zdroj.typ === 'iris') {
      const pac = pacienti.find((x) => x.id === zdroj.id);
      if (pac) setF((s) => zPacienta(s, pac));
    } else if (zdroj.typ === 'navsteva') {
      const n = cekajici.find((x) => x.id === zdroj.id);
      if (n) setF((s) => zNavstevy(s, n));
    }
  }

  function vybratMedvidka(id: string) {
    const medvidek = volni.find((p) => p.device.id === id)?.device;
    // čekající návštěva patří oddělení; u medvídka z jiného oddělení se zruší (jako dřív)
    const zrusitNavstevu = f.zdroj.typ === 'navsteva' && medvidek?.oddeleni !== vybrany?.oddeleni;
    setF((s) => ({ ...(zrusitNavstevu ? zNoveho(s, undefined) : s), medvidek: id, umisteni: medvidek?.umisteni ?? '' }));
  }

  async function odeslat() {
    const spatne = prvniNeplatnyKrok(f, kontext);
    if (spatne !== null || !vybrany) {
      const k = spatne ?? 1;
      if (k !== krok) naKrok(k);
      setChyby(chybyKroku(k, f, kontext));
      setPokus((n) => n + 1);
      return;
    }
    setBusy(true);
    setChyby({});
    try {
      const r = await api.vydat(vybrany.id, teloVydani(f));
      const v = vyhodnotit(r, `${vybrany.nazev} je vydaný. Dítě: ${f.jmeno.trim()}.`);
      if (!v.hotovo) {
        setChyby({ server: v.text });
        return;
      }
      toast.show(v);
      onClose();
      onHotovo?.(vybrany.id);
    } catch (err) {
      setChyby({ server: err instanceof ApiChyba ? err.message : 'Medvídka se nepodařilo vydat. Zkuste to znovu.' });
    } finally {
      setBusy(false);
    }
  }

  const medvidekText = vybrany ? `${vybrany.nazev}${vybrany.umisteni ? `, ${vybrany.umisteni}` : ''}` : '';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={zarizeni ? `Vydat: ${zarizeni.nazev}` : 'Vydat medvídka'}
      description="Medvídek dostane jméno a věk dítěte i druh vyšetření a podle toho dítě uklidní."
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="lg" className="mr-auto !px-3" onClick={onClose}>Zrušit</Button>
          {krok > 1 ? (
            <Button key={`zpet-${krok}`} size="lg" icon={<ArrowLeft className="h-4 w-4" />} disabled={busy} onClick={() => naKrok((krok - 1) as Krok)}>
              Zpět
            </Button>
          ) : null}
          {krok < 3 ? (
            <Button key={`dalsi-${krok}`} type="submit" form={formId} variant="primary" size="lg" className="sm:min-w-28">
              Další <ArrowRight className="h-4 w-4" aria-hidden />
            </Button>
          ) : (
            <Button key="vydat" type="submit" form={formId} variant="primary" size="lg" className="max-sm:w-full" loading={busy} icon={f.zacit ? <Play className="h-4 w-4" aria-hidden /> : undefined}>
              {busy ? 'Vydávám…' : textVydat(f.zacit)}
            </Button>
          )}
        </>
      }
    >
      <UkazatelKroku krok={krok} onKrok={naKrok} />
      <form
        id={formId}
        ref={formular}
        noValidate
        className="flex flex-col"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (busy) return;
          if (krok < 3) dalsi();
          else void odeslat();
        }}
      >
        <section aria-labelledby={`${nadpisId}-1`} hidden={krok !== 1} className={krok === 1 ? 'flex flex-col gap-4' : undefined}>
          <NadpisKroku krok={1} id={`${nadpisId}-1`} ref={(el) => { nadpisy.current[1] = el; }} />
          <KrokDite
            zarizeni={zarizeni}
            volni={volni}
            f={f}
            chyby={chyby}
            polozky={polozky}
            hledat={hledat}
            onHledat={setHledat}
            onMedvidek={vybratMedvidka}
            onVybrat={vybratDite}
            onJmeno={(jmeno) => zmenit({ jmeno })}
            onVek={(vek) => zmenit({ vek })}
            autoFocusJmeno={polozky.length === 0}
          />
        </section>
        <section aria-labelledby={`${nadpisId}-2`} hidden={krok !== 2} className={krok === 2 ? 'flex flex-col gap-4' : undefined}>
          <NadpisKroku krok={2} id={`${nadpisId}-2`} ref={(el) => { nadpisy.current[2] = el; }} />
          <KrokVysetreni
            f={f}
            onVysetreni={(vysetreni) => zmenit({ vysetreni })}
            onJazyk={(jazyk) => zmenit({ jazyk })}
            onUmisteni={(umisteni) => zmenit({ umisteni })}
            onPas={(pas) => zmenit({ pas })}
          />
        </section>
        {/* krok 3 je v DOM i skrytý: Profil z nemocnice se načítá už po výběru dítěte a úpravy přežijí „Zpět“ */}
        <section aria-labelledby={`${nadpisId}-3`} hidden={krok !== 3} className={krok === 3 ? 'flex flex-col gap-4' : undefined}>
          <NadpisKroku krok={3} id={`${nadpisId}-3`} ref={(el) => { nadpisy.current[3] = el; }} />
          <KrokProfil
            f={f}
            chyby={chyby}
            medvidek={zarizeni ? '' : medvidekText}
            zarizeniId={vybrany?.id}
            onProfil={(profil) => zmenit({ profil })}
            onZacit={(zacit) => zmenit({ zacit })}
          />
        </section>
      </form>
    </Dialog>
  );
}
