import { useEffect, useState } from 'react';
import { JAZYKY, JAZYK_POPIS, type Jazyk } from '@shared/protokol';
import { PROCEDURA_POPIS, PROCEDURY, type Device } from '@shared/schema';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../api';
import { vyhodnotit } from '../screens/Zarizeni/model';
import type { PohledZarizeni } from '../lib/zarizeni';
import { Button, Dialog, Field, Select, TextInput, useToast } from '../ui';
import { popisPacienta, ProfilEditor, usePacientiIris } from '../iris/ProfilHugo';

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

type Vysetreni = Device['PROCEDURE'];

/** „Vydat dítěti“: jméno, věk, vyšetření, místnost. Nejčastější úkon sestry, proto stručný a bez zbytečných polí. */
export function VydatDialog({ open, onClose, zarizeni, volni, onHotovo }: VydatDialogProps) {
  const toast = useToast();
  const [id, setId] = useState('');
  const [jmeno, setJmeno] = useState('');
  const [vek, setVek] = useState('');
  const [vysetreni, setVysetreni] = useState<Vysetreni>('odber');
  const [umisteni, setUmisteni] = useState('');
  const [jazyk, setJazyk] = useState<Jazyk>('cs');
  const [zacit, setZacit] = useState(true);
  const [chyby, setChyby] = useState<{ jmeno?: string; vek?: string; id?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);
  /* FÁZE 7: dítě z nemocničního systému (IRIS FHIR) a Profil pro HUGO; bez IRIS je seznam prázdný a dialog jako dřív */
  const pacienti = usePacientiIris(open);
  const [pacient, setPacient] = useState('');
  const [profil, setProfil] = useState('');
  const [navstevy, setNavstevy] = useState<Navsteva[]>([]);
  const [navsteva, setNavsteva] = useState('');

  const vybrany: Device | undefined = zarizeni ?? volni.find((p) => p.device.id === id)?.device;
  const cekajici = navstevy.filter((n) => n.oddeleni === vybrany?.oddeleni);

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
    setId(zarizeni?.id ?? volni[0]?.device.id ?? '');
    setJmeno('');
    setVek('');
    setVysetreni(zarizeni?.PROCEDURE || 'odber');
    setUmisteni(zarizeni?.umisteni ?? volni[0]?.device.umisteni ?? '');
    setJazyk('cs');
    setZacit(true);
    setChyby({});
    setPacient('');
    setProfil('');
    setNavsteva('');
    // volni ani objekt zařízení záměrně nesledujeme: mění se s každou zprávou od medvídka
    // a nesmí přepisovat to, co sestra právě píše
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, zarizeni?.id]);

  async function odeslat() {
    const e: typeof chyby = {};
    if (!vybrany) e.id = 'Vyberte medvídka.';
    if (navsteva && !cekajici.some((n) => n.id === navsteva)) e.server = 'Vyberte návštěvu ze stejného oddělení jako medvídek.';
    if (!jmeno.trim()) e.jmeno = 'Zadejte křestní jméno dítěte.';
    else if (jmeno.trim().length > 40) e.jmeno = 'Nejvýše 40 znaků.';
    if (vek.trim() !== '' && !(/^\d{1,2}$/.test(vek.trim()) && Number(vek) <= 18)) e.vek = 'Věk zadejte číslem 0 až 18, nebo nechte prázdné.';
    setChyby(e);
    if (Object.keys(e).length > 0 || !vybrany) return;

    setBusy(true);
    try {
      const r = await api.vydat(vybrany.id, {
        jmeno: jmeno.trim(), vek: vek.trim(), vysetreni, umisteni: umisteni.trim() || undefined, zacit, jazyk,
        ...(pacient ? { fhir_patient: pacient } : {}), ...(pacient && profil.trim() ? { kontext: profil.trim() } : {}),
        ...(navsteva ? { navsteva } : {}),
      });
      const v = vyhodnotit(r, `${vybrany.nazev} je vydaný. Dítě: ${jmeno.trim()}.`);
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

  function vybratPacienta(idPacienta: string) {
    setNavsteva('');
    setPacient(idPacienta);
    setProfil('');
    const p = pacienti.find((x) => x.id === idPacienta);
    if (!p) return;
    setJmeno(p.jmeno);
    setVek(p.vek != null ? String(p.vek) : '');
    setJazyk(JAZYKY.find((j) => j === p.jazyk) ?? 'cs');
    if (p.vysetreni_dnes && (PROCEDURY as readonly string[]).includes(p.vysetreni_dnes)) setVysetreni(p.vysetreni_dnes as Vysetreni);
  }

  function vybratNavstevu(nova: string) {
    const n = cekajici.find((p) => p.id === nova);
    setNavsteva(n?.id ?? '');
    setPacient('');
    setProfil('');
    setChyby({});
    setJmeno(n?.dite_jmeno ?? '');
    setVek(n?.dite_vek ?? '');
    setJazyk(n?.jazyk ?? 'cs');
    setVysetreni(PROCEDURY.find((p) => p === n?.vysetreni) || 'odber');
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Vydat dítěti"
      description="Medvídek dostane jméno a věk dítěte i druh vyšetření a podle toho dítě uklidní."
      size={pacient ? 'lg' : 'md'}
      footer={
        <>
          <Button onClick={onClose}>Zrušit</Button>
          <Button variant="primary" loading={busy} onClick={() => void odeslat()}>{pacient && profil.trim() ? 'Vydat a odeslat profil' : 'Vydat medvídka'}</Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          void odeslat();
        }}
      >
        {!zarizeni ? (
          volni.length === 0 ? (
            <p role="alert" className="font-medium text-warn-ink">Žádný medvídek není připojený a volný. Zapněte ho ve stejné Wi-Fi síti jako tento počítač.</p>
          ) : (
            <Field label="Medvídek" error={chyby.id}>
              <Select
                value={id}
                onChange={(v) => {
                  setId(v);
                  const medvidek = volni.find((p) => p.device.id === v)?.device;
                  setUmisteni(medvidek?.umisteni ?? '');
                  if (navsteva && medvidek?.oddeleni !== vybrany?.oddeleni) vybratNavstevu('');
                }}
                options={volni.map((p) => ({ value: p.device.id, label: `${p.device.nazev}${p.device.umisteni ? `, ${p.device.umisteni}` : ''}` }))}
              />
            </Field>
          )
        ) : (
          <p className="font-medium">{zarizeni.nazev}</p>
        )}
        {cekajici.length > 0 && (
          <Field label="Čekající návštěva">
            <Select value={navsteva} onChange={vybratNavstevu} placeholder="Nová návštěva" options={cekajici.map((n) => ({ value: n.id, label: `${n.dite_jmeno}${n.dite_vek ? `, ${n.dite_vek} let` : ''} · ${PROCEDURA_POPIS[PROCEDURY.find((p) => p === n.vysetreni) || 'odber']}` }))} />
          </Field>
        )}
        {pacienti.length > 0 && !navsteva ? (
          <Field label="Dítě z nemocnice" help="Údaje i Profil pro HUGO se načtou z nemocničního systému (InterSystems IRIS, FHIR).">
            <Select
              value={pacient}
              onChange={vybratPacienta}
              options={[{ value: '', label: 'Nové dítě, ručně' }, ...pacienti.map((p) => ({ value: p.id, label: popisPacienta(p) }))]}
            />
          </Field>
        ) : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Field label="Křestní jméno dítěte" error={chyby.jmeno}>
            <TextInput value={jmeno} readOnly={Boolean(navsteva)} onChange={(ev) => setJmeno(ev.target.value)} maxLength={40} autoFocus autoComplete="off" />
          </Field>
          <Field label="Věk" error={chyby.vek}>
            <TextInput value={vek} readOnly={Boolean(navsteva)} onChange={(ev) => setVek(ev.target.value)} inputMode="numeric" suffix="let" autoComplete="off" />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Vyšetření">
            <Select
              value={vysetreni}
              disabled={Boolean(navsteva)}
              onChange={(v) => setVysetreni(v as Vysetreni)}
              options={PROCEDURY.map((p) => ({ value: p, label: PROCEDURA_POPIS[p] }))}
            />
          </Field>
          <Field label="Místnost">
            <TextInput value={umisteni} onChange={(ev) => setUmisteni(ev.target.value)} maxLength={80} />
          </Field>
        </div>
        <Field label="Jazyk dítěte" help={jazyk === 'cs' ? undefined : jazyk === 'auto' ? 'Hugo pozná jazyk dítěte z jeho řeči. Přepis uvidíte česky.' : 'Hugo bude s dítětem mluvit jeho jazykem. Přepis uvidíte česky.'}>
          <Select value={jazyk} onChange={(v) => setJazyk(JAZYKY.find((j) => j === v) ?? 'cs')} options={JAZYKY.map((j) => ({ value: j, label: JAZYK_POPIS[j] }))} />
        </Field>
        <label className="flex min-h-9 cursor-pointer items-center gap-3 coarse:min-h-11">
          <input type="checkbox" checked={zacit} onChange={(ev) => setZacit(ev.target.checked)} className="h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
          <span>
            <span className="font-medium">Začít hned</span>
            <span className="text-text-muted">, medvídek dítě pozdraví</span>
          </span>
        </label>
        {pacient ? <ProfilEditor patient={pacient} zarizeni={vybrany?.id} vysetreni={vysetreni} text={profil} onText={setProfil} /> : null}
        {chyby.server ? <p role="alert" className="font-medium text-danger-ink">{chyby.server}</p> : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}
